from fastapi import FastAPI, HTTPException, Query, Depends, UploadFile, File, Form, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBasic, HTTPBasicCredentials, HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, Field, field_validator, model_validator
from typing import Optional, Literal
import os
import secrets
import hashlib
import re
import csv
import io
import json
import logging
import sqlite3
from datetime import datetime
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi import Request
from collections import defaultdict, deque
import time
import tempfile
from pathlib import Path
from uuid import uuid4
from urllib.parse import urlparse
from .ingestion import LenovoConnector, PdfTextExtractor
from .ai_extraction import ProviderIndependentExtractor, validate_extraction_payload
from .photo_identification import (
    InvalidIdentificationImage,
    OCRProcessingError,
    OCRUnavailableError,
    decode_identification_image,
    extract_visible_candidates,
    run_photo_ocr,
)

from .database import init_db, get_connection
from .supabase_store import (
    authenticate_admin_token,
    authenticate_workspace_user,
    create_component as supabase_create_component,
    create_spec as supabase_create_spec,
    create_variant as supabase_create_variant,
    delete_spec as supabase_delete_spec,
    delete_variant as supabase_delete_variant,
    export_published_laptops as supabase_export_published_laptops,
    get_component as supabase_get_component,
    get_laptop_detail as supabase_laptop_detail,
    get_client as get_supabase_client,
    list_admin_laptops as supabase_admin_laptops,
    list_admin_components as supabase_admin_components,
    list_brands as supabase_brands,
    search_components as supabase_search_components,
    list_variant_specs as supabase_variant_specs,
    search_laptops as supabase_search_laptops,
    supabase_configured,
    supabase_requested,
    update_spec as supabase_update_spec,
    update_variant as supabase_update_variant,
    update_component as supabase_update_component,
    delete_component as supabase_delete_component,
    publish_component as supabase_publish_component,
)

logger = logging.getLogger("fitspecs.api")


def _configured_cors_origins() -> list[str]:
    return [
        origin.strip()
        for origin in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
        if origin.strip()
    ]


def _validate_runtime_configuration() -> None:
    if os.getenv("FITSPECS_ENV", "development").strip().casefold() not in {
        "prod",
        "production",
    }:
        return

    username = os.getenv("ADMIN_USERNAME", "admin").strip()
    password = os.getenv("ADMIN_PASSWORD", "change-me")
    salt = os.getenv("ADMIN_PASSWORD_SALT", "")
    origins = _configured_cors_origins()
    if username.casefold() in {"", "admin", "replace-this-admin-name"}:
        raise RuntimeError("Set a non-default ADMIN_USERNAME for production")
    if len(password) < 16 or password.casefold() in {
        "change-me",
        "password",
        "replace-with-a-strong-password",
    }:
        raise RuntimeError("Set an ADMIN_PASSWORD of at least 16 characters for production")
    if len(salt) < 32 or "replace" in salt.casefold():
        raise RuntimeError("Set a random ADMIN_PASSWORD_SALT of at least 32 characters for production")
    if not origins or "*" in origins:
        raise RuntimeError("Set explicit CORS_ORIGINS for production; wildcards are not allowed")
    parsed_origins = [urlparse(origin) for origin in origins]
    if any(
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.hostname.casefold() in {"localhost", "127.0.0.1", "::1", "*"}
        or parsed.hostname.casefold().endswith(".localhost")
        or parsed.path
        or parsed.params
        or parsed.query
        or parsed.fragment
        for parsed in parsed_origins
    ):
        raise RuntimeError(
            "Use explicit HTTPS CORS_ORIGINS without localhost or URL paths for production"
        )
    if supabase_requested() and not supabase_configured():
        raise RuntimeError("Configure both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for production")


_validate_runtime_configuration()
if not supabase_requested():
    init_db()

app = FastAPI(
    title="FitSpecs API",
    description="Source-backed laptop hardware compatibility intelligence.",
    version="0.1.0",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_configured_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
_rate_windows: dict[str, deque[float]] = defaultdict(deque)
_report_submission_windows: dict[str, deque[float]] = defaultdict(deque)
_workspace_auth_windows: dict[str, deque[float]] = defaultdict(deque)
_admin_auth_windows: dict[str, deque[float]] = defaultdict(deque)


@app.middleware("http")
async def rate_limit(request: Request, call_next):
    if request.url.path.startswith("/api/"):
        key = request.client.host if request.client else "unknown"
        now = time.monotonic()
        window = _rate_windows[key]
        while window and now - window[0] > 60:
            window.popleft()
        if len(window) >= 120:
            retry_after = max(1, int(60 - (now - window[0])))
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded"},
                headers={"Retry-After": str(retry_after)},
            )
        window.append(now)
    return await call_next(request)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


class LaptopCreate(BaseModel):
    brand: str
    family: str
    model_name: str
    machine_type: Optional[str] = None
    product_number: Optional[str] = None
    region: Optional[str] = None
    release_year: Optional[int] = None
    configuration_label: str = "Unspecified configuration"
    configuration_notes: Optional[str] = None


class LaptopUpdate(BaseModel):
    brand: str
    family: str
    model_name: str
    machine_type: Optional[str] = None
    product_number: Optional[str] = None
    region: Optional[str] = None
    release_year: Optional[int] = None
    configuration_label: str = "Unspecified configuration"
    configuration_notes: Optional[str] = None


class HardwareSpecCreate(BaseModel):
    model_variant_id: int = Field(ge=1)
    component_category: str = Field(min_length=1, max_length=100)
    field_name: str = Field(min_length=1, max_length=200)
    field_value: Optional[str] = None
    unit: Optional[str] = None
    scope: Literal["PLATFORM", "FACTORY_CONFIGURATION"] = "PLATFORM"
    notes: Optional[str] = None
    source_id: Optional[int] = None
    page_number: Optional[int] = Field(default=None, ge=1)
    supporting_excerpt: Optional[str] = None


class PartNumberInput(BaseModel):
    part_number: str = Field(min_length=1, max_length=150)
    identifier_type: Literal["OEM", "FRU", "MPN", "ALIAS", "OTHER"] = "MPN"


class ComponentPayload(BaseModel):
    category: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=200)
    manufacturer: Optional[str] = Field(default=None, max_length=200)
    part_numbers: list[PartNumberInput] = Field(min_length=1)
    interface: Optional[str] = Field(default=None, max_length=200)
    dimensions: Optional[str] = Field(default=None, max_length=200)
    connector_type: Optional[str] = Field(default=None, max_length=200)
    connector_pin_count: Optional[int] = Field(default=None, ge=0)
    voltage: Optional[str] = Field(default=None, max_length=100)
    capacity: Optional[str] = Field(default=None, max_length=100)
    revision: Optional[str] = Field(default=None, max_length=100)
    physical_specifications: dict[str, str] = Field(default_factory=dict)

    @field_validator("category", "name")
    @classmethod
    def nonblank_component_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank")
        return value

    @field_validator("part_numbers")
    @classmethod
    def unique_part_numbers(cls, values: list[PartNumberInput]) -> list[PartNumberInput]:
        for value in values:
            value.part_number = value.part_number.strip()
            if not value.part_number:
                raise ValueError("Part numbers cannot be blank")
        normalized = [value.part_number.casefold() for value in values]
        if len(normalized) != len(set(normalized)):
            raise ValueError("Part numbers must be unique within a component")
        return values


class ComponentComparisonRequest(BaseModel):
    component_ids: list[int] = Field(min_length=2)

    @field_validator("component_ids")
    @classmethod
    def unique_component_ids(cls, values: list[int]) -> list[int]:
        if len(values) != len(set(values)) or any(value < 1 for value in values):
            raise ValueError("Select at least two unique component IDs")
        return values


class ComponentIdentificationSearch(BaseModel):
    part_numbers: list[str] = Field(default_factory=list, max_length=10)
    manufacturer: Optional[str] = Field(default=None, max_length=100)
    revision: Optional[str] = Field(default=None, max_length=160)
    component_category: Optional[str] = Field(default=None, max_length=100)
    additional_info: Optional[str] = Field(default=None, max_length=200)
    visually_confirmed: bool = False

    @field_validator("part_numbers")
    @classmethod
    def clean_part_numbers(cls, values: list[str]) -> list[str]:
        cleaned = [value.strip() for value in values]
        if any(not value or len(value) > 150 for value in cleaned):
            raise ValueError("Part numbers must contain 1 to 150 characters")
        if len({value.casefold() for value in cleaned}) != len(cleaned):
            raise ValueError("Part numbers must be unique")
        return cleaned

    @field_validator("manufacturer", "revision", "component_category", "additional_info")
    @classmethod
    def clean_optional_identification_text(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        value = value.strip()
        return value or None

    @model_validator(mode="after")
    def require_searchable_information(self) -> "ComponentIdentificationSearch":
        if not (
            self.part_numbers
            or self.manufacturer
            or self.revision
            or self.additional_info
        ):
            raise ValueError("Enter a part number, manufacturer, revision, or other search detail")
        if self.visually_confirmed and not self.part_numbers:
            raise ValueError("A visually confirmed search requires at least one part number")
        return self


class WorkspaceRegister(BaseModel):
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=12, max_length=128)
    display_name: str = Field(min_length=1, max_length=100)
    shop_name: str = Field(min_length=1, max_length=150)

    @field_validator("email")
    @classmethod
    def normalize_workspace_email(cls, value: str) -> str:
        value = value.strip().casefold()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid email address")
        return value

    @field_validator("display_name", "shop_name")
    @classmethod
    def normalize_workspace_names(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank")
        return value


class WorkspaceLogin(BaseModel):
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_login_email(cls, value: str) -> str:
        value = value.strip().casefold()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid email address")
        return value


class WorkspaceAccountSetup(BaseModel):
    display_name: str = Field(min_length=1, max_length=100)
    shop_name: str = Field(min_length=1, max_length=150)

    @field_validator("display_name", "shop_name")
    @classmethod
    def normalize_account_names(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank")
        return value


class WorkspaceInvitationCreate(BaseModel):
    email: str = Field(min_length=5, max_length=254)

    @field_validator("email")
    @classmethod
    def normalize_invitation_email(cls, value: str) -> str:
        value = value.strip().casefold()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid email address")
        return value


class WorkspaceInvitationLookup(BaseModel):
    token: str = Field(min_length=32, max_length=128)

    @field_validator("token")
    @classmethod
    def clean_invitation_token(cls, value: str) -> str:
        return value.strip()


class WorkspaceInvitationAccept(WorkspaceInvitationLookup):
    display_name: str = Field(min_length=1, max_length=100)
    password: Optional[str] = Field(default=None, min_length=12, max_length=128)

    @field_validator("display_name")
    @classmethod
    def normalize_invited_display_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank")
        return value


class WorkspaceProfileUpdate(BaseModel):
    display_name: str = Field(min_length=1, max_length=100)
    shop_name: str = Field(min_length=1, max_length=150)

    @field_validator("display_name", "shop_name")
    @classmethod
    def normalize_profile_names(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank")
        return value


class WorkspaceSaveLaptop(BaseModel):
    model_variant_id: int = Field(ge=1)
    note: Optional[str] = Field(default=None, max_length=1000)

    @field_validator("note")
    @classmethod
    def clean_saved_laptop_note(cls, value: Optional[str]) -> Optional[str]:
        return value.strip() or None if value else None


class WorkspaceSavedSearchCreate(BaseModel):
    query: str = Field(min_length=1, max_length=200)
    brand: Optional[str] = Field(default=None, max_length=100)
    component_category: Optional[str] = Field(default=None, max_length=100)

    @field_validator("query", "brand", "component_category")
    @classmethod
    def clean_saved_search_fields(cls, value: Optional[str]) -> Optional[str]:
        return value.strip() or None if value is not None else None


class WorkspaceResearchHistoryCreate(BaseModel):
    event_type: Literal[
        "COMPATIBILITY_REPORT",
        "PHOTO_IDENTIFICATION",
        "COMPONENT_COMPARISON",
    ]
    model_variant_id: Optional[int] = Field(default=None, ge=1)
    component_category: Optional[str] = Field(default=None, max_length=100)
    search_query: Optional[str] = Field(default=None, max_length=200)
    part_numbers: list[str] = Field(default_factory=list, max_length=10)
    manufacturer: Optional[str] = Field(default=None, max_length=100)
    revision: Optional[str] = Field(default=None, max_length=160)
    component_ids: list[int] = Field(default_factory=list, max_length=10)
    result_count: Optional[int] = Field(default=None, ge=0)
    ocr_status: Optional[Literal["available", "no_text", "unavailable", "failed"]] = None

    @model_validator(mode="after")
    def validate_history_event(self) -> "WorkspaceResearchHistoryCreate":
        if self.event_type == "COMPATIBILITY_REPORT" and self.model_variant_id is None:
            raise ValueError("A compatibility report must reference a laptop configuration")
        if self.event_type == "PHOTO_IDENTIFICATION" and not (
            self.part_numbers or self.manufacturer or self.revision or self.search_query
        ):
            raise ValueError("Photo identification history needs at least one corrected search detail")
        if self.event_type == "COMPONENT_COMPARISON" and len(set(self.component_ids)) < 2:
            raise ValueError("A component comparison needs at least two unique component IDs")
        if len(set(self.component_ids)) != len(self.component_ids):
            raise ValueError("Component IDs must be unique")
        if any(component_id < 1 for component_id in self.component_ids):
            raise ValueError("Component IDs must be positive")
        return self


class WorkspaceNoteCreate(BaseModel):
    target_type: Literal["GENERAL", "LAPTOP", "COMPONENT"]
    model_variant_id: Optional[int] = Field(default=None, ge=1)
    component_id: Optional[int] = Field(default=None, ge=1)
    note: str = Field(min_length=1, max_length=5000)

    @field_validator("note")
    @classmethod
    def clean_workspace_note(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Note cannot be blank")
        return value

    @model_validator(mode="after")
    def validate_note_target(self) -> "WorkspaceNoteCreate":
        if self.target_type == "GENERAL" and (
            self.model_variant_id is not None or self.component_id is not None
        ):
            raise ValueError("General notes cannot reference a laptop or component")
        if self.target_type == "LAPTOP" and (
            self.model_variant_id is None or self.component_id is not None
        ):
            raise ValueError("Laptop notes require only a laptop configuration ID")
        if self.target_type == "COMPONENT" and (
            self.component_id is None or self.model_variant_id is not None
        ):
            raise ValueError("Component notes require only a component ID")
        return self


RepairOutcome = Literal[
    "SUCCESSFUL_INSTALLATION",
    "FITTED_DID_NOT_FUNCTION",
    "DID_NOT_FIT",
    "REQUIRED_MODIFICATION",
    "NOT_YET_TESTED",
]
RepairReviewStatus = Literal[
    "PENDING_REVIEW",
    "APPROVED",
    "REJECTED",
    "NEEDS_EVIDENCE",
]


class RepairReportCreate(BaseModel):
    brand: str = Field(min_length=1, max_length=100)
    family: str = Field(min_length=1, max_length=150)
    exact_model: str = Field(min_length=1, max_length=200)
    machine_type: Optional[str] = Field(default=None, max_length=100)
    product_number: Optional[str] = Field(default=None, max_length=100)
    original_part_number: str = Field(min_length=1, max_length=150)
    replacement_part_number: str = Field(min_length=1, max_length=150)
    component_category: str = Field(min_length=1, max_length=100)
    installation_outcome: RepairOutcome
    physically_fitted: Optional[bool] = None
    functioned_correctly: Optional[bool] = None
    modifications_required: Optional[str] = Field(default=None, max_length=3000)
    notes: Optional[str] = Field(default=None, max_length=10000)

    @field_validator(
        "brand",
        "family",
        "exact_model",
        "original_part_number",
        "replacement_part_number",
        "component_category",
    )
    @classmethod
    def required_text_is_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank")
        return value

    @field_validator("machine_type", "product_number", "modifications_required", "notes")
    @classmethod
    def optional_text_is_trimmed(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        value = value.strip()
        return value or None

    @model_validator(mode="after")
    def validate_outcome_details(self) -> "RepairReportCreate":
        if self.installation_outcome == "SUCCESSFUL_INSTALLATION" and (
            self.physically_fitted is not True or self.functioned_correctly is not True
        ):
            raise ValueError("Successful installations must be physically fitted and function correctly")
        if self.installation_outcome == "FITTED_DID_NOT_FUNCTION" and (
            self.physically_fitted is not True or self.functioned_correctly is not False
        ):
            raise ValueError("This outcome requires a fitted component that did not function")
        if self.installation_outcome == "DID_NOT_FIT" and self.physically_fitted is not False:
            raise ValueError("A component that did not fit must be marked as not physically fitted")
        if self.installation_outcome == "DID_NOT_FIT" and self.functioned_correctly is True:
            raise ValueError("A component that did not fit cannot be marked as functioning correctly")
        if self.installation_outcome == "REQUIRED_MODIFICATION" and not self.modifications_required:
            raise ValueError("Describe the modification required")
        if self.installation_outcome == "NOT_YET_TESTED" and self.functioned_correctly is not None:
            raise ValueError("Function status must remain unknown until tested")
        return self


class RepairReportReview(BaseModel):
    decision: Literal["APPROVED", "REJECTED", "NEEDS_EVIDENCE"]
    notes: Optional[str] = Field(default=None, max_length=2000)


class CompatibilityRuleCreate(BaseModel):
    model_variant_id: int = Field(ge=1)
    component_id: Optional[int] = Field(default=None, ge=1)
    component_category: str = Field(min_length=1, max_length=100)
    status: Literal["VERIFIED", "CONDITIONAL", "UNSUPPORTED", "UNKNOWN"]
    conditions: Optional[str] = None
    explanation: str = Field(min_length=1, max_length=5000)
    source_id: int = Field(ge=1)
    document_name: str = Field(min_length=1, max_length=300)
    page_number: int = Field(ge=1)
    supporting_excerpt: str = Field(min_length=1, max_length=5000)
    evidence_claim_id: Optional[int] = Field(default=None, ge=1)
    evidence_type: Literal[
        "MANUFACTURER_DOCUMENTATION",
        "MANUFACTURER_PARTS_CATALOGUE",
        "VERIFIED_TECHNICIAN_INSTALLATION",
        "MULTIPLE_INDEPENDENT_REPAIR_REPORTS",
        "SECONDARY_TECHNICAL_SOURCE",
    ] = "MANUFACTURER_DOCUMENTATION"


class SourceCreate(BaseModel):
    publisher: str = Field(min_length=1, max_length=200)
    title: str = Field(min_length=1, max_length=300)
    source_url: str = Field(min_length=1, max_length=2000)
    document_type: Optional[str] = None
    publication_date: Optional[str] = None

    @field_validator("source_url")
    @classmethod
    def validate_source_url(cls, value: str) -> str:
        parsed = urlparse(value.strip())
        if parsed.scheme not in {"https", "http"} or not parsed.netloc:
            raise ValueError("Source URL must be an absolute HTTP(S) URL")
        return value.strip()


class ReviewDecision(BaseModel):
    reviewer: str = Field(min_length=1, max_length=100)
    decision: str = Field(pattern="^(APPROVED|REJECTED|CONFLICT)$")
    notes: Optional[str] = None


class EvidenceClaimCreate(BaseModel):
    source_id: int = Field(ge=1)
    model_variant_id: Optional[int] = Field(default=None, ge=1)
    component_id: Optional[int] = Field(default=None, ge=1)
    component_category: Optional[str] = None
    field_name: str = Field(min_length=1, max_length=200)
    extracted_value: Optional[str] = None
    page_number: Optional[int] = Field(default=None, ge=1)
    quoted_excerpt: Optional[str] = None
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    extraction_origin: Literal["MANUAL", "AI", "IMPORT"] = "MANUAL"
    evidence_type: Literal[
        "MANUFACTURER_DOCUMENTATION",
        "MANUFACTURER_PARTS_CATALOGUE",
        "VERIFIED_TECHNICIAN_INSTALLATION",
        "MULTIPLE_INDEPENDENT_REPAIR_REPORTS",
        "SECONDARY_TECHNICAL_SOURCE",
    ] = "MANUFACTURER_DOCUMENTATION"


def password_hash(password: str) -> str:
    salt = os.getenv("ADMIN_PASSWORD_SALT", "fitspecs-development-salt").encode()
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 120_000).hex()


basic_security = HTTPBasic(auto_error=False)
bearer_security = HTTPBearer(auto_error=False)


def _workspace_auth_rate_limit(request: Request) -> None:
    key = request.client.host if request.client else "unknown"
    now = time.monotonic()
    window = _workspace_auth_windows[key]
    while window and now - window[0] > 900:
        window.popleft()
    if len(window) >= 10:
        raise HTTPException(status_code=429, detail="Account authentication limit reached")
    window.append(now)


def _admin_auth_window(request: Request) -> deque[float]:
    key = request.client.host if request.client else "unknown"
    now = time.monotonic()
    window = _admin_auth_windows[key]
    while window and now - window[0] > 900:
        window.popleft()
    if len(window) >= 10:
        raise HTTPException(
            status_code=429,
            detail="Administrator authentication limit reached",
            headers={"Retry-After": str(max(1, int(900 - (now - window[0]))))},
        )
    return window


def _workspace_password_digest(password: str, salt: bytes) -> str:
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 310_000).hex()


def _workspace_token_digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _new_workspace_session(connection, user_id: str) -> tuple[str, int]:
    token = secrets.token_urlsafe(48)
    expires_at = int(time.time()) + 30 * 24 * 60 * 60
    connection.execute(
        "DELETE FROM workspace_sessions WHERE expires_at<=?",
        (int(time.time()),),
    )
    connection.execute(
        "INSERT INTO workspace_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)",
        (_workspace_token_digest(token), user_id, expires_at),
    )
    return token, expires_at


def _workspace_member_for_token(token: str) -> dict:
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            identity = authenticate_workspace_user(token)
            if identity is None:
                raise HTTPException(status_code=401, detail="Valid workspace sign-in required")
            rows = get_supabase_client().table("repair_shop_members").select(
                "user_id,shop_id,email,display_name,role,active,repair_shop_accounts!inner(shop_name)"
            ).eq("user_id", identity["user_id"]).limit(1).execute().data or []
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Supabase workspace authentication failed")
            raise HTTPException(status_code=503, detail="Could not authenticate workspace account") from exc
        if not rows or not rows[0].get("active", True):
            raise HTTPException(status_code=403, detail="Workspace account is not set up or has been disabled")
        row = rows[0]
        return {
            "user_id": str(row["user_id"]),
            "shop_id": row["shop_id"],
            "email": row["email"],
            "display_name": row["display_name"],
            "role": row["role"],
            "shop_name": row["repair_shop_accounts"]["shop_name"],
        }

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT m.user_id,m.shop_id,m.email,m.display_name,m.role,a.shop_name
            FROM workspace_sessions s
            JOIN repair_shop_members m ON m.user_id=s.user_id
            JOIN repair_shop_accounts a ON a.id=m.shop_id
            WHERE s.token_hash=? AND s.expires_at>? AND m.active=1
            """,
            (_workspace_token_digest(token), int(time.time())),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=401, detail="Workspace session is invalid or expired")
    return dict(row)


def require_workspace_member(
    token: Optional[HTTPAuthorizationCredentials] = Depends(bearer_security),
) -> dict:
    if token is None or token.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Workspace sign-in required")
    return _workspace_member_for_token(token.credentials)


def optional_workspace_member(
    token: Optional[HTTPAuthorizationCredentials] = Depends(bearer_security),
) -> Optional[dict]:
    if token is None:
        return None
    if token.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Workspace sign-in required")
    return _workspace_member_for_token(token.credentials)


def require_admin(
    request: Request,
    credentials: Optional[HTTPBasicCredentials] = Depends(basic_security),
    token: Optional[HTTPAuthorizationCredentials] = Depends(bearer_security),
) -> dict:
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        if token is None or token.scheme.lower() != "bearer":
            raise HTTPException(status_code=401, detail="Supabase access token required")
        user = authenticate_admin_token(token.credentials)
        if user is None:
            raise HTTPException(status_code=403, detail="An authorized FitSpecs admin role is required")
        return user

    if credentials is None:
        raise HTTPException(status_code=401, detail="Administrator credentials required")
    auth_window = _admin_auth_window(request)
    username = credentials.username.strip()
    password = credentials.password
    candidate_hash = password_hash(password)
    with get_connection() as conn:
        user = conn.execute(
            "SELECT id,username,password_hash,role,active FROM admin_users WHERE username=?",
            (username,),
        ).fetchone()
    if user:
        if not user["active"]:
            raise HTTPException(status_code=403, detail="Account disabled")
        if not secrets.compare_digest(user["password_hash"], candidate_hash):
            auth_window.append(time.monotonic())
            raise HTTPException(status_code=401, detail="Invalid credentials")
        if user["role"] not in {"admin", "reviewer", "editor"}:
            raise HTTPException(status_code=403, detail="Insufficient role")
        auth_window.clear()
        return dict(user)

    legacy_username = os.getenv("ADMIN_USERNAME", "admin")
    legacy_password = os.getenv("ADMIN_PASSWORD", "change-me")
    if not (
        secrets.compare_digest(username, legacy_username)
        and secrets.compare_digest(password, legacy_password)
    ):
        auth_window.append(time.monotonic())
        raise HTTPException(status_code=401, detail="Invalid credentials")
    auth_window.clear()
    return {"username": legacy_username, "role": "admin"}


if not supabase_requested():
    with get_connection() as conn:
        admin_username = os.getenv("ADMIN_USERNAME", "admin")
        admin_password_hash = password_hash(os.getenv("ADMIN_PASSWORD", "change-me"))
        existing_admin = conn.execute(
            "SELECT id FROM admin_users WHERE username=?",
            (admin_username,),
        ).fetchone()
        if existing_admin:
            conn.execute(
                "UPDATE admin_users SET password_hash=? WHERE id=?",
                (admin_password_hash, existing_admin["id"]),
            )
        else:
            conn.execute(
                "INSERT INTO admin_users (username,password_hash,role) VALUES (?,?,?)",
                (admin_username, admin_password_hash, "admin"),
            )


@app.post("/api/workspace/register")
def register_workspace(
    payload: WorkspaceRegister,
    request: Request,
):
    if supabase_requested():
        raise HTTPException(
            status_code=400,
            detail="Create an account with Supabase Auth, then create its repair-shop workspace.",
        )
    _workspace_auth_rate_limit(request)
    user_id = str(uuid4())
    salt = secrets.token_bytes(16)
    try:
        with get_connection() as conn:
            shop_cursor = conn.execute(
                "INSERT INTO repair_shop_accounts (shop_name) VALUES (?)",
                (payload.shop_name,),
            )
            shop_id = shop_cursor.lastrowid
            conn.execute(
                """
                INSERT INTO repair_shop_members
                (user_id,shop_id,email,display_name,role,password_salt,password_hash)
                VALUES (?,?,?,?,?,?,?)
                """,
                (
                    user_id,
                    shop_id,
                    payload.email,
                    payload.display_name,
                    "OWNER",
                    salt.hex(),
                    _workspace_password_digest(payload.password, salt),
                ),
            )
            access_token, expires_at = _new_workspace_session(conn, user_id)
    except sqlite3.IntegrityError as exc:
        raise HTTPException(status_code=409, detail="An account with this email already exists") from exc
    except sqlite3.Error as exc:
        logger.exception("Local workspace registration failed")
        raise HTTPException(status_code=503, detail="Could not create workspace account") from exc
    return {
        "access_token": access_token,
        "expires_at": expires_at,
        "member": {
            "user_id": user_id,
            "shop_id": shop_id,
            "email": payload.email,
            "display_name": payload.display_name,
            "role": "OWNER",
            "shop_name": payload.shop_name,
        },
    }


@app.post("/api/workspace/login")
def login_workspace(payload: WorkspaceLogin, request: Request):
    if supabase_requested():
        raise HTTPException(status_code=400, detail="Use Supabase Auth to sign in to this workspace.")
    _workspace_auth_rate_limit(request)
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT m.user_id,m.shop_id,m.email,m.display_name,m.role,m.password_salt,
                   m.password_hash,m.active,a.shop_name
            FROM repair_shop_members m
            JOIN repair_shop_accounts a ON a.id=m.shop_id
            WHERE lower(m.email)=lower(?)
            """,
            (payload.email,),
        ).fetchone()
        if (
            row is None
            or not row["active"]
            or not secrets.compare_digest(
                row["password_hash"],
                _workspace_password_digest(payload.password, bytes.fromhex(row["password_salt"])),
            )
        ):
            raise HTTPException(status_code=401, detail="Email or password is incorrect")
        access_token, expires_at = _new_workspace_session(conn, row["user_id"])
    return {
        "access_token": access_token,
        "expires_at": expires_at,
        "member": {
            "user_id": row["user_id"],
            "shop_id": row["shop_id"],
            "email": row["email"],
            "display_name": row["display_name"],
            "role": row["role"],
            "shop_name": row["shop_name"],
        },
    }


@app.post("/api/workspace/account")
def create_supabase_workspace_account(
    payload: WorkspaceAccountSetup,
    token: Optional[HTTPAuthorizationCredentials] = Depends(bearer_security),
):
    if not supabase_requested() or not supabase_configured():
        raise HTTPException(status_code=400, detail="Supabase workspace setup is not enabled")
    if token is None or token.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Supabase sign-in required")
    try:
        identity = authenticate_workspace_user(token.credentials)
        if identity is None or not identity["email"]:
            raise HTTPException(status_code=401, detail="Valid Supabase sign-in required")
        response = get_supabase_client().rpc(
            "create_repair_shop_workspace",
            {
                "p_user_id": identity["user_id"],
                "p_email": identity["email"],
                "p_display_name": payload.display_name,
                "p_shop_name": payload.shop_name,
            },
        ).execute()
        return response.data
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Supabase workspace account setup failed")
        code = getattr(exc, "code", None)
        if code == "23505":
            raise HTTPException(status_code=409, detail="This Supabase user already has a workspace") from exc
        raise HTTPException(status_code=503, detail="Could not create repair-shop workspace") from exc


@app.get("/api/workspace/me")
def workspace_me(member: dict = Depends(require_workspace_member)):
    return member


@app.patch("/api/workspace/me")
def update_workspace_profile(
    payload: WorkspaceProfileUpdate,
    member: dict = Depends(require_workspace_member),
):
    if supabase_requested():
        try:
            response = get_supabase_client().rpc(
                "update_repair_shop_workspace",
                {
                    "p_user_id": member["user_id"],
                    "p_shop_name": payload.shop_name,
                    "p_display_name": payload.display_name,
                },
            ).execute()
            return response.data
        except Exception as exc:
            logger.exception("Supabase workspace profile update failed")
            raise HTTPException(status_code=503, detail="Could not update workspace settings") from exc
    with get_connection() as conn:
        conn.execute(
            "UPDATE repair_shop_accounts SET shop_name=? WHERE id=?",
            (payload.shop_name, member["shop_id"]),
        )
        conn.execute(
            "UPDATE repair_shop_members SET display_name=? WHERE user_id=? AND shop_id=?",
            (payload.display_name, member["user_id"], member["shop_id"]),
        )
    return {**member, "shop_name": payload.shop_name, "display_name": payload.display_name}


@app.post("/api/workspace/invitations")
def create_workspace_invitation(
    payload: WorkspaceInvitationCreate,
    member: dict = Depends(require_workspace_member),
):
    if member["role"] != "OWNER":
        raise HTTPException(status_code=403, detail="Only workspace owners can invite technicians")

    invitation_token = secrets.token_urlsafe(32)
    token_hash = _workspace_token_digest(invitation_token)
    expires_at_epoch = int(time.time()) + 7 * 24 * 60 * 60
    expires_at_iso = datetime.fromtimestamp(expires_at_epoch).astimezone().isoformat()
    if supabase_requested():
        client = get_supabase_client()
        try:
            existing_member = client.table("repair_shop_members").select("user_id").eq(
                "email", payload.email
            ).limit(1).execute().data or []
            if existing_member:
                raise HTTPException(status_code=409, detail="This email already belongs to a workspace member")
            pending = client.table("workspace_invitations").select(
                "id", count="exact", head=True
            ).eq("shop_id", member["shop_id"]).is_("accepted_at", "null").is_(
                "revoked_at", "null"
            ).gt("expires_at", datetime.now().astimezone().isoformat()).execute().count or 0
            if pending >= 50:
                raise HTTPException(status_code=429, detail="This workspace has reached its pending invitation limit")
            client.table("workspace_invitations").update(
                {"revoked_at": datetime.now().astimezone().isoformat()}
            ).eq("shop_id", member["shop_id"]).eq("email", payload.email).is_(
                "accepted_at", "null"
            ).is_("revoked_at", "null").execute()
            row = client.table("workspace_invitations").insert(
                {
                    "shop_id": member["shop_id"],
                    "email": payload.email,
                    "role": "TECHNICIAN",
                    "token_hash": token_hash,
                    "created_by": member["user_id"],
                    "expires_at": expires_at_iso,
                }
            ).select("id,email,role,expires_at,created_at").execute().data[0]
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Supabase workspace invitation creation failed")
            if getattr(exc, "code", None) == "23505":
                raise HTTPException(status_code=409, detail="An active invitation already exists for this email") from exc
            raise HTTPException(status_code=503, detail="Could not create technician invitation") from exc
    else:
        try:
            with get_connection() as conn:
                conn.execute("BEGIN IMMEDIATE")
                existing_member = conn.execute(
                    "SELECT user_id FROM repair_shop_members WHERE lower(email)=?",
                    (payload.email,),
                ).fetchone()
                if existing_member:
                    raise HTTPException(status_code=409, detail="This email already belongs to a workspace member")
                pending = conn.execute(
                    """
                    SELECT COUNT(*) FROM workspace_invitations
                    WHERE shop_id=? AND accepted_at IS NULL AND revoked_at IS NULL
                      AND expires_at>?
                    """,
                    (member["shop_id"], int(time.time())),
                ).fetchone()[0]
                if pending >= 50:
                    raise HTTPException(status_code=429, detail="This workspace has reached its pending invitation limit")
                conn.execute(
                    """
                    UPDATE workspace_invitations SET revoked_at=?
                    WHERE shop_id=? AND lower(email)=?
                      AND accepted_at IS NULL AND revoked_at IS NULL
                    """,
                    (int(time.time()), member["shop_id"], payload.email),
                )
                cursor = conn.execute(
                    """
                    INSERT INTO workspace_invitations
                    (shop_id,email,role,token_hash,created_by,expires_at)
                    VALUES (?,?,'TECHNICIAN',?,?,?)
                    """,
                    (
                        member["shop_id"],
                        payload.email,
                        token_hash,
                        member["user_id"],
                        expires_at_epoch,
                    ),
                )
                row = conn.execute(
                    """
                    SELECT id,email,role,expires_at,created_at
                    FROM workspace_invitations WHERE id=?
                    """,
                    (cursor.lastrowid,),
                ).fetchone()
        except HTTPException:
            raise
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="An active invitation already exists for this email") from exc
        except sqlite3.Error as exc:
            logger.exception("Local workspace invitation creation failed")
            raise HTTPException(status_code=503, detail="Could not create technician invitation") from exc
        row = dict(row)

    return {**row, "invitation_token": invitation_token}


@app.post("/api/workspace/invitations/lookup")
def lookup_workspace_invitation(payload: WorkspaceInvitationLookup):
    token_hash = _workspace_token_digest(payload.token)
    if supabase_requested():
        rows = get_supabase_client().table("workspace_invitations").select(
            "email,role,expires_at,repair_shop_accounts!inner(shop_name)"
        ).eq("token_hash", token_hash).is_("accepted_at", "null").is_(
            "revoked_at", "null"
        ).gt("expires_at", datetime.now().astimezone().isoformat()).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Invitation is invalid or expired")
        row = rows[0]
        return {
            "email": row["email"],
            "role": row["role"],
            "shop_name": row["repair_shop_accounts"]["shop_name"],
            "expires_at": row["expires_at"],
        }

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT i.email,i.role,i.expires_at,a.shop_name
            FROM workspace_invitations i
            JOIN repair_shop_accounts a ON a.id=i.shop_id
            WHERE i.token_hash=? AND i.accepted_at IS NULL AND i.revoked_at IS NULL
              AND i.expires_at>?
            """,
            (token_hash, int(time.time())),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Invitation is invalid or expired")
    return dict(row)


@app.post("/api/workspace/invitations/accept")
def accept_workspace_invitation(
    payload: WorkspaceInvitationAccept,
    token: Optional[HTTPAuthorizationCredentials] = Depends(bearer_security),
):
    token_hash = _workspace_token_digest(payload.token)
    if supabase_requested():
        if token is None or token.scheme.lower() != "bearer":
            raise HTTPException(status_code=401, detail="Sign in with the invited Supabase email first")
        try:
            identity = authenticate_workspace_user(token.credentials)
            if identity is None or not identity["email"]:
                raise HTTPException(status_code=401, detail="Valid Supabase sign-in required")
            response = get_supabase_client().rpc(
                "accept_repair_shop_invitation",
                {
                    "p_user_id": identity["user_id"],
                    "p_email": identity["email"],
                    "p_display_name": payload.display_name,
                    "p_token_hash": token_hash,
                },
            ).execute()
            return response.data
        except HTTPException:
            raise
        except Exception as exc:
            code = getattr(exc, "code", None)
            if code == "P0002":
                raise HTTPException(status_code=404, detail="Invitation is invalid, expired, or for another email") from exc
            if code == "23505":
                raise HTTPException(status_code=409, detail="This Supabase account already belongs to a workspace") from exc
            logger.exception("Supabase workspace invitation acceptance failed")
            raise HTTPException(status_code=503, detail="Could not accept technician invitation") from exc

    if not payload.password:
        raise HTTPException(status_code=422, detail="A password of at least 12 characters is required")
    salt = secrets.token_bytes(16)
    user_id = str(uuid4())
    with get_connection() as conn:
        conn.execute("BEGIN IMMEDIATE")
        invitation = conn.execute(
            """
            SELECT id,shop_id,email,role FROM workspace_invitations
            WHERE token_hash=? AND accepted_at IS NULL AND revoked_at IS NULL
              AND expires_at>?
            """,
            (token_hash, int(time.time())),
        ).fetchone()
        if invitation is None:
            raise HTTPException(status_code=404, detail="Invitation is invalid, expired, or already used")
        existing_member = conn.execute(
            "SELECT user_id FROM repair_shop_members WHERE lower(email)=?",
            (invitation["email"],),
        ).fetchone()
        if existing_member:
            raise HTTPException(status_code=409, detail="This email already belongs to a workspace member")
        conn.execute(
            """
            INSERT INTO repair_shop_members
            (user_id,shop_id,email,display_name,role,password_salt,password_hash)
            VALUES (?,?,?,?,?,?,?)
            """,
            (
                user_id,
                invitation["shop_id"],
                invitation["email"],
                payload.display_name,
                invitation["role"],
                salt.hex(),
                _workspace_password_digest(payload.password, salt),
            ),
        )
        conn.execute(
            "UPDATE workspace_invitations SET accepted_at=? WHERE id=?",
            (int(time.time()), invitation["id"]),
        )
        access_token, expires_at = _new_workspace_session(conn, user_id)
        shop = conn.execute(
            "SELECT shop_name FROM repair_shop_accounts WHERE id=?",
            (invitation["shop_id"],),
        ).fetchone()
    return {
        "access_token": access_token,
        "expires_at": expires_at,
        "member": {
            "user_id": user_id,
            "shop_id": invitation["shop_id"],
            "email": invitation["email"],
            "display_name": payload.display_name,
            "role": invitation["role"],
            "shop_name": shop["shop_name"],
        },
    }


@app.delete("/api/workspace/invitations/{invitation_id}")
def revoke_workspace_invitation(
    invitation_id: int,
    member: dict = Depends(require_workspace_member),
):
    if member["role"] != "OWNER":
        raise HTTPException(status_code=403, detail="Only workspace owners can revoke invitations")
    if supabase_requested():
        rows = get_supabase_client().table("workspace_invitations").update(
            {"revoked_at": datetime.now().astimezone().isoformat()}
        ).eq("id", invitation_id).eq("shop_id", member["shop_id"]).is_(
            "accepted_at", "null"
        ).is_("revoked_at", "null").select("id").execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Pending invitation not found")
        return {"revoked": True}
    with get_connection() as conn:
        cursor = conn.execute(
            """
            UPDATE workspace_invitations SET revoked_at=?
            WHERE id=? AND shop_id=? AND accepted_at IS NULL AND revoked_at IS NULL
            """,
            (int(time.time()), invitation_id, member["shop_id"]),
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Pending invitation not found")
    return {"revoked": True}


@app.post("/api/workspace/logout")
def logout_workspace(
    token: Optional[HTTPAuthorizationCredentials] = Depends(bearer_security),
):
    if token is None or token.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Workspace sign-in required")
    if not supabase_requested():
        with get_connection() as conn:
            conn.execute(
                "DELETE FROM workspace_sessions WHERE token_hash=?",
                (_workspace_token_digest(token.credentials),),
            )
    return {"signed_out": True}


def _workspace_history_output(row: dict) -> dict:
    record = dict(row)
    if "part_numbers_json" in record:
        record["part_numbers"] = json.loads(record.pop("part_numbers_json") or "[]")
    if "component_ids_json" in record:
        record["component_ids"] = json.loads(record.pop("component_ids_json") or "[]")
    return record


@app.get("/api/workspace/dashboard")
def workspace_dashboard(member: dict = Depends(require_workspace_member)):
    try:
        if supabase_requested():
            client = get_supabase_client()
            shop_id = member["shop_id"]
            saved_rows = client.table("workspace_saved_laptops").select(
                "id,model_variant_id,note,created_at,model_variants!inner("
                "id,machine_type,product_number,region,configuration_label,"
                "laptop_models!inner(model_name,laptop_families!inner("
                "family_name,brands!inner(name))))"
            ).eq("shop_id", shop_id).eq(
                "model_variants.published", True
            ).order("created_at", desc=True).limit(100).execute().data or []
            saved_laptops = [
                {
                    "id": row["id"],
                    "model_variant_id": row["model_variant_id"],
                    "note": row["note"],
                    "created_at": row["created_at"],
                    "laptop": {
                        "id": row["model_variants"]["id"],
                        "brand": row["model_variants"]["laptop_models"]["laptop_families"]["brands"]["name"],
                        "family_name": row["model_variants"]["laptop_models"]["laptop_families"]["family_name"],
                        "model_name": row["model_variants"]["laptop_models"]["model_name"],
                        "machine_type": row["model_variants"]["machine_type"],
                        "product_number": row["model_variants"]["product_number"],
                        "region": row["model_variants"]["region"],
                        "configuration_label": row["model_variants"]["configuration_label"],
                    },
                }
                for row in saved_rows
            ]
            searches = client.table("workspace_saved_searches").select(
                "id,query,brand,component_category,created_at"
            ).eq("shop_id", shop_id).order("created_at", desc=True).limit(100).execute().data or []
            history_rows = client.table("workspace_research_history").select(
                "id,event_type,model_variant_id,component_category,search_query,"
                "part_numbers,manufacturer,revision,component_ids,result_count,ocr_status,created_at"
            ).eq("shop_id", shop_id).order("created_at", desc=True).limit(100).execute().data or []
            notes = client.table("workspace_notes").select(
                "id,target_type,model_variant_id,component_id,note,created_at,updated_at"
            ).eq("created_by", member["user_id"]).order("created_at", desc=True).limit(100).execute().data or []
            report_rows = client.table("repair_outcome_reports").select(
                "id,brand,family,exact_model,original_part_number,replacement_part_number,"
                "component_category,installation_outcome,review_status,review_notes,submitted_at"
            ).eq("workspace_shop_id", shop_id).order("submitted_at", desc=True).limit(100).execute().data or []
            if member["role"] == "OWNER":
                invitations = client.table("workspace_invitations").select(
                    "id,email,role,expires_at,created_at"
                ).eq("shop_id", shop_id).is_("accepted_at", "null").is_(
                    "revoked_at", "null"
                ).gt("expires_at", datetime.now().astimezone().isoformat()).order(
                    "created_at", desc=True
                ).limit(100).execute().data or []
                pending_invitation_count = client.table("workspace_invitations").select(
                    "id", count="exact", head=True
                ).eq("shop_id", shop_id).is_("accepted_at", "null").is_(
                    "revoked_at", "null"
                ).gt("expires_at", datetime.now().astimezone().isoformat()).execute().count or 0
            else:
                invitations = []
                pending_invitation_count = 0

            def count_rows(
                table: str,
                filter_column: Optional[str] = None,
                filter_value=None,
                scope_column: str = "shop_id",
                scope_value=None,
            ) -> int:
                query = client.table(table).select("id", count="exact", head=True)
                if scope_column:
                    query = query.eq(scope_column, shop_id if scope_value is None else scope_value)
                if filter_column:
                    query = query.eq(filter_column, filter_value)
                return query.execute().count or 0

            stats = {
                "saved_laptops": count_rows("workspace_saved_laptops"),
                "saved_searches": count_rows("workspace_saved_searches"),
                "research_history": count_rows("workspace_research_history"),
                "repair_reports": count_rows(
                    "repair_outcome_reports",
                    scope_column="workspace_shop_id",
                ),
                "pending_repair_reports": count_rows(
                    "repair_outcome_reports",
                    "review_status",
                    "PENDING_REVIEW",
                    "workspace_shop_id",
                ),
                "pending_invitations": pending_invitation_count,
                "notes": count_rows(
                    "workspace_notes",
                    scope_column="created_by",
                    scope_value=member["user_id"],
                ),
            }
            history = [
                {
                    **row,
                    "part_numbers": row.get("part_numbers") or [],
                    "component_ids": row.get("component_ids") or [],
                }
                for row in history_rows
            ]
        else:
            with get_connection() as conn:
                saved_laptops = [
                    {
                        "id": row["id"],
                        "model_variant_id": row["model_variant_id"],
                        "note": row["note"],
                        "created_at": row["created_at"],
                        "laptop": {
                            "id": row["model_variant_id"],
                            "brand": row["brand"],
                            "family_name": row["family_name"],
                            "model_name": row["model_name"],
                            "machine_type": row["machine_type"],
                            "product_number": row["product_number"],
                            "region": row["region"],
                            "configuration_label": row["configuration_label"],
                        },
                    }
                    for row in conn.execute(
                        """
                        SELECT s.id,s.model_variant_id,s.note,s.created_at,v.machine_type,
                               v.product_number,v.region,v.configuration_label,m.model_name,
                               f.family_name,b.name AS brand
                        FROM workspace_saved_laptops s
                        JOIN model_variants v ON v.id=s.model_variant_id AND v.published=1
                        JOIN laptop_models m ON m.id=v.model_id
                        JOIN laptop_families f ON f.id=m.family_id
                        JOIN brands b ON b.id=f.brand_id
                        WHERE s.shop_id=? ORDER BY s.created_at DESC LIMIT 100
                        """,
                        (member["shop_id"],),
                    ).fetchall()
                ]
                searches = [
                    dict(row) for row in conn.execute(
                        """
                        SELECT id,query,brand,component_category,created_at
                        FROM workspace_saved_searches
                        WHERE shop_id=? ORDER BY created_at DESC LIMIT 100
                        """,
                        (member["shop_id"],),
                    ).fetchall()
                ]
                history = [
                    _workspace_history_output(row)
                    for row in conn.execute(
                        """
                        SELECT id,event_type,model_variant_id,component_category,search_query,
                               part_numbers_json,manufacturer,revision,component_ids_json,
                               result_count,ocr_status,created_at
                        FROM workspace_research_history
                        WHERE shop_id=? ORDER BY created_at DESC LIMIT 100
                        """,
                        (member["shop_id"],),
                    ).fetchall()
                ]
                notes = [
                    dict(row) for row in conn.execute(
                        """
                        SELECT id,target_type,model_variant_id,component_id,note,created_at,updated_at
                        FROM workspace_notes WHERE created_by=?
                        ORDER BY created_at DESC LIMIT 100
                        """,
                        (member["user_id"],),
                    ).fetchall()
                ]
                report_rows = [
                    dict(row) for row in conn.execute(
                        """
                        SELECT id,brand,family,exact_model,original_part_number,
                               replacement_part_number,component_category,installation_outcome,
                               review_status,review_notes,submitted_at
                        FROM repair_outcome_reports
                        WHERE workspace_shop_id=? ORDER BY submitted_at DESC LIMIT 100
                        """,
                        (member["shop_id"],),
                    ).fetchall()
                ]
                if member["role"] == "OWNER":
                    invitations = [
                        dict(row) for row in conn.execute(
                            """
                            SELECT id,email,role,expires_at,created_at
                            FROM workspace_invitations
                            WHERE shop_id=? AND accepted_at IS NULL AND revoked_at IS NULL
                              AND expires_at>?
                            ORDER BY created_at DESC LIMIT 100
                            """,
                            (member["shop_id"], int(time.time())),
                        ).fetchall()
                    ]
                    pending_invitation_count = conn.execute(
                        """
                        SELECT COUNT(*) FROM workspace_invitations
                        WHERE shop_id=? AND accepted_at IS NULL AND revoked_at IS NULL
                          AND expires_at>?
                        """,
                        (member["shop_id"], int(time.time())),
                    ).fetchone()[0]
                else:
                    invitations = []
                    pending_invitation_count = 0
                stats = {
                    "saved_laptops": conn.execute(
                        "SELECT COUNT(*) FROM workspace_saved_laptops WHERE shop_id=?",
                        (member["shop_id"],),
                    ).fetchone()[0],
                    "saved_searches": conn.execute(
                        "SELECT COUNT(*) FROM workspace_saved_searches WHERE shop_id=?",
                        (member["shop_id"],),
                    ).fetchone()[0],
                    "research_history": conn.execute(
                        "SELECT COUNT(*) FROM workspace_research_history WHERE shop_id=?",
                        (member["shop_id"],),
                    ).fetchone()[0],
                    "repair_reports": conn.execute(
                        "SELECT COUNT(*) FROM repair_outcome_reports WHERE workspace_shop_id=?",
                        (member["shop_id"],),
                    ).fetchone()[0],
                    "pending_repair_reports": conn.execute(
                        """
                        SELECT COUNT(*) FROM repair_outcome_reports
                        WHERE workspace_shop_id=? AND review_status='PENDING_REVIEW'
                        """,
                        (member["shop_id"],),
                    ).fetchone()[0],
                    "pending_invitations": pending_invitation_count,
                    "notes": conn.execute(
                        "SELECT COUNT(*) FROM workspace_notes WHERE created_by=?",
                        (member["user_id"],),
                    ).fetchone()[0],
                }
    except Exception as exc:
        logger.exception("Workspace dashboard query failed")
        raise HTTPException(status_code=503, detail="Could not load repair-shop workspace") from exc
    return {
        "member": member,
        "stats": stats,
        "saved_laptops": saved_laptops,
        "saved_searches": searches,
        "research_history": history,
        "repair_reports": report_rows,
        "invitations": invitations,
        "notes": notes,
    }


@app.post("/api/workspace/saved-laptops")
def save_workspace_laptop(
    payload: WorkspaceSaveLaptop,
    member: dict = Depends(require_workspace_member),
):
    if supabase_requested():
        client = get_supabase_client()
        try:
            variant = client.table("model_variants").select("id").eq(
                "id", payload.model_variant_id
            ).eq("published", True).limit(1).execute().data or []
            if not variant:
                raise HTTPException(status_code=404, detail="Published laptop configuration not found")
            row = client.table("workspace_saved_laptops").insert(
                {
                    "shop_id": member["shop_id"],
                    "model_variant_id": payload.model_variant_id,
                    "saved_by": member["user_id"],
                    "note": payload.note,
                }
            ).select("id,model_variant_id,note,created_at").execute().data[0]
            return row
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Supabase saved laptop creation failed")
            if getattr(exc, "code", None) == "23505":
                raise HTTPException(status_code=409, detail="This laptop is already saved to the shop workspace") from exc
            raise HTTPException(status_code=503, detail="Could not save laptop configuration") from exc
    with get_connection() as conn:
        variant = conn.execute(
            "SELECT id FROM model_variants WHERE id=? AND published=1",
            (payload.model_variant_id,),
        ).fetchone()
        if variant is None:
            raise HTTPException(status_code=404, detail="Published laptop configuration not found")
        try:
            cursor = conn.execute(
                """
                INSERT INTO workspace_saved_laptops
                (shop_id,model_variant_id,saved_by,note)
                VALUES (?,?,?,?)
                """,
                (member["shop_id"], payload.model_variant_id, member["user_id"], payload.note),
            )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="This laptop is already saved to the shop workspace") from exc
        row = conn.execute(
            "SELECT id,model_variant_id,note,created_at FROM workspace_saved_laptops WHERE id=?",
            (cursor.lastrowid,),
        ).fetchone()
    return dict(row)


@app.delete("/api/workspace/saved-laptops/{saved_laptop_id}")
def remove_workspace_laptop(
    saved_laptop_id: int,
    member: dict = Depends(require_workspace_member),
):
    if supabase_requested():
        result = get_supabase_client().table("workspace_saved_laptops").delete().eq(
            "id", saved_laptop_id
        ).eq("shop_id", member["shop_id"]).select("id").execute().data or []
        if not result:
            raise HTTPException(status_code=404, detail="Saved laptop not found")
        return {"deleted": True}
    with get_connection() as conn:
        cursor = conn.execute(
            "DELETE FROM workspace_saved_laptops WHERE id=? AND shop_id=?",
            (saved_laptop_id, member["shop_id"]),
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Saved laptop not found")
    return {"deleted": True}


@app.post("/api/workspace/saved-searches")
def create_workspace_saved_search(
    payload: WorkspaceSavedSearchCreate,
    member: dict = Depends(require_workspace_member),
):
    if supabase_requested():
        try:
            row = get_supabase_client().table("workspace_saved_searches").insert(
                {
                    "shop_id": member["shop_id"],
                    "created_by": member["user_id"],
                    "query": payload.query,
                    "brand": payload.brand,
                    "component_category": payload.component_category,
                }
            ).select("id,query,brand,component_category,created_at").execute().data[0]
            return row
        except Exception as exc:
            logger.exception("Supabase saved search creation failed")
            raise HTTPException(status_code=503, detail="Could not save search") from exc
    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO workspace_saved_searches
            (shop_id,created_by,query,brand,component_category)
            VALUES (?,?,?,?,?)
            """,
            (
                member["shop_id"],
                member["user_id"],
                payload.query,
                payload.brand,
                payload.component_category,
            ),
        )
        row = conn.execute(
            """
            SELECT id,query,brand,component_category,created_at
            FROM workspace_saved_searches WHERE id=?
            """,
            (cursor.lastrowid,),
        ).fetchone()
    return dict(row)


@app.delete("/api/workspace/saved-searches/{search_id}")
def remove_workspace_saved_search(
    search_id: int,
    member: dict = Depends(require_workspace_member),
):
    if supabase_requested():
        rows = get_supabase_client().table("workspace_saved_searches").delete().eq(
            "id", search_id
        ).eq("shop_id", member["shop_id"]).select("id").execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Saved search not found")
        return {"deleted": True}
    with get_connection() as conn:
        cursor = conn.execute(
            "DELETE FROM workspace_saved_searches WHERE id=? AND shop_id=?",
            (search_id, member["shop_id"]),
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Saved search not found")
    return {"deleted": True}


@app.post("/api/workspace/history")
def create_workspace_history(
    payload: WorkspaceResearchHistoryCreate,
    member: dict = Depends(require_workspace_member),
):
    if payload.model_variant_id is not None:
        if supabase_requested():
            valid = get_supabase_client().table("model_variants").select("id").eq(
                "id", payload.model_variant_id
            ).eq("published", True).limit(1).execute().data
        else:
            with get_connection() as conn:
                valid = conn.execute(
                    "SELECT id FROM model_variants WHERE id=? AND published=1",
                    (payload.model_variant_id,),
                ).fetchone()
        if not valid:
            raise HTTPException(status_code=404, detail="Published laptop configuration not found")
    if payload.component_ids:
        if supabase_requested():
            valid_ids = {
                row["id"] for row in get_supabase_client().table("components").select(
                    "id"
                ).in_("id", payload.component_ids).eq("published", True).execute().data or []
            }
        else:
            placeholders = ",".join("?" for _ in payload.component_ids)
            with get_connection() as conn:
                valid_ids = {
                    row["id"] for row in conn.execute(
                        f"SELECT id FROM components WHERE published=1 AND id IN ({placeholders})",
                        tuple(payload.component_ids),
                    ).fetchall()
                }
        if valid_ids != set(payload.component_ids):
            raise HTTPException(status_code=404, detail="One or more published components were not found")

    if supabase_requested():
        try:
            row = get_supabase_client().table("workspace_research_history").insert(
                {
                    "shop_id": member["shop_id"],
                    "created_by": member["user_id"],
                    "event_type": payload.event_type,
                    "model_variant_id": payload.model_variant_id,
                    "component_category": payload.component_category,
                    "search_query": payload.search_query,
                    "part_numbers": payload.part_numbers,
                    "manufacturer": payload.manufacturer,
                    "revision": payload.revision,
                    "component_ids": payload.component_ids,
                    "result_count": payload.result_count,
                    "ocr_status": payload.ocr_status,
                }
            ).select("id,event_type,model_variant_id,component_category,search_query,part_numbers,manufacturer,revision,component_ids,result_count,ocr_status,created_at").execute().data[0]
            return row
        except Exception as exc:
            logger.exception("Supabase workspace history insert failed")
            raise HTTPException(status_code=503, detail="Could not save research history") from exc
    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO workspace_research_history
            (shop_id,created_by,event_type,model_variant_id,component_category,search_query,
             part_numbers_json,manufacturer,revision,component_ids_json,result_count,ocr_status)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
            """,
            (
                member["shop_id"],
                member["user_id"],
                payload.event_type,
                payload.model_variant_id,
                payload.component_category,
                payload.search_query,
                json.dumps(payload.part_numbers),
                payload.manufacturer,
                payload.revision,
                json.dumps(payload.component_ids),
                payload.result_count,
                payload.ocr_status,
            ),
        )
        row = conn.execute(
            """
            SELECT id,event_type,model_variant_id,component_category,search_query,
                   part_numbers_json,manufacturer,revision,component_ids_json,result_count,
                   ocr_status,created_at
            FROM workspace_research_history WHERE id=?
            """,
            (cursor.lastrowid,),
        ).fetchone()
    return _workspace_history_output(row)


@app.delete("/api/workspace/history/{history_id}")
def remove_workspace_history(
    history_id: int,
    member: dict = Depends(require_workspace_member),
):
    if supabase_requested():
        rows = get_supabase_client().table("workspace_research_history").delete().eq(
            "id", history_id
        ).eq("shop_id", member["shop_id"]).select("id").execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Research history entry not found")
        return {"deleted": True}
    with get_connection() as conn:
        cursor = conn.execute(
            "DELETE FROM workspace_research_history WHERE id=? AND shop_id=?",
            (history_id, member["shop_id"]),
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Research history entry not found")
    return {"deleted": True}


@app.post("/api/workspace/notes")
def create_workspace_note(
    payload: WorkspaceNoteCreate,
    member: dict = Depends(require_workspace_member),
):
    if payload.target_type == "LAPTOP":
        if supabase_requested():
            exists = get_supabase_client().table("model_variants").select("id").eq(
                "id", payload.model_variant_id
            ).eq("published", True).limit(1).execute().data
        else:
            with get_connection() as conn:
                exists = conn.execute(
                    "SELECT id FROM model_variants WHERE id=? AND published=1",
                    (payload.model_variant_id,),
                ).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Published laptop configuration not found")
    if payload.target_type == "COMPONENT":
        if supabase_requested():
            exists = get_supabase_client().table("components").select("id").eq(
                "id", payload.component_id
            ).eq("published", True).limit(1).execute().data
        else:
            with get_connection() as conn:
                exists = conn.execute(
                    "SELECT id FROM components WHERE id=? AND published=1",
                    (payload.component_id,),
                ).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Published component not found")
    note_values = {
        "shop_id": member["shop_id"],
        "created_by": member["user_id"],
        "target_type": payload.target_type,
        "model_variant_id": payload.model_variant_id,
        "component_id": payload.component_id,
        "note": payload.note,
    }
    if supabase_requested():
        try:
            row = get_supabase_client().table("workspace_notes").insert(
                note_values
            ).select("id,target_type,model_variant_id,component_id,note,created_at,updated_at").execute().data[0]
            return row
        except Exception as exc:
            logger.exception("Supabase workspace note creation failed")
            raise HTTPException(status_code=503, detail="Could not save note") from exc
    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO workspace_notes
            (shop_id,created_by,target_type,model_variant_id,component_id,note)
            VALUES (?,?,?,?,?,?)
            """,
            (
                note_values["shop_id"],
                note_values["created_by"],
                note_values["target_type"],
                note_values["model_variant_id"],
                note_values["component_id"],
                note_values["note"],
            ),
        )
        row = conn.execute(
            """
            SELECT id,target_type,model_variant_id,component_id,note,created_at,updated_at
            FROM workspace_notes WHERE id=?
            """,
            (cursor.lastrowid,),
        ).fetchone()
    return dict(row)


@app.delete("/api/workspace/notes/{note_id}")
def remove_workspace_note(
    note_id: int,
    member: dict = Depends(require_workspace_member),
):
    if supabase_requested():
        rows = get_supabase_client().table("workspace_notes").delete().eq(
            "id", note_id
        ).eq("created_by", member["user_id"]).select("id").execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Workspace note not found")
        return {"deleted": True}
    with get_connection() as conn:
        cursor = conn.execute(
            "DELETE FROM workspace_notes WHERE id=? AND created_by=?",
            (note_id, member["user_id"]),
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Workspace note not found")
    return {"deleted": True}


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "FitSpecs API"}


@app.get("/api/brands")
def brands():
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            return supabase_brands()
        except Exception as exc:
            logger.exception("Supabase brand query failed")
            raise HTTPException(status_code=503, detail="Database is temporarily unavailable") from exc
    with get_connection() as conn:
        rows = conn.execute("SELECT id,name,slug,website FROM brands ORDER BY name").fetchall()
    return [dict(row) for row in rows]


@app.get("/api/laptops")
def laptops(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    brand: Optional[str] = Query(default=None, max_length=100),
):
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            items, total = supabase_search_laptops("", brand, limit, offset)
            return {"items": items, "total": total}
        except Exception as exc:
            logger.exception("Supabase laptop list query failed")
            raise HTTPException(status_code=503, detail="Database is temporarily unavailable") from exc
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT v.id,v.model_id,v.model_name,v.machine_type,v.product_number,v.region,v.release_year,
                   v.configuration_label,v.configuration_notes,b.name AS brand,f.family_name
            FROM model_variants v
            JOIN laptop_families f ON f.id=v.family_id
            JOIN brands b ON b.id=f.brand_id
            WHERE v.published=1 AND (? IS NULL OR lower(b.name)=lower(?))
            ORDER BY b.name,v.model_name
            LIMIT ? OFFSET ?
            """,
            (brand, brand, limit, offset),
        ).fetchall()
        total = conn.execute(
            """
            SELECT COUNT(*) FROM model_variants v
            JOIN laptop_families f ON f.id=v.family_id
            JOIN brands b ON b.id=f.brand_id
            WHERE v.published=1 AND (? IS NULL OR lower(b.name)=lower(?))
            """,
            (brand, brand),
        ).fetchone()[0]
    return {"items": [dict(row) for row in rows], "total": total}


@app.get("/api/laptops/search")
def search_laptops(
    q: str = Query(default="", min_length=0, max_length=200),
    brand: Optional[str] = Query(default=None, max_length=100),
):
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            items, _ = supabase_search_laptops(q, brand, 20, 0)
            return items
        except Exception as exc:
            logger.exception("Supabase laptop search failed")
            raise HTTPException(status_code=503, detail="Database is temporarily unavailable") from exc
    term = f"%{q.strip()}%"
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT v.id,v.model_id,v.model_name,v.machine_type,v.product_number,v.region,v.release_year,
                   v.configuration_label,v.configuration_notes,b.name AS brand,f.family_name
            FROM model_variants v
            JOIN laptop_families f ON f.id=v.family_id
            JOIN brands b ON b.id=f.brand_id
            WHERE v.published=1 AND (
                b.name LIKE ? OR f.family_name LIKE ? OR v.model_name LIKE ?
                OR v.machine_type LIKE ? OR v.product_number LIKE ?
            ) AND (? IS NULL OR lower(b.name)=lower(?))
            ORDER BY b.name,v.model_name LIMIT 20
            """,
            (term, term, term, term, term, brand, brand),
        ).fetchall()
    return [dict(row) for row in rows]


@app.get("/api/laptops/{laptop_id}")
def laptop_detail(laptop_id: int):
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            detail = supabase_laptop_detail(laptop_id)
        except Exception as exc:
            logger.exception("Supabase laptop detail query failed")
            raise HTTPException(status_code=503, detail="Database is temporarily unavailable") from exc
        if detail is None:
            raise HTTPException(status_code=404, detail="Laptop not found")
        try:
            detail["repair_evidence"] = _public_repair_report_evidence(detail["laptop"])
        except Exception as exc:
            logger.exception("Supabase repair evidence query failed")
            raise HTTPException(status_code=503, detail="Repair evidence is temporarily unavailable") from exc
        return detail
    with get_connection() as conn:
        laptop = conn.execute(
            """
            SELECT v.*,b.name AS brand,b.website,f.family_name,f.description AS family_description
            FROM model_variants v
            JOIN laptop_families f ON f.id=v.family_id
            JOIN brands b ON b.id=f.brand_id
            WHERE v.id=? AND v.published=1
            """,
            (laptop_id,),
        ).fetchone()
        if laptop is None:
            raise HTTPException(status_code=404, detail="Laptop not found")

        slots = conn.execute(
            """
            SELECT h.*,s.title AS source_title,s.source_url
            FROM hardware_slots h JOIN sources s ON s.id=h.source_id
            WHERE h.model_variant_id=? AND h.published=1
              AND h.verification_status='REVIEWED' AND s.published=1
            """,
            (laptop_id,),
        ).fetchall()
        specs = conn.execute(
            """
            SELECT h.*,s.title AS source_title,s.source_url
            FROM hardware_specs h JOIN sources s ON s.id=h.source_id
            WHERE h.model_variant_id=? AND h.published=1
              AND h.verification_status='REVIEWED' AND s.published=1
            ORDER BY h.component_category
            """,
            (laptop_id,),
        ).fetchall()
        rules = conn.execute(
            """
            SELECT r.*,s.publisher,s.title AS source_title,s.source_url,s.document_type
            FROM compatibility_rules r JOIN sources s ON s.id=r.source_id
            WHERE r.model_variant_id=? AND r.published=1
              AND r.verification_status='REVIEWED' AND s.published=1
            """,
            (laptop_id,),
        ).fetchall()
        sources = conn.execute(
            """
            SELECT s.* FROM sources s
            JOIN model_variant_sources mvs ON mvs.source_id=s.id
            WHERE mvs.model_variant_id=? AND s.published=1 ORDER BY s.id
            """,
            (laptop_id,),
        ).fetchall()
    laptop_data = dict(laptop)
    return {
        "laptop": laptop_data,
        "hardware_slots": [dict(row) for row in slots],
        "hardware_specs": [dict(row) for row in specs],
        "compatibility": [dict(row) for row in rules],
        "sources": [dict(row) for row in sources],
        "repair_evidence": _public_repair_report_evidence(laptop_data),
    }


@app.get("/api/laptops/{laptop_id}/components")
def laptop_components(laptop_id: int):
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            detail = supabase_laptop_detail(laptop_id)
        except Exception as exc:
            logger.exception("Supabase laptop component query failed")
            raise HTTPException(status_code=503, detail="Database is temporarily unavailable") from exc
        if detail is None:
            raise HTTPException(status_code=404, detail="Laptop not found")
        return {"hardware_slots": detail["hardware_slots"], "hardware_specs": detail["hardware_specs"]}
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT * FROM hardware_slots
            WHERE model_variant_id=? AND published=1 AND verification_status='REVIEWED'
              AND source_id IN (SELECT id FROM sources WHERE published=1)
            ORDER BY component_category
            """,
            (laptop_id,),
        ).fetchall()
    return [dict(row) for row in rows]


@app.get("/api/laptops/{laptop_id}/compatibility")
def laptop_compatibility(laptop_id: int):
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            detail = supabase_laptop_detail(laptop_id)
        except Exception as exc:
            logger.exception("Supabase laptop compatibility query failed")
            raise HTTPException(status_code=503, detail="Database is temporarily unavailable") from exc
        if detail is None:
            raise HTTPException(status_code=404, detail="Laptop not found")
        return detail["compatibility"]
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT r.*,s.publisher,s.title AS source_title,s.source_url,s.document_type
            FROM compatibility_rules r JOIN sources s ON s.id=r.source_id
            WHERE r.model_variant_id=? AND r.published=1
              AND r.verification_status='REVIEWED' AND s.published=1
            """,
            (laptop_id,),
        ).fetchall()
    return [dict(row) for row in rows]


def _aggregate_repair_reports(rows) -> list[dict]:
    grouped: dict[tuple[str, str, str, str], dict] = {}
    for row in rows:
        report = dict(row)
        key = (
            report["component_category"],
            report["original_part_number"],
            report["replacement_part_number"],
            report["installation_outcome"],
        )
        item = grouped.setdefault(
            key,
            {
                "component_category": report["component_category"],
                "original_part_number": report["original_part_number"],
                "replacement_part_number": report["replacement_part_number"],
                "outcomes": {},
                "latest_report_at": None,
            },
        )
        item["outcomes"][report["installation_outcome"]] = (
            item["outcomes"].get(report["installation_outcome"], 0)
            + int(report.get("report_count", 1))
        )
        latest = report.get("latest_report_at") or report.get("submitted_at")
        if latest and (item["latest_report_at"] is None or latest > item["latest_report_at"]):
            item["latest_report_at"] = latest

    merged: dict[tuple[str, str, str], dict] = {}
    for (category, original, replacement, _outcome), item in grouped.items():
        key = (category, original, replacement)
        record = merged.setdefault(
            key,
            {
                "component_category": category,
                "original_part_number": original,
                "replacement_part_number": replacement,
                "outcomes": {},
                "latest_report_at": None,
            },
        )
        for outcome, count in item["outcomes"].items():
            record["outcomes"][outcome] = record["outcomes"].get(outcome, 0) + count
        latest = item["latest_report_at"]
        if latest and (record["latest_report_at"] is None or latest > record["latest_report_at"]):
            record["latest_report_at"] = latest
    result = []
    for item in merged.values():
        item["report_count"] = sum(item["outcomes"].values())
        item["successful_reports"] = item["outcomes"].get("SUCCESSFUL_INSTALLATION", 0)
        item["evidence_limitations"] = (
            "These counts summarize reviewed reports for the listed exact model and part numbers. "
            "They are not proof of universal compatibility."
        )
        result.append(item)
    return sorted(
        result,
        key=lambda item: (
            item["component_category"].casefold(),
            item["replacement_part_number"].casefold(),
        ),
    )


def _public_repair_report_evidence(laptop: dict) -> list[dict]:
    if supabase_requested():
        query = get_supabase_client().table("public_repair_report_evidence").select(
            "component_category,original_part_number,replacement_part_number,"
            "installation_outcome,report_count,latest_report_at"
        )
        for field, value in (
            ("brand", laptop["brand"]),
            ("family", laptop["family_name"]),
            ("exact_model", laptop["model_name"]),
        ):
            escaped = str(value).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            query = query.ilike(field, escaped)
        for field in ("machine_type", "product_number"):
            value = laptop.get(field)
            if value is None:
                query = query.is_(field, "null")
            else:
                escaped = str(value).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
                query = query.ilike(field, escaped)
        rows = query.execute().data or []
        return _aggregate_repair_reports(rows)

    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT component_category,original_part_number,replacement_part_number,
                   installation_outcome,COUNT(*) AS report_count,
                   MAX(submitted_at) AS latest_report_at
            FROM repair_outcome_reports
            WHERE review_status='APPROVED'
              AND lower(trim(brand))=lower(trim(?))
              AND lower(trim(family))=lower(trim(?))
              AND lower(trim(exact_model))=lower(trim(?))
              AND coalesce(lower(trim(machine_type)),'')=coalesce(lower(trim(?)),'')
              AND coalesce(lower(trim(product_number)),'')=coalesce(lower(trim(?)),'')
            GROUP BY component_category,original_part_number,
                     replacement_part_number,installation_outcome
            """,
            (
                laptop["brand"],
                laptop["family_name"],
                laptop["model_name"],
                laptop.get("machine_type"),
                laptop.get("product_number"),
            ),
        ).fetchall()
    return _aggregate_repair_reports(rows)


def _repair_report_values(payload: RepairReportCreate) -> dict:
    return payload.model_dump()


def _local_report_record(row) -> dict:
    report = dict(row)
    for field in ("physically_fitted", "functioned_correctly"):
        if report.get(field) is not None:
            report[field] = bool(report[field])
    return report


def _private_report_storage_root() -> Path:
    configured = os.getenv("REPAIR_REPORT_STORAGE_PATH")
    if configured:
        return Path(configured).resolve()
    return (Path(__file__).resolve().parents[1] / "private_uploads" / "repair_reports").resolve()


async def _read_limited_upload(file: UploadFile, maximum_bytes: int, detail: str) -> bytes:
    content = await file.read(maximum_bytes + 1)
    if len(content) > maximum_bytes:
        raise HTTPException(status_code=413, detail=detail)
    return content


def _validate_repair_photo(filename: Optional[str], content: bytes) -> tuple[str, str]:
    if not filename:
        raise HTTPException(status_code=400, detail="Each installation photo needs a filename")
    suffix = Path(filename).suffix.casefold()
    image_types = {
        ".jpg": (".jpg", "image/jpeg"),
        ".jpeg": (".jpg", "image/jpeg"),
        ".png": (".png", "image/png"),
        ".webp": (".webp", "image/webp"),
    }
    image_type = image_types.get(suffix)
    if image_type is None:
        raise HTTPException(
            status_code=400,
            detail="Installation photos must be valid JPG, PNG, or WEBP images with a matching extension",
        )
    try:
        image = decode_identification_image(filename, None, content)
        image.close()
    except InvalidIdentificationImage as exc:
        raise HTTPException(
            status_code=400,
            detail="Installation photos must be valid JPG, PNG, or WEBP images with a matching extension",
        ) from exc
    return image_type


def _remove_report_photo(storage_path: str) -> None:
    if supabase_requested():
        get_supabase_client().storage.from_(
            os.getenv("REPAIR_REPORT_STORAGE_BUCKET", "fitspecs-private-repair-reports")
        ).remove([storage_path])
        return
    root = _private_report_storage_root()
    target = (root / storage_path).resolve()
    if root not in target.parents:
        raise ValueError("Photo path is outside private storage")
    target.unlink(missing_ok=True)


def _store_report_photo(
    report_id: int,
    extension: str,
    content_type: str,
    content: bytes,
) -> tuple[int, str]:
    storage_path = f"{report_id}/{uuid4().hex}{extension}"
    if supabase_requested():
        client = get_supabase_client()
        bucket = os.getenv("REPAIR_REPORT_STORAGE_BUCKET", "fitspecs-private-repair-reports")
        client.storage.from_(bucket).upload(
            storage_path,
            content,
            {"content-type": content_type, "upsert": "false"},
        )
    else:
        root = _private_report_storage_root()
        target = (root / storage_path).resolve()
        if root not in target.parents:
            raise ValueError("Photo path is outside private storage")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    try:
        if supabase_requested():
            row = get_supabase_client().table("repair_report_photos").insert(
                {
                    "report_id": report_id,
                    "storage_path": storage_path,
                    "content_type": content_type,
                    "byte_size": len(content),
                }
            ).select("id").execute().data[0]
            photo_id = row["id"]
        else:
            with get_connection() as conn:
                cursor = conn.execute(
                    """
                    INSERT INTO repair_report_photos
                    (report_id,storage_path,content_type,byte_size)
                    VALUES (?,?,?,?)
                    """,
                    (report_id, storage_path, content_type, len(content)),
                )
                photo_id = cursor.lastrowid
    except Exception:
        try:
            _remove_report_photo(storage_path)
        except Exception:
            logger.exception("Could not remove an unregistered repair-report photo")
        raise
    return photo_id, storage_path


def _read_report_photo(storage_path: str) -> bytes:
    if supabase_requested():
        return get_supabase_client().storage.from_(
            os.getenv("REPAIR_REPORT_STORAGE_BUCKET", "fitspecs-private-repair-reports")
        ).download(storage_path)
    root = _private_report_storage_root()
    target = (root / storage_path).resolve()
    if root not in target.parents or not target.is_file():
        raise FileNotFoundError("Private repair photo is not available")
    return target.read_bytes()


def _insert_report_audit(
    report_id: int,
    admin: dict,
    action: str,
    note: Optional[str],
    before: Optional[dict],
    after: Optional[dict],
    conn=None,
) -> None:
    if supabase_requested():
        get_supabase_client().table("repair_report_audit_logs").insert(
            {
                "report_id": report_id,
                "actor_id": admin.get("id"),
                "action": action,
                "note": note,
                "before_record": before,
                "after_record": after,
            }
        ).execute()
    else:
        def insert_audit(connection):
            connection.execute(
                """
                INSERT INTO repair_report_audit_logs
                (report_id,actor,action,note,before_json,after_json)
                VALUES (?,?,?,?,?,?)
                """,
                (
                    report_id,
                    admin["username"],
                    action,
                    note,
                    json.dumps(before) if before is not None else None,
                    json.dumps(after) if after is not None else None,
                ),
            )
        if conn is not None:
            insert_audit(conn)
        else:
            with get_connection() as connection:
                insert_audit(connection)


def _enforce_report_submission_limit(request: Request) -> None:
    key = request.client.host if request.client else "unknown"
    now = time.monotonic()
    window = _report_submission_windows[key]
    while window and now - window[0] > 3600:
        window.popleft()
    if len(window) >= 5:
        raise HTTPException(status_code=429, detail="Repair report submission limit reached")
    window.append(now)


@app.post("/api/repair-reports")
async def submit_repair_report(
    request: Request,
    report: str = Form(...),
    photos: Optional[list[UploadFile]] = File(default=None),
    member: Optional[dict] = Depends(optional_workspace_member),
):
    _enforce_report_submission_limit(request)
    try:
        payload = RepairReportCreate.model_validate_json(report)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Repair report fields are invalid") from exc

    uploads = photos or []
    if len(uploads) > 3:
        raise HTTPException(status_code=413, detail="Upload no more than three installation photos")
    validated_photos: list[tuple[str, str, bytes]] = []
    for photo in uploads:
        content = await _read_limited_upload(
            photo, 5 * 1024 * 1024, "Each installation photo is limited to 5 MB"
        )
        if not content:
            raise HTTPException(status_code=400, detail="Installation photos cannot be empty")
        extension, content_type = _validate_repair_photo(photo.filename, content)
        validated_photos.append((extension, content_type, content))

    values = _repair_report_values(payload)
    if member:
        values["workspace_shop_id"] = member["shop_id"]
        values["workspace_user_id"] = member["user_id"]
    try:
        if supabase_requested():
            row = get_supabase_client().table("repair_outcome_reports").insert(
                values
            ).select("id,review_status,submitted_at").execute().data[0]
            report_id = row["id"]
        else:
            with get_connection() as conn:
                cursor = conn.execute(
                    """
                    INSERT INTO repair_outcome_reports
                    (brand,family,exact_model,machine_type,product_number,
                     original_part_number,replacement_part_number,component_category,
                     installation_outcome,physically_fitted,functioned_correctly,
                     modifications_required,notes,workspace_shop_id,workspace_user_id)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                    """,
                    (
                        values["brand"],
                        values["family"],
                        values["exact_model"],
                        values["machine_type"],
                        values["product_number"],
                        values["original_part_number"],
                        values["replacement_part_number"],
                        values["component_category"],
                        values["installation_outcome"],
                        values["physically_fitted"],
                        values["functioned_correctly"],
                        values["modifications_required"],
                        values["notes"],
                        values.get("workspace_shop_id"),
                        values.get("workspace_user_id"),
                    ),
                )
                report_id = cursor.lastrowid
    except Exception as exc:
        logger.exception("Repair report submission failed")
        raise HTTPException(status_code=503, detail="Could not submit repair report") from exc

    stored_paths: list[str] = []
    try:
        for extension, content_type, content in validated_photos:
            _photo_id, storage_path = _store_report_photo(
                report_id, extension, content_type, content
            )
            stored_paths.append(storage_path)
    except Exception as exc:
        logger.exception("Repair report photo storage failed; rolling back submission")
        for storage_path in stored_paths:
            try:
                _remove_report_photo(storage_path)
            except Exception:
                logger.exception("Could not remove a repair photo during rollback")
        try:
            if supabase_requested():
                get_supabase_client().table("repair_outcome_reports").delete().eq(
                    "id", report_id
                ).execute()
            else:
                with get_connection() as conn:
                    conn.execute(
                        "DELETE FROM repair_outcome_reports WHERE id=?", (report_id,)
                    )
        except Exception:
            logger.exception("Could not remove repair report after photo storage failure")
        raise HTTPException(
            status_code=503,
            detail="Could not securely store installation photos; the report was not submitted",
        ) from exc
    return {
        "id": report_id,
        "review_status": "PENDING_REVIEW",
        "photos_received": len(stored_paths),
    }


def _local_component_detail(conn, component_id: int, include_unpublished: bool = False) -> dict | None:
    component_query = "SELECT * FROM components WHERE id=?"
    parameters: tuple = (component_id,)
    if not include_unpublished:
        component_query += " AND published=1"
    row = conn.execute(component_query, parameters).fetchone()
    if row is None:
        return None
    component = dict(row)
    component["physical_specifications"] = json.loads(
        component.get("physical_specifications_json") or "{}"
    )
    component["part_numbers"] = [
        dict(part)
        for part in conn.execute(
            """
            SELECT id,part_number,identifier_type
            FROM component_part_numbers WHERE component_id=?
            ORDER BY id
            """,
            (component_id,),
        ).fetchall()
    ]
    evidence_rows = conn.execute(
        """
        SELECT e.id,e.source_id,e.field_name,e.extracted_value,e.page_number,
               e.quoted_excerpt,e.evidence_type,e.review_status,s.publisher,s.title AS source_title,
               s.source_url,s.retrieval_date,
               (SELECT MAX(vr.reviewed_at) FROM verification_reviews vr
                WHERE vr.evidence_claim_id=e.id AND vr.decision IN ('APPROVED','CONFLICT')) AS verification_date
        FROM evidence_claims e
        JOIN sources s ON s.id=e.source_id
        WHERE e.component_id=? AND e.review_status IN ('APPROVED','CONFLICT') AND s.published=1
        ORDER BY e.id
        """,
        (component_id,),
    ).fetchall()
    component["evidence"] = [
        {
            "id": evidence["id"],
            "source_id": evidence["source_id"],
            "field_name": evidence["field_name"],
            "extracted_value": evidence["extracted_value"],
            "page_number": evidence["page_number"],
            "quoted_excerpt": evidence["quoted_excerpt"],
            "evidence_type": evidence["evidence_type"],
            "review_status": evidence["review_status"],
            "source": {
                "publisher": evidence["publisher"],
                "title": evidence["source_title"],
                "source_url": evidence["source_url"],
                "retrieval_date": evidence["retrieval_date"],
            },
            "verification_date": evidence["verification_date"],
        }
        for evidence in evidence_rows
    ]
    rules = conn.execute(
        """
        SELECT r.id,r.status,r.conditions,r.explanation,r.evidence_type,
               r.document_name,r.page_number,r.supporting_excerpt,
               r.reviewed_at AS verification_date,
               s.publisher,s.title AS source_title,s.source_url,s.retrieval_date,
               b.name AS brand,f.family_name,m.model_name,v.machine_type,
               v.product_number,v.region,v.configuration_label
        FROM compatibility_rules r
        JOIN sources s ON s.id=r.source_id
        JOIN model_variants v ON v.id=r.model_variant_id
        JOIN laptop_models m ON m.id=v.model_id
        JOIN laptop_families f ON f.id=m.family_id
        JOIN brands b ON b.id=f.brand_id
        WHERE r.component_id=? AND r.published=1
          AND r.verification_status='REVIEWED' AND s.published=1
        ORDER BY r.id
        """,
        (component_id,),
    ).fetchall()
    component["compatibility"] = [
        {
            "id": rule["id"],
            "status": rule["status"],
            "conditions": rule["conditions"],
            "explanation": rule["explanation"],
            "evidence_type": rule["evidence_type"],
            "verification_date": rule["verification_date"],
            "document_name": rule["document_name"],
            "page_number": rule["page_number"],
            "supporting_excerpt": rule["supporting_excerpt"],
            "source": {
                "publisher": rule["publisher"],
                "title": rule["source_title"],
                "source_url": rule["source_url"],
                "retrieval_date": rule["retrieval_date"],
            },
            "laptop": {
                "brand": rule["brand"],
                "family_name": rule["family_name"],
                "model_name": rule["model_name"],
                "machine_type": rule["machine_type"],
                "product_number": rule["product_number"],
                "region": rule["region"],
                "configuration_label": rule["configuration_label"],
            },
        }
        for rule in rules
    ]
    return component


def _comparison_value(component: dict, field_name: str) -> dict:
    claims = [
        claim for claim in component["evidence"]
        if claim["field_name"] == field_name and claim["extracted_value"] is not None
    ]
    values = {str(claim["extracted_value"]).strip() for claim in claims}
    has_flagged_conflict = any(claim.get("review_status") == "CONFLICT" for claim in claims)
    if len(values) > 1 or has_flagged_conflict:
        state = "conflict"
        value = sorted(values)
    elif not values:
        state = "missing"
        value = None
    else:
        value = next(iter(values))
        stored = (
            component.get("physical_specifications", {}).get(field_name.split(".", 1)[1])
            if field_name.startswith("physical_specifications.")
            else component.get(field_name)
        )
        if stored is not None and str(stored).strip().casefold() != value.casefold():
            state = "conflict"
            value = [str(stored), value]
        else:
            state = "supported"
    return {
        "component_id": component["id"],
        "value": value,
        "state": state,
        "evidence": claims,
    }


def _build_component_comparison(components: list[dict]) -> dict:
    specifications = [
        ("manufacturer", "Manufacturer"),
        ("part_number", "Part number"),
        ("interface", "Interface"),
        ("dimensions", "Dimensions"),
        ("connector_type", "Connector type"),
        ("connector_pin_count", "Connector pin count"),
        ("voltage", "Voltage"),
        ("capacity", "Capacity"),
        ("revision", "Revision"),
    ]
    physical_keys = {
        claim["field_name"]
        for component in components
        for claim in component["evidence"]
        if claim["field_name"].startswith("physical_specifications.")
    }
    for physical_key in sorted(physical_keys):
        label = physical_key.removeprefix("physical_specifications.").replace("_", " ").title()
        specifications.append((physical_key, f"Physical: {label}"))

    fields = []
    for key, label in specifications:
        values = [
            _comparison_value(
                {
                    **component,
                    key: component.get("physical_specifications", {}).get(
                        key.split(".", 1)[1]
                    )
                    if key.startswith("physical_specifications.")
                    else component.get(key),
                },
                key,
            )
            for component in components
        ]
        supported = [item["value"] for item in values if item["state"] == "supported"]
        normalized = {str(value).strip().casefold() for value in supported}
        if any(item["state"] == "conflict" for item in values):
            state = "conflict"
        elif len(normalized) > 1:
            state = "different"
        elif any(item["state"] == "missing" for item in values):
            state = "incomplete"
        else:
            state = "match"
        fields.append({"key": key, "label": label, "state": state, "values": values})

    return {
        "components": [
            {
                "id": component["id"],
                "name": component["name"],
                "category": component["category"],
                "part_numbers": component["part_numbers"],
                "compatibility": component["compatibility"],
            }
            for component in components
        ],
        "fields": fields,
    }


@app.get("/api/components/search")
def search_components(
    q: str = Query(default="", max_length=200),
    category: Optional[str] = Query(default=None, max_length=100),
):
    if not q.strip():
        return []
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            return supabase_search_components(q, category)
        except Exception as exc:
            logger.exception("Supabase component search failed")
            raise HTTPException(status_code=503, detail="Component search is temporarily unavailable") from exc
    term = f"%{q.strip()}%"
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT DISTINCT c.id,c.name,c.category,c.manufacturer,c.model_number
            FROM components c
            LEFT JOIN component_part_numbers p ON p.component_id=c.id
            WHERE c.published=1 AND (
                c.name LIKE ? OR c.category LIKE ? OR c.manufacturer LIKE ?
                OR c.model_number LIKE ? OR c.revision LIKE ? OR p.part_number LIKE ?
            ) AND (? IS NULL OR lower(c.category)=lower(?))
            ORDER BY c.name LIMIT 30
            """,
            (term, term, term, term, term, term, category, category),
        ).fetchall()
        result = []
        for row in rows:
            component = dict(row)
            component["part_numbers"] = [
                dict(part)
                for part in conn.execute(
                    """
                    SELECT id,part_number,identifier_type FROM component_part_numbers
                    WHERE component_id=? ORDER BY id
                    """,
                    (row["id"],),
                ).fetchall()
            ]
            result.append(component)
    return result


def _component_identification_matches(payload: ComponentIdentificationSearch) -> list[dict]:
    exact_component_ids: list[int] = []
    try:
        for part_number in payload.part_numbers:
            if supabase_requested():
                escaped = part_number.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
                rows = get_supabase_client().table("component_part_numbers").select(
                    "part_number,component_id,components!inner(id,published,category)"
                ).ilike("part_number", escaped).eq("components.published", True).execute().data or []
                exact_component_ids.extend(
                    row["component_id"]
                    for row in rows
                    if row["part_number"].strip().casefold() == part_number.casefold()
                    and (
                        payload.component_category is None
                        or row["components"]["category"].casefold()
                        == payload.component_category.casefold()
                    )
                )
            else:
                with get_connection() as conn:
                    rows = conn.execute(
                        """
                        SELECT DISTINCT c.id
                        FROM components c
                        JOIN component_part_numbers p ON p.component_id=c.id
                        WHERE c.published=1 AND lower(trim(p.part_number))=lower(trim(?))
                          AND (? IS NULL OR lower(c.category)=lower(?))
                        """,
                        (
                            part_number,
                            payload.component_category,
                            payload.component_category,
                        ),
                    ).fetchall()
                exact_component_ids.extend(row["id"] for row in rows)
    except Exception as exc:
        logger.exception("Exact component part-number lookup failed")
        raise HTTPException(
            status_code=503,
            detail="Component identification search is temporarily unavailable",
        ) from exc

    terms = [
        *payload.part_numbers,
        payload.revision,
        payload.manufacturer,
        payload.additional_info,
    ]
    component_ids = list(dict.fromkeys(exact_component_ids))
    for term in terms:
        if not term or len(component_ids) >= 30:
            continue
        try:
            rows = search_components(q=term, category=payload.component_category)
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Component identification text search failed")
            raise HTTPException(
                status_code=503,
                detail="Component identification search is temporarily unavailable",
            ) from exc
        for row in rows:
            if row["id"] not in component_ids:
                component_ids.append(row["id"])
            if len(component_ids) >= 30:
                break

    matches = []
    for component_id in component_ids[:12]:
        try:
            if supabase_requested():
                component = supabase_get_component(component_id)
            else:
                with get_connection() as conn:
                    component = _local_component_detail(conn, component_id)
        except Exception as exc:
            logger.exception("Component identification evidence lookup failed")
            raise HTTPException(
                status_code=503,
                detail="Could not load evidence for a possible component match",
            ) from exc
        if component is None:
            continue
        part_numbers = component.get("part_numbers", [])
        exact_parts = [
            part for part in part_numbers
            if any(
                part.get("part_number", "").strip().casefold() == query.casefold()
                for query in payload.part_numbers
            )
        ]
        approved_part_evidence = [
            claim for claim in component.get("evidence", [])
            if claim.get("field_name") == "part_number"
            and claim.get("review_status") == "APPROVED"
            and claim.get("source")
            and claim.get("extracted_value") is not None
        ]
        evidenced_exact_parts = [
            part for part in exact_parts
            if any(
                claim["extracted_value"].strip().casefold()
                == part["part_number"].strip().casefold()
                for claim in approved_part_evidence
            )
        ]
        match_basis = []
        if exact_parts:
            match_basis.append("Part-number text matches a published catalog identifier")
        elif payload.part_numbers:
            match_basis.append("Possible part-number text match")
        if payload.manufacturer and component.get("manufacturer"):
            if payload.manufacturer.casefold() in component["manufacturer"].casefold():
                match_basis.append("Manufacturer text match")
        if payload.revision and component.get("revision"):
            if payload.revision.casefold() in component["revision"].casefold():
                match_basis.append("Revision text match")

        confirmed_catalog_match = bool(payload.visually_confirmed and evidenced_exact_parts)
        matches.append(
            {
                "identification_status": (
                    "CONFIRMED_CATALOG_PART_NUMBER"
                    if confirmed_catalog_match
                    else "POSSIBLE_MATCH"
                ),
                "match_basis": match_basis or ["Text search match; verify manually"],
                "component": {
                    "id": component["id"],
                    "name": component["name"],
                    "category": component["category"],
                    "manufacturer": component.get("manufacturer"),
                    "revision": component.get("revision"),
                    "part_numbers": part_numbers,
                },
                "evidence": approved_part_evidence,
            }
        )
    matches.sort(
        key=lambda item: (
            item["identification_status"] != "CONFIRMED_CATALOG_PART_NUMBER",
            not any("Part-number text matches" in basis for basis in item["match_basis"]),
            item["component"]["name"].casefold(),
        )
    )
    return matches


@app.post("/api/components/identify")
async def identify_component_from_photo(
    file: UploadFile = File(...),
    additional_info: str = Form(default="", max_length=200),
    component_category: Optional[str] = Form(default=None, max_length=100),
):
    content = await _read_limited_upload(
        file, 5 * 1024 * 1024, "Component photos are limited to 5 MB"
    )
    try:
        image = decode_identification_image(file.filename, file.content_type, content)
    except InvalidIdentificationImage as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    ocr_status = "available"
    ocr_message = None
    try:
        text = run_photo_ocr(image)
        extracted = extract_visible_candidates(text)
        if not extracted["text"]:
            ocr_status = "no_text"
            ocr_message = "No readable text was detected. Enter visible details manually."
    except OCRUnavailableError:
        ocr_status = "unavailable"
        ocr_message = "Local OCR is unavailable. You can still enter visible details and search the catalog."
        extracted = {
            "text": "",
            "part_numbers": [],
            "manufacturer": None,
            "revision_candidates": [],
        }
    except OCRProcessingError:
        logger.exception("Local OCR failed for a component photo")
        ocr_status = "failed"
        ocr_message = "OCR could not read this photo. Enter visible details manually and search the catalog."
        extracted = {
            "text": "",
            "part_numbers": [],
            "manufacturer": None,
            "revision_candidates": [],
        }
    finally:
        image.close()

    search_payload = None
    if extracted["part_numbers"] or extracted["manufacturer"] or additional_info.strip():
        search_payload = ComponentIdentificationSearch(
            part_numbers=extracted["part_numbers"],
            manufacturer=extracted["manufacturer"],
            component_category=component_category or None,
            additional_info=additional_info.strip() or None,
        )
    matches = _component_identification_matches(search_payload) if search_payload else []
    return {
        "ocr_status": ocr_status,
        "ocr_message": ocr_message,
        "extracted": extracted,
        "matches": matches,
        "confirmation_required": True,
        "notice": (
            "OCR and image appearance are not proof of identity or compatibility. "
            "Possible matches require manual checking; only a visually confirmed, "
            "source-backed catalog part number is labeled as a confirmed catalog match."
        ),
        "image_stored": False,
    }


@app.post("/api/components/identify/search")
def search_identified_component(payload: ComponentIdentificationSearch):
    return {
        "matches": _component_identification_matches(payload),
        "confirmation_required": True,
        "notice": (
            "A catalog part-number match does not establish that a component is compatible "
            "or interchangeable with a particular laptop."
        ),
    }


@app.post("/api/components/compare")
def compare_components(payload: ComponentComparisonRequest):
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            components = [
                supabase_get_component(component_id)
                for component_id in payload.component_ids
            ]
        except Exception as exc:
            logger.exception("Supabase component comparison failed")
            raise HTTPException(status_code=503, detail="Component comparison is temporarily unavailable") from exc
    else:
        with get_connection() as conn:
            components = [
                _local_component_detail(conn, component_id)
                for component_id in payload.component_ids
            ]
    if any(component is None for component in components):
        raise HTTPException(status_code=404, detail="One or more published components were not found")
    return _build_component_comparison(components)


@app.post("/api/admin/laptops")
def create_laptop(payload: LaptopCreate, admin: dict = Depends(require_admin)):
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            row = supabase_create_variant(payload.model_dump())
            return {"id": row["id"], "published": False}
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            logger.exception("Supabase laptop create failed")
            raise HTTPException(status_code=503, detail="Could not save laptop record") from exc

    with get_connection() as conn:
        brand = conn.execute("SELECT id FROM brands WHERE lower(name)=lower(?)", (payload.brand.strip(),)).fetchone()
        if brand is None:
            raise HTTPException(status_code=400, detail="Brand must already exist")
        family = conn.execute(
            "SELECT id FROM laptop_families WHERE brand_id=? AND lower(family_name)=lower(?)",
            (brand["id"], payload.family.strip()),
        ).fetchone()
        if family is None:
            cursor = conn.execute(
                "INSERT INTO laptop_families (brand_id,family_name,slug) VALUES (?,?,?)",
                (brand["id"], payload.family.strip(), payload.family.strip().lower().replace(" ", "-")),
            )
            family_id = cursor.lastrowid
        else:
            family_id = family["id"]
        model_slug = payload.model_name.strip().lower().replace(" ", "-")
        model = conn.execute(
            "SELECT id FROM laptop_models WHERE family_id=? AND slug=?",
            (family_id, model_slug),
        ).fetchone()
        if model is None:
            model_cursor = conn.execute(
                "INSERT INTO laptop_models (family_id,model_name,slug) VALUES (?,?,?)",
                (family_id, payload.model_name.strip(), model_slug),
            )
            model_id = model_cursor.lastrowid
        else:
            model_id = model["id"]
        duplicate = conn.execute(
            """
            SELECT id FROM model_variants
            WHERE model_id=? AND coalesce(machine_type,'')=coalesce(?,'')
              AND coalesce(product_number,'')=coalesce(?,'')
              AND coalesce(region,'')=coalesce(?,'')
              AND configuration_label=?
            """,
            (
                model_id,
                payload.machine_type,
                payload.product_number,
                payload.region,
                payload.configuration_label,
            ),
        ).fetchone()
        if duplicate:
            raise HTTPException(status_code=409, detail="This laptop configuration already exists")
        cursor = conn.execute(
            """
            INSERT INTO model_variants
            (family_id,model_id,model_name,machine_type,product_number,region,release_year,
             configuration_label,configuration_notes,published)
            VALUES (?,?,?,?,?,?,?,?,?,0)
            """,
            (
                family_id,
                model_id,
                payload.model_name,
                payload.machine_type,
                payload.product_number,
                payload.region,
                payload.release_year,
                payload.configuration_label,
                payload.configuration_notes,
            ),
        )
        laptop_id = cursor.lastrowid
    return {"id": laptop_id, "published": False}


@app.get("/api/admin/laptops")
def admin_laptops(
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    admin: dict = Depends(require_admin),
):
    if supabase_requested():
        try:
            return supabase_admin_laptops(limit, offset)
        except Exception as exc:
            logger.exception("Supabase admin laptop list failed")
            raise HTTPException(status_code=503, detail="Could not load laptop records") from exc
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT v.*,m.model_name,f.family_name,b.name AS brand
            FROM model_variants v
            JOIN laptop_models m ON m.id=v.model_id
            JOIN laptop_families f ON f.id=m.family_id
            JOIN brands b ON b.id=f.brand_id
            ORDER BY b.name,m.model_name,v.id LIMIT ? OFFSET ?
            """,
            (limit, offset),
        ).fetchall()
    return [dict(row) for row in rows]


@app.put("/api/admin/laptops/{variant_id}")
def update_laptop(
    variant_id: int,
    payload: LaptopUpdate,
    admin: dict = Depends(require_admin),
):
    data = payload.model_dump()
    if supabase_requested():
        try:
            updated = supabase_update_variant(variant_id, data)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            logger.exception("Supabase laptop update failed")
            raise HTTPException(status_code=503, detail="Could not update laptop record") from exc
        if updated is None:
            raise HTTPException(status_code=404, detail="Laptop configuration not found")
        return {"id": variant_id, "published": updated["published"]}

    with get_connection() as conn:
        existing = conn.execute(
            "SELECT id,model_id FROM model_variants WHERE id=?",
            (variant_id,),
        ).fetchone()
        if existing is None:
            raise HTTPException(status_code=404, detail="Laptop configuration not found")
        brand = conn.execute(
            "SELECT id FROM brands WHERE lower(name)=lower(?)",
            (payload.brand.strip(),),
        ).fetchone()
        if brand is None:
            raise HTTPException(status_code=400, detail="Brand must already exist")
        family = conn.execute(
            "SELECT id FROM laptop_families WHERE brand_id=? AND lower(family_name)=lower(?)",
            (brand["id"], payload.family.strip()),
        ).fetchone()
        if family is None:
            raise HTTPException(status_code=400, detail="Family must already exist")
        model_slug = payload.model_name.strip().lower().replace(" ", "-")
        model = conn.execute(
            "SELECT id FROM laptop_models WHERE family_id=? AND slug=?",
            (family["id"], model_slug),
        ).fetchone()
        if model is None:
            cursor = conn.execute(
                "INSERT INTO laptop_models (family_id,model_name,slug) VALUES (?,?,?)",
                (family["id"], payload.model_name.strip(), model_slug),
            )
            model_id = cursor.lastrowid
        else:
            model_id = model["id"]
        conn.execute(
            """
            UPDATE model_variants
            SET family_id=?,model_id=?,model_name=?,machine_type=?,product_number=?,region=?,
                release_year=?,configuration_label=?,configuration_notes=?,published=0
            WHERE id=?
            """,
            (
                family["id"],
                model_id,
                payload.model_name.strip(),
                payload.machine_type,
                payload.product_number,
                payload.region,
                payload.release_year,
                payload.configuration_label,
                payload.configuration_notes,
                variant_id,
            ),
        )
        conn.execute(
            "UPDATE hardware_specs SET published=0,verification_status='UNREVIEWED' WHERE model_variant_id=?",
            (variant_id,),
        )
        conn.execute(
            "UPDATE hardware_slots SET published=0,verification_status='UNREVIEWED' WHERE model_variant_id=?",
            (variant_id,),
        )
        conn.execute(
            "UPDATE compatibility_rules SET published=0,verification_status='UNREVIEWED' WHERE model_variant_id=?",
            (variant_id,),
        )
    return {"id": variant_id, "published": False}


@app.post("/api/admin/laptops/{variant_id}/publish")
def publish_laptop(variant_id: int, admin: dict = Depends(require_admin)):
    if admin["role"] not in {"admin", "reviewer"}:
        raise HTTPException(status_code=403, detail="Reviewer role required")
    if supabase_requested():
        client = get_supabase_client()
        variant = client.table("model_variants").select("id").eq("id", variant_id).limit(1).execute().data or []
        if not variant:
            raise HTTPException(status_code=404, detail="Laptop configuration not found")
        sources = client.table("model_variant_sources").select(
            "sources!inner(id)"
        ).eq("model_variant_id", variant_id).eq("sources.published", True).limit(1).execute().data or []
        if not sources:
            raise HTTPException(status_code=422, detail="Link and publish a source before publishing this configuration")
        client.table("model_variants").update({"published": True}).eq("id", variant_id).execute()
        return {"id": variant_id, "published": True}

    with get_connection() as conn:
        variant = conn.execute("SELECT id FROM model_variants WHERE id=?", (variant_id,)).fetchone()
        if variant is None:
            raise HTTPException(status_code=404, detail="Laptop configuration not found")
        source = conn.execute(
            """
            SELECT 1 FROM model_variant_sources mvs
            JOIN sources s ON s.id=mvs.source_id
            WHERE mvs.model_variant_id=? AND s.published=1 LIMIT 1
            """,
            (variant_id,),
        ).fetchone()
        if source is None:
            raise HTTPException(status_code=422, detail="Link and publish a source before publishing this configuration")
        conn.execute("UPDATE model_variants SET published=1 WHERE id=?", (variant_id,))
    return {"id": variant_id, "published": True}


@app.delete("/api/admin/laptops/{variant_id}")
def delete_laptop(variant_id: int, admin: dict = Depends(require_admin)):
    if supabase_requested():
        try:
            deleted = supabase_delete_variant(variant_id)
        except Exception as exc:
            logger.exception("Supabase laptop delete failed")
            raise HTTPException(status_code=503, detail="Could not delete laptop record") from exc
        if not deleted:
            raise HTTPException(status_code=404, detail="Laptop configuration not found")
        return {"id": variant_id, "deleted": True}

    with get_connection() as conn:
        exists = conn.execute("SELECT id FROM model_variants WHERE id=?", (variant_id,)).fetchone()
        if exists is None:
            raise HTTPException(status_code=404, detail="Laptop configuration not found")
        conn.execute(
            "DELETE FROM compatibility_evidence WHERE compatibility_rule_id IN "
            "(SELECT id FROM compatibility_rules WHERE model_variant_id=?)",
            (variant_id,),
        )
        conn.execute(
            "DELETE FROM compatibility_evidence WHERE evidence_claim_id IN "
            "(SELECT id FROM evidence_claims WHERE model_variant_id=?)",
            (variant_id,),
        )
        conn.execute(
            "DELETE FROM verification_reviews WHERE evidence_claim_id IN "
            "(SELECT id FROM evidence_claims WHERE model_variant_id=?)",
            (variant_id,),
        )
        conn.execute("DELETE FROM evidence_claims WHERE model_variant_id=?", (variant_id,))
        conn.execute("DELETE FROM compatibility_rules WHERE model_variant_id=?", (variant_id,))
        conn.execute("DELETE FROM hardware_specs WHERE model_variant_id=?", (variant_id,))
        conn.execute("DELETE FROM hardware_slots WHERE model_variant_id=?", (variant_id,))
        conn.execute("DELETE FROM model_variant_sources WHERE model_variant_id=?", (variant_id,))
        conn.execute("DELETE FROM model_variants WHERE id=?", (variant_id,))
    return {"id": variant_id, "deleted": True}


@app.get("/api/admin/laptops/{variant_id}/specifications")
def admin_laptop_specs(variant_id: int, admin: dict = Depends(require_admin)):
    if supabase_requested():
        try:
            return supabase_variant_specs(variant_id)
        except Exception as exc:
            logger.exception("Supabase hardware specs query failed")
            raise HTTPException(status_code=503, detail="Could not load specifications") from exc
    with get_connection() as conn:
        exists = conn.execute("SELECT id FROM model_variants WHERE id=?", (variant_id,)).fetchone()
        if exists is None:
            raise HTTPException(status_code=404, detail="Laptop configuration not found")
        rows = conn.execute(
            "SELECT * FROM hardware_specs WHERE model_variant_id=? ORDER BY component_category,field_name",
            (variant_id,),
        ).fetchall()
    return [dict(row) for row in rows]


@app.post("/api/admin/specifications")
def create_hardware_spec(payload: HardwareSpecCreate, admin: dict = Depends(require_admin)):
    data = payload.model_dump()
    if data["source_id"] is not None and (
        data["page_number"] is None or not data["supporting_excerpt"] or not data["supporting_excerpt"].strip()
    ):
        raise HTTPException(
            status_code=422,
            detail="Cited specifications require a page number and supporting excerpt",
        )
    if supabase_requested():
        try:
            row = supabase_create_spec(data)
            return {"id": row["id"], "verification_status": "UNREVIEWED", "published": False}
        except Exception as exc:
            logger.exception("Supabase hardware spec create failed")
            raise HTTPException(status_code=503, detail="Could not save specification") from exc
    with get_connection() as conn:
        variant = conn.execute(
            "SELECT id FROM model_variants WHERE id=?",
            (payload.model_variant_id,),
        ).fetchone()
        if variant is None:
            raise HTTPException(status_code=404, detail="Laptop configuration not found")
        if payload.source_id is not None:
            source = conn.execute("SELECT id FROM sources WHERE id=?", (payload.source_id,)).fetchone()
            if source is None:
                raise HTTPException(status_code=404, detail="Source not found")
        try:
            cursor = conn.execute(
                """
                INSERT INTO hardware_specs
                (model_variant_id,component_category,field_name,field_value,unit,scope,notes,
                 source_id,page_number,supporting_excerpt,verification_status,published)
                VALUES (?,?,?,?,?,?,?,?,?,?,'UNREVIEWED',0)
                """,
                (
                    payload.model_variant_id,
                    payload.component_category,
                    payload.field_name,
                    payload.field_value,
                    payload.unit,
                    payload.scope,
                    payload.notes,
                    payload.source_id,
                    payload.page_number,
                    payload.supporting_excerpt,
                ),
            )
        except Exception as exc:
            raise HTTPException(status_code=409, detail="This specification already exists") from exc
        if payload.source_id is not None:
            conn.execute(
                "INSERT OR IGNORE INTO model_variant_sources (model_variant_id,source_id) VALUES (?,?)",
                (payload.model_variant_id, payload.source_id),
            )
    return {"id": cursor.lastrowid, "verification_status": "UNREVIEWED", "published": False}


@app.put("/api/admin/specifications/{spec_id}")
def update_hardware_spec(spec_id: int, payload: HardwareSpecCreate, admin: dict = Depends(require_admin)):
    data = payload.model_dump()
    if data["source_id"] is not None and (
        data["page_number"] is None or not data["supporting_excerpt"] or not data["supporting_excerpt"].strip()
    ):
        raise HTTPException(status_code=422, detail="Cited specifications require page and excerpt")
    if supabase_requested():
        try:
            updated = supabase_update_spec(spec_id, data)
        except Exception as exc:
            logger.exception("Supabase hardware spec update failed")
            raise HTTPException(status_code=503, detail="Could not update specification") from exc
        if updated is None:
            raise HTTPException(status_code=404, detail="Specification not found")
        return {"id": spec_id, "updated": True}
    with get_connection() as conn:
        updated = conn.execute(
            """
            UPDATE hardware_specs
            SET model_variant_id=?,component_category=?,field_name=?,field_value=?,unit=?,scope=?,
                notes=?,source_id=?,page_number=?,supporting_excerpt=?,verification_status='UNREVIEWED',
                published=0,updated_at=CURRENT_TIMESTAMP
            WHERE id=?
            """,
            (
                payload.model_variant_id,
                payload.component_category,
                payload.field_name,
                payload.field_value,
                payload.unit,
                payload.scope,
                payload.notes,
                payload.source_id,
                payload.page_number,
                payload.supporting_excerpt,
                spec_id,
            ),
        )
        if updated.rowcount == 0:
            raise HTTPException(status_code=404, detail="Specification not found")
        if payload.source_id is not None:
            conn.execute(
                "INSERT OR IGNORE INTO model_variant_sources (model_variant_id,source_id) VALUES (?,?)",
                (payload.model_variant_id, payload.source_id),
            )
    return {"id": spec_id, "updated": True}


@app.delete("/api/admin/specifications/{spec_id}")
def delete_hardware_spec(spec_id: int, admin: dict = Depends(require_admin)):
    if supabase_requested():
        try:
            deleted = supabase_delete_spec(spec_id)
        except Exception as exc:
            logger.exception("Supabase hardware spec delete failed")
            raise HTTPException(status_code=503, detail="Could not delete specification") from exc
        if not deleted:
            raise HTTPException(status_code=404, detail="Specification not found")
        return {"id": spec_id, "deleted": True}
    with get_connection() as conn:
        result = conn.execute("DELETE FROM hardware_specs WHERE id=?", (spec_id,))
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="Specification not found")
    return {"id": spec_id, "deleted": True}


@app.post("/api/admin/specifications/{spec_id}/publish")
def publish_hardware_spec(spec_id: int, admin: dict = Depends(require_admin)):
    if admin["role"] not in {"admin", "reviewer"}:
        raise HTTPException(status_code=403, detail="Reviewer role required")
    if supabase_requested():
        client = get_supabase_client()
        specs = client.table("hardware_specs").select("*").eq("id", spec_id).limit(1).execute().data or []
        if not specs:
            raise HTTPException(status_code=404, detail="Specification not found")
        spec = specs[0]
        if not spec.get("source_id") or not spec.get("page_number") or not spec.get("supporting_excerpt"):
            raise HTTPException(status_code=422, detail="Published specifications require source, page and excerpt")
        source = client.table("sources").select("id").eq("id", spec["source_id"]).eq(
            "published", True
        ).limit(1).execute().data or []
        if not source:
            raise HTTPException(status_code=422, detail="Publish the cited source before its specification")
        evidence = client.table("evidence_claims").select("id").eq(
            "source_id", spec["source_id"]
        ).eq("model_variant_id", spec["model_variant_id"]).eq(
            "field_name", spec["field_name"]
        ).eq("page_number", spec["page_number"]).eq(
            "quoted_excerpt", spec["supporting_excerpt"]
        ).eq("review_status", "APPROVED").limit(1).execute().data or []
        if not evidence:
            raise HTTPException(status_code=422, detail="Publishing requires matching human-approved evidence")
        client.table("hardware_specs").update(
            {"verification_status": "REVIEWED", "published": True}
        ).eq("id", spec_id).execute()
        return {"id": spec_id, "published": True, "verification_status": "REVIEWED"}
    with get_connection() as conn:
        spec = conn.execute("SELECT * FROM hardware_specs WHERE id=?", (spec_id,)).fetchone()
        if spec is None:
            raise HTTPException(status_code=404, detail="Specification not found")
        if not spec["source_id"] or not spec["page_number"] or not spec["supporting_excerpt"]:
            raise HTTPException(status_code=422, detail="Published specifications require source, page and excerpt")
        source = conn.execute(
            "SELECT id FROM sources WHERE id=? AND published=1",
            (spec["source_id"],),
        ).fetchone()
        if source is None:
            raise HTTPException(status_code=422, detail="Publish the cited source before its specification")
        evidence = conn.execute(
            """
            SELECT 1 FROM evidence_claims
            WHERE source_id=? AND model_variant_id=? AND field_name=? AND page_number=?
              AND quoted_excerpt=? AND review_status='APPROVED'
            LIMIT 1
            """,
            (
                spec["source_id"],
                spec["model_variant_id"],
                spec["field_name"],
                spec["page_number"],
                spec["supporting_excerpt"],
            ),
        ).fetchone()
        if evidence is None:
            raise HTTPException(status_code=422, detail="Publishing requires matching human-approved evidence")
        conn.execute(
            "UPDATE hardware_specs SET verification_status='REVIEWED',published=1,updated_at=CURRENT_TIMESTAMP WHERE id=?",
            (spec_id,),
        )
    return {"id": spec_id, "published": True, "verification_status": "REVIEWED"}


@app.get("/api/admin/stats")
def admin_stats(admin: dict = Depends(require_admin)):
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        client = get_supabase_client()

        def count_rows(table: str, filter_by: tuple[str, str] | None = None) -> int:
            query = client.table(table).select("id", count="exact", head=True)
            if filter_by:
                query = query.eq(filter_by[0], filter_by[1])
            response = query.execute()
            return response.count or 0

        try:
            return {
                "laptop_models": count_rows("laptop_models"),
                "model_variants": count_rows("model_variants"),
                "source_documents": count_rows("sources"),
                "verified_records": count_rows("compatibility_rules", ("status", "VERIFIED")),
                "conditional_records": count_rows("compatibility_rules", ("status", "CONDITIONAL")),
                "unknown_records": count_rows("compatibility_rules", ("status", "UNKNOWN")),
                "pending_reviews": count_rows("evidence_claims", ("review_status", "PENDING")),
                "pending_repair_reports": count_rows(
                    "repair_outcome_reports", ("review_status", "PENDING_REVIEW")
                ),
                "failed_ingestion_jobs": count_rows("ingestion_jobs", ("status", "FAILED")),
                "conflicting_specs": count_rows("evidence_claims", ("review_status", "CONFLICT")),
            }
        except Exception as exc:
            logger.exception("Supabase admin stats query failed")
            raise HTTPException(status_code=503, detail="Could not load dashboard statistics") from exc
    with get_connection() as conn:
        return {
            "laptop_models": conn.execute("SELECT COUNT(*) FROM model_variants").fetchone()[0],
            "model_variants": conn.execute("SELECT COUNT(*) FROM model_variants").fetchone()[0],
            "source_documents": conn.execute("SELECT COUNT(*) FROM sources").fetchone()[0],
            "verified_records": conn.execute(
                "SELECT COUNT(*) FROM compatibility_rules WHERE status='VERIFIED'"
            ).fetchone()[0],
            "conditional_records": conn.execute(
                "SELECT COUNT(*) FROM compatibility_rules WHERE status='CONDITIONAL'"
            ).fetchone()[0],
            "unknown_records": conn.execute(
                "SELECT COUNT(*) FROM compatibility_rules WHERE status='UNKNOWN'"
            ).fetchone()[0],
            "pending_reviews": conn.execute(
                "SELECT COUNT(*) FROM evidence_claims WHERE review_status='PENDING'"
            ).fetchone()[0],
            "pending_repair_reports": conn.execute(
                "SELECT COUNT(*) FROM repair_outcome_reports WHERE review_status='PENDING_REVIEW'"
            ).fetchone()[0],
            "failed_ingestion_jobs": conn.execute(
                "SELECT COUNT(*) FROM ingestion_jobs WHERE status='FAILED'"
            ).fetchone()[0],
            "conflicting_specs": conn.execute(
                "SELECT COUNT(*) FROM evidence_claims WHERE review_status='CONFLICT'"
            ).fetchone()[0],
        }


@app.post("/api/admin/sources")
def create_source(payload: SourceCreate, admin: dict = Depends(require_admin)):
    if supabase_requested():
        try:
            result = get_supabase_client().table("sources").insert(
                {
                    "publisher": payload.publisher.strip(),
                    "title": payload.title.strip(),
                    "source_url": payload.source_url.strip(),
                    "document_type": payload.document_type,
                    "publication_date": payload.publication_date,
                    "reuse_permission_status": "NOT_REVIEWED",
                    "published": False,
                }
            ).execute().data
        except Exception as exc:
            logger.exception("Supabase source create failed")
            raise HTTPException(status_code=409, detail="Could not add source; check URL uniqueness and fields") from exc
        return {"id": result[0]["id"], "published": False}
    with get_connection() as conn:
        try:
            cursor = conn.execute(
                """
                INSERT INTO sources
                (publisher,title,source_url,document_type,publication_date,retrieval_date,reuse_permission_status)
                VALUES (?,?,?,?,?,CURRENT_TIMESTAMP,'NOT_REVIEWED')
                """,
                (
                    payload.publisher,
                    payload.title,
                    payload.source_url,
                    payload.document_type,
                    payload.publication_date,
                ),
            )
            source_id = cursor.lastrowid
        except Exception as exc:
            raise HTTPException(status_code=409, detail="Source URL already exists") from exc
    return {"id": source_id, "published": False}


@app.get("/api/admin/components")
def list_components_admin(admin: dict = Depends(require_admin)):
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            return supabase_admin_components()
        except Exception as exc:
            logger.exception("Supabase component listing failed")
            raise HTTPException(status_code=503, detail="Could not load components") from exc
    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM components ORDER BY id DESC LIMIT 200").fetchall()
        components = []
        for row in rows:
            component = dict(row)
            component["physical_specifications"] = json.loads(
                component.get("physical_specifications_json") or "{}"
            )
            component["part_numbers"] = [
                dict(part)
                for part in conn.execute(
                    """
                    SELECT id,part_number,identifier_type FROM component_part_numbers
                    WHERE component_id=? ORDER BY id
                    """,
                    (row["id"],),
                ).fetchall()
            ]
            components.append(component)
    return components


@app.post("/api/admin/components")
def create_component_admin(
    payload: ComponentPayload,
    admin: dict = Depends(require_admin),
):
    if admin["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin role required")
    values = payload.model_dump()
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            return supabase_create_component(values)
        except Exception as exc:
            logger.exception("Supabase component create failed")
            raise HTTPException(status_code=503, detail="Could not save component") from exc
    specifications_json = json.dumps(values["physical_specifications"])
    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO components
            (category,name,manufacturer,model_number,interface,dimensions,specifications_json,
             connector_type,connector_pin_count,voltage,capacity,revision,
             physical_specifications_json,published)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0)
            """,
            (
                values["category"].strip(),
                values["name"].strip(),
                values["manufacturer"],
                values["part_numbers"][0]["part_number"],
                values["interface"],
                values["dimensions"],
                specifications_json,
                values["connector_type"],
                values["connector_pin_count"],
                values["voltage"],
                values["capacity"],
                values["revision"],
                specifications_json,
            ),
        )
        component_id = cursor.lastrowid
        conn.executemany(
            """
            INSERT INTO component_part_numbers(component_id,part_number,identifier_type)
            VALUES (?,?,?)
            """,
            [
                (component_id, part["part_number"], part["identifier_type"])
                for part in values["part_numbers"]
            ],
        )
    return {"id": component_id, "published": False}


@app.put("/api/admin/components/{component_id}")
def update_component_admin(
    component_id: int,
    payload: ComponentPayload,
    admin: dict = Depends(require_admin),
):
    if admin["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin role required")
    values = payload.model_dump()
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            result = supabase_update_component(component_id, values)
        except Exception as exc:
            logger.exception("Supabase component update failed")
            raise HTTPException(status_code=503, detail="Could not update component") from exc
        if result is None:
            raise HTTPException(status_code=404, detail="Component not found")
        return {"id": component_id, "published": False}
    specifications_json = json.dumps(values["physical_specifications"])
    with get_connection() as conn:
        result = conn.execute(
            """
            UPDATE components
            SET category=?,name=?,manufacturer=?,model_number=?,interface=?,dimensions=?,
                specifications_json=?,connector_type=?,connector_pin_count=?,voltage=?,
                capacity=?,revision=?,physical_specifications_json=?,published=0
            WHERE id=?
            """,
            (
                values["category"].strip(),
                values["name"].strip(),
                values["manufacturer"],
                values["part_numbers"][0]["part_number"],
                values["interface"],
                values["dimensions"],
                specifications_json,
                values["connector_type"],
                values["connector_pin_count"],
                values["voltage"],
                values["capacity"],
                values["revision"],
                specifications_json,
                component_id,
            ),
        )
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="Component not found")
        conn.execute(
            "UPDATE evidence_claims SET review_status='PENDING' "
            "WHERE component_id=? AND review_status='APPROVED'",
            (component_id,),
        )
        conn.execute("DELETE FROM component_part_numbers WHERE component_id=?", (component_id,))
        conn.executemany(
            """
            INSERT INTO component_part_numbers(component_id,part_number,identifier_type)
            VALUES (?,?,?)
            """,
            [
                (component_id, part["part_number"], part["identifier_type"])
                for part in values["part_numbers"]
            ],
        )
    return {"id": component_id, "published": False}


@app.delete("/api/admin/components/{component_id}")
def delete_component_admin(component_id: int, admin: dict = Depends(require_admin)):
    if admin["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin role required")
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            deleted = supabase_delete_component(component_id)
        except Exception as exc:
            logger.exception("Supabase component delete failed")
            if getattr(exc, "code", None) == "23503":
                raise HTTPException(
                    status_code=409,
                    detail="Component is referenced by compatibility or comparison records and cannot be deleted",
                ) from exc
            raise HTTPException(status_code=503, detail="Could not delete component") from exc
    else:
        with get_connection() as conn:
            exists = conn.execute(
                "SELECT id FROM components WHERE id=?", (component_id,)
            ).fetchone()
            if not exists:
                raise HTTPException(status_code=404, detail="Component not found")
            linked = conn.execute(
                """
                SELECT 1 FROM compatibility_rules WHERE component_id=?
                UNION ALL
                SELECT 1 FROM component_comparison_items WHERE component_id=?
                LIMIT 1
                """,
                (component_id, component_id),
            ).fetchone()
            if linked:
                raise HTTPException(
                    status_code=409,
                    detail="Component is referenced by compatibility or comparison records and cannot be deleted",
                )
            conn.execute("DELETE FROM components WHERE id=?", (component_id,))
        deleted = True
    if not deleted:
        raise HTTPException(status_code=404, detail="Component not found")
    return {"id": component_id, "deleted": True}


def _validate_local_component_publication(conn, component_id: int) -> None:
    component = conn.execute(
        "SELECT * FROM components WHERE id=?", (component_id,)
    ).fetchone()
    if component is None:
        raise HTTPException(status_code=404, detail="Component not found")
    part_numbers = conn.execute(
        "SELECT part_number FROM component_part_numbers WHERE component_id=?",
        (component_id,),
    ).fetchall()
    if not part_numbers:
        raise HTTPException(status_code=422, detail="A component needs at least one sourced part number")
    claims = conn.execute(
        """
        SELECT e.field_name,e.extracted_value,e.review_status
        FROM evidence_claims e JOIN sources s ON s.id=e.source_id
        WHERE e.component_id=? AND e.review_status IN ('APPROVED','CONFLICT') AND s.published=1
        """,
        (component_id,),
    ).fetchall()
    by_field: dict[str, set[str]] = {}
    for claim in claims:
        if claim["extracted_value"] is not None:
            by_field.setdefault(claim["field_name"], set()).add(
                str(claim["extracted_value"]).strip()
            )
        if claim["review_status"] == "CONFLICT":
            raise HTTPException(
                status_code=422,
                detail=f"Conflicting evidence for {claim['field_name']} must be resolved before publishing",
            )
    if any(part["part_number"].strip() not in by_field.get("part_number", set()) for part in part_numbers):
        raise HTTPException(
            status_code=422,
            detail="Every part number needs matching human-approved evidence from a published source",
        )
    field_map = {
        "manufacturer": component["manufacturer"],
        "interface": component["interface"],
        "dimensions": component["dimensions"],
        "connector_type": component["connector_type"],
        "connector_pin_count": component["connector_pin_count"],
        "voltage": component["voltage"],
        "capacity": component["capacity"],
        "revision": component["revision"],
    }
    physical_specs = json.loads(component["physical_specifications_json"] or "{}")
    field_map.update(
        {
            f"physical_specifications.{key}": value
            for key, value in physical_specs.items()
        }
    )
    for field, stored_value in field_map.items():
        evidence_values = by_field.get(field, set())
        if stored_value is not None and str(stored_value).strip() not in evidence_values:
            label = field.replace("_", " ").replace(".", " ").capitalize()
            raise HTTPException(
                status_code=422,
                detail=f"{label} needs matching approved evidence",
            )
        if len(evidence_values) > 1:
            raise HTTPException(
                status_code=422,
                detail=f"Conflicting approved evidence exists for {field.replace('_', ' ')}",
            )


@app.post("/api/admin/components/{component_id}/publish")
def publish_component_admin(component_id: int, admin: dict = Depends(require_admin)):
    if admin["role"] not in {"admin", "reviewer"}:
        raise HTTPException(status_code=403, detail="Reviewer role required")
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            published = supabase_publish_component(component_id)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except Exception as exc:
            logger.exception("Supabase component publication failed")
            raise HTTPException(status_code=503, detail="Could not publish component") from exc
        if not published:
            raise HTTPException(status_code=404, detail="Component not found")
    else:
        with get_connection() as conn:
            _validate_local_component_publication(conn, component_id)
            conn.execute("UPDATE components SET published=1 WHERE id=?", (component_id,))
    return {"id": component_id, "published": True}


@app.get("/api/admin/repair-reports")
def list_repair_reports_admin(
    status: Optional[RepairReviewStatus] = Query(default=None),
    admin: dict = Depends(require_admin),
):
    if admin["role"] not in {"admin", "reviewer"}:
        raise HTTPException(status_code=403, detail="Reviewer role required")
    if supabase_requested():
        query = get_supabase_client().table("repair_outcome_reports").select(
            "*,repair_report_photos(id,content_type,byte_size,created_at)"
        ).order("submitted_at", desc=True).limit(200)
        if status:
            query = query.eq("review_status", status)
        try:
            return query.execute().data or []
        except Exception as exc:
            logger.exception("Supabase repair report listing failed")
            raise HTTPException(status_code=503, detail="Could not load repair reports") from exc
    with get_connection() as conn:
        query = "SELECT * FROM repair_outcome_reports"
        parameters: tuple = ()
        if status:
            query += " WHERE review_status=?"
            parameters = (status,)
        rows = conn.execute(
            query + " ORDER BY submitted_at DESC LIMIT 200", parameters
        ).fetchall()
        reports = []
        for row in rows:
            report = _local_report_record(row)
            report["photos"] = [
                dict(photo)
                for photo in conn.execute(
                    """
                    SELECT id,content_type,byte_size,created_at
                    FROM repair_report_photos WHERE report_id=? ORDER BY id
                    """,
                    (row["id"],),
                ).fetchall()
            ]
            reports.append(report)
    return reports


@app.get("/api/admin/repair-reports/{report_id}/audit")
def repair_report_audit_log(report_id: int, admin: dict = Depends(require_admin)):
    if admin["role"] not in {"admin", "reviewer"}:
        raise HTTPException(status_code=403, detail="Reviewer role required")
    if supabase_requested():
        try:
            report = get_supabase_client().table("repair_outcome_reports").select(
                "id"
            ).eq("id", report_id).limit(1).execute().data or []
            if not report:
                raise HTTPException(status_code=404, detail="Repair report not found")
            return get_supabase_client().table("repair_report_audit_logs").select(
                "id,report_id,actor_id,action,note,before_record,after_record,created_at"
            ).eq("report_id", report_id).order("created_at", desc=True).execute().data or []
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Supabase repair report audit query failed")
            raise HTTPException(status_code=503, detail="Could not load report audit history") from exc
    with get_connection() as conn:
        exists = conn.execute(
            "SELECT id FROM repair_outcome_reports WHERE id=?", (report_id,)
        ).fetchone()
        if exists is None:
            raise HTTPException(status_code=404, detail="Repair report not found")
        rows = conn.execute(
            """
            SELECT id,report_id,actor,action,note,before_json,after_json,created_at
            FROM repair_report_audit_logs
            WHERE report_id=? ORDER BY created_at DESC,id DESC
            """,
            (report_id,),
        ).fetchall()
    result = []
    for row in rows:
        audit = dict(row)
        audit["before_record"] = json.loads(audit.pop("before_json")) if audit["before_json"] else None
        audit["after_record"] = json.loads(audit.pop("after_json")) if audit["after_json"] else None
        result.append(audit)
    return result


@app.get("/api/admin/repair-reports/{report_id}/photos/{photo_id}")
def get_repair_report_photo(
    report_id: int,
    photo_id: int,
    admin: dict = Depends(require_admin),
):
    if admin["role"] not in {"admin", "reviewer"}:
        raise HTTPException(status_code=403, detail="Reviewer role required")
    try:
        if supabase_requested():
            rows = get_supabase_client().table("repair_report_photos").select(
                "storage_path,content_type"
            ).eq("id", photo_id).eq("report_id", report_id).limit(1).execute().data or []
            if not rows:
                raise HTTPException(status_code=404, detail="Installation photo not found")
            content_type = rows[0]["content_type"]
            content = _read_report_photo(rows[0]["storage_path"])
        else:
            with get_connection() as conn:
                row = conn.execute(
                    """
                    SELECT storage_path,content_type FROM repair_report_photos
                    WHERE id=? AND report_id=?
                    """,
                    (photo_id, report_id),
                ).fetchone()
            if row is None:
                raise HTTPException(status_code=404, detail="Installation photo not found")
            content_type = row["content_type"]
            content = _read_report_photo(row["storage_path"])
    except HTTPException:
        raise
    except FileNotFoundError as exc:
        logger.exception("Private repair report photo is missing")
        raise HTTPException(status_code=404, detail="Installation photo is not available") from exc
    except Exception as exc:
        logger.exception("Private repair report photo retrieval failed")
        raise HTTPException(status_code=503, detail="Could not retrieve installation photo") from exc
    return Response(
        content=content,
        media_type=content_type,
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": "inline",
        },
    )


@app.put("/api/admin/repair-reports/{report_id}")
def edit_repair_report(
    report_id: int,
    payload: RepairReportCreate,
    admin: dict = Depends(require_admin),
):
    if admin["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin role required")
    values = _repair_report_values(payload)
    if supabase_requested():
        try:
            get_supabase_client().rpc(
                "admin_edit_repair_report",
                {
                    "p_report_id": report_id,
                    "p_actor_id": admin["id"],
                    "p_report_data": values,
                },
            ).execute()
            return {"id": report_id, "review_status": "PENDING_REVIEW"}
        except Exception as exc:
            logger.exception("Supabase repair report edit failed")
            code = getattr(exc, "code", None)
            if code == "P0002":
                raise HTTPException(status_code=404, detail="Repair report not found") from exc
            raise HTTPException(status_code=503, detail="Could not edit repair report") from exc
    with get_connection() as conn:
        before_row = conn.execute(
            "SELECT * FROM repair_outcome_reports WHERE id=?", (report_id,)
        ).fetchone()
        if before_row is None:
            raise HTTPException(status_code=404, detail="Repair report not found")
        before = _local_report_record(before_row)
        conn.execute(
            """
            UPDATE repair_outcome_reports
            SET brand=?,family=?,exact_model=?,machine_type=?,product_number=?,
                original_part_number=?,replacement_part_number=?,component_category=?,
                installation_outcome=?,physically_fitted=?,functioned_correctly=?,
                modifications_required=?,notes=?,review_status='PENDING_REVIEW',
                review_notes=NULL,reviewer=NULL,reviewed_at=NULL
            WHERE id=?
            """,
            (
                values["brand"],
                values["family"],
                values["exact_model"],
                values["machine_type"],
                values["product_number"],
                values["original_part_number"],
                values["replacement_part_number"],
                values["component_category"],
                values["installation_outcome"],
                values["physically_fitted"],
                values["functioned_correctly"],
                values["modifications_required"],
                values["notes"],
                report_id,
            ),
        )
        after = _local_report_record(
            conn.execute(
                "SELECT * FROM repair_outcome_reports WHERE id=?", (report_id,)
            ).fetchone()
        )
        _insert_report_audit(
            report_id,
            admin,
            "EDITED",
            "Edited report; returned it to pending review",
            before,
            after,
            conn,
        )
    return {"id": report_id, "review_status": "PENDING_REVIEW"}


@app.post("/api/admin/repair-reports/{report_id}/review")
def review_repair_report(
    report_id: int,
    payload: RepairReportReview,
    admin: dict = Depends(require_admin),
):
    if admin["role"] not in {"admin", "reviewer"}:
        raise HTTPException(status_code=403, detail="Reviewer role required")
    if supabase_requested():
        try:
            get_supabase_client().rpc(
                "admin_review_repair_report",
                {
                    "p_report_id": report_id,
                    "p_actor_id": admin["id"],
                    "p_decision": payload.decision,
                    "p_note": payload.notes,
                },
            ).execute()
            return {"id": report_id, "review_status": payload.decision}
        except Exception as exc:
            logger.exception("Supabase repair report review failed")
            code = getattr(exc, "code", None)
            if code == "P0002":
                raise HTTPException(status_code=404, detail="Repair report not found") from exc
            if code == "55000":
                raise HTTPException(
                    status_code=409,
                    detail="Only pending reports can be reviewed; edit to reopen this report",
                ) from exc
            raise HTTPException(status_code=503, detail="Could not save report review") from exc
    with get_connection() as conn:
        before_row = conn.execute(
            "SELECT * FROM repair_outcome_reports WHERE id=?", (report_id,)
        ).fetchone()
        if before_row is None:
            raise HTTPException(status_code=404, detail="Repair report not found")
        if before_row["review_status"] not in {"PENDING_REVIEW", "NEEDS_EVIDENCE"}:
            raise HTTPException(
                status_code=409,
                detail="Only pending reports can be reviewed; edit to reopen this report",
            )
        before = _local_report_record(before_row)
        conn.execute(
            """
            UPDATE repair_outcome_reports
            SET review_status=?,review_notes=?,reviewer=?,reviewed_at=CURRENT_TIMESTAMP
            WHERE id=?
            """,
            (
                payload.decision,
                payload.notes,
                admin["username"],
                report_id,
            ),
        )
        after = _local_report_record(
            conn.execute(
                "SELECT * FROM repair_outcome_reports WHERE id=?", (report_id,)
            ).fetchone()
        )
        _insert_report_audit(
            report_id,
            admin,
            payload.decision,
            payload.notes,
            before,
            after,
            conn,
        )
    return {"id": report_id, "review_status": payload.decision}


@app.get("/api/admin/sources")
def list_sources(admin: dict = Depends(require_admin)):
    if supabase_requested():
        try:
            return get_supabase_client().table("sources").select("*").order("id", desc=True).execute().data or []
        except Exception as exc:
            logger.exception("Supabase source listing failed")
            raise HTTPException(status_code=503, detail="Could not load sources") from exc
    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM sources ORDER BY id DESC").fetchall()
    return [dict(row) for row in rows]


@app.post("/api/admin/sources/{source_id}/publish")
def publish_source(source_id: int, admin: dict = Depends(require_admin)):
    if admin["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin role required")
    if supabase_requested():
        result = get_supabase_client().table("sources").update({"published": True}).eq(
            "id", source_id
        ).select("id").execute().data or []
        if not result:
            raise HTTPException(status_code=404, detail="Source not found")
        return {"id": source_id, "published": True}
    with get_connection() as conn:
        result = conn.execute("UPDATE sources SET published=1 WHERE id=?", (source_id,))
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="Source not found")
    return {"id": source_id, "published": True}


@app.get("/api/admin/reviews")
def list_reviews(admin: dict = Depends(require_admin)):
    if supabase_requested():
        try:
            return get_supabase_client().table("evidence_claims").select(
                "*,sources!inner(title,source_url),model_variants(model_id,laptop_models(model_name)),"
                "components(id,name,category)"
            ).eq("review_status", "PENDING").order("id", desc=True).execute().data or []
        except Exception as exc:
            logger.exception("Supabase review queue query failed")
            raise HTTPException(status_code=503, detail="Could not load review queue") from exc
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT c.*, s.title AS source_title, s.source_url,
                   v.model_name AS model_name, p.name AS component_name
            FROM evidence_claims c
            JOIN sources s ON s.id=c.source_id
            LEFT JOIN model_variants v ON v.id=c.model_variant_id
            LEFT JOIN components p ON p.id=c.component_id
            WHERE c.review_status='PENDING'
            ORDER BY c.id DESC
            """
        ).fetchall()
    return [dict(row) for row in rows]


@app.post("/api/admin/reviews/{claim_id}/approve")
def approve_review(claim_id: int, payload: ReviewDecision, admin: dict = Depends(require_admin)):
    if admin["role"] not in {"admin", "reviewer"}:
        raise HTTPException(status_code=403, detail="Reviewer role required")
    if supabase_requested():
        client = get_supabase_client()
        claims = client.table("evidence_claims").select("id").eq("id", claim_id).limit(1).execute().data or []
        if not claims:
            raise HTTPException(status_code=404, detail="Review claim not found")
        client.table("evidence_claims").update({"review_status": "APPROVED"}).eq("id", claim_id).execute()
        client.table("verification_reviews").insert(
            {
                "evidence_claim_id": claim_id,
                "reviewer_id": admin["id"],
                "decision": "APPROVED",
                "notes": payload.notes,
            }
        ).execute()
        return {"id": claim_id, "status": "APPROVED"}
    with get_connection() as conn:
        claim = conn.execute("SELECT * FROM evidence_claims WHERE id=?", (claim_id,)).fetchone()
        if claim is None:
            raise HTTPException(status_code=404, detail="Review claim not found")
        conn.execute(
            "UPDATE evidence_claims SET review_status='APPROVED' WHERE id=?",
            (claim_id,),
        )
        conn.execute(
            """
            INSERT INTO verification_reviews
            (evidence_claim_id,reviewer,decision,notes,reviewed_at)
            VALUES (?,?,?,?,CURRENT_TIMESTAMP)
            """,
            (claim_id, payload.reviewer, "APPROVED", payload.notes),
        )
    return {"id": claim_id, "status": "APPROVED"}


@app.post("/api/admin/reviews/{claim_id}/reject")
def reject_review(claim_id: int, payload: ReviewDecision, admin: dict = Depends(require_admin)):
    if admin["role"] not in {"admin", "reviewer"}:
        raise HTTPException(status_code=403, detail="Reviewer role required")
    if supabase_requested():
        client = get_supabase_client()
        claims = client.table("evidence_claims").select("id").eq("id", claim_id).limit(1).execute().data or []
        if not claims:
            raise HTTPException(status_code=404, detail="Review claim not found")
        client.table("evidence_claims").update({"review_status": "REJECTED"}).eq("id", claim_id).execute()
        client.table("verification_reviews").insert(
            {
                "evidence_claim_id": claim_id,
                "reviewer_id": admin["id"],
                "decision": "REJECTED",
                "notes": payload.notes,
            }
        ).execute()
        return {"id": claim_id, "status": "REJECTED"}
    with get_connection() as conn:
        claim = conn.execute("SELECT * FROM evidence_claims WHERE id=?", (claim_id,)).fetchone()
        if claim is None:
            raise HTTPException(status_code=404, detail="Review claim not found")
        conn.execute(
            "UPDATE evidence_claims SET review_status='REJECTED' WHERE id=?",
            (claim_id,),
        )
        conn.execute(
            """
            INSERT INTO verification_reviews
            (evidence_claim_id,reviewer,decision,notes,reviewed_at)
            VALUES (?,?,?,?,CURRENT_TIMESTAMP)
            """,
            (claim_id, payload.reviewer, "REJECTED", payload.notes),
        )
    return {"id": claim_id, "status": "REJECTED"}


@app.post("/api/admin/reviews/{claim_id}/conflict")
def flag_review_conflict(
    claim_id: int,
    payload: ReviewDecision,
    admin: dict = Depends(require_admin),
):
    if admin["role"] not in {"admin", "reviewer"}:
        raise HTTPException(status_code=403, detail="Reviewer role required")
    if supabase_requested():
        client = get_supabase_client()
        claims = client.table("evidence_claims").select("id").eq(
            "id", claim_id
        ).limit(1).execute().data or []
        if not claims:
            raise HTTPException(status_code=404, detail="Review claim not found")
        client.table("evidence_claims").update({"review_status": "CONFLICT"}).eq(
            "id", claim_id
        ).execute()
        client.table("verification_reviews").insert(
            {
                "evidence_claim_id": claim_id,
                "reviewer_id": admin["id"],
                "decision": "CONFLICT",
                "notes": payload.notes,
            }
        ).execute()
        return {"id": claim_id, "status": "CONFLICT"}
    with get_connection() as conn:
        claim = conn.execute(
            "SELECT id FROM evidence_claims WHERE id=?", (claim_id,)
        ).fetchone()
        if claim is None:
            raise HTTPException(status_code=404, detail="Review claim not found")
        conn.execute(
            "UPDATE evidence_claims SET review_status='CONFLICT' WHERE id=?",
            (claim_id,),
        )
        conn.execute(
            """
            INSERT INTO verification_reviews
            (evidence_claim_id,reviewer,decision,notes,reviewed_at)
            VALUES (?,?,?,?,CURRENT_TIMESTAMP)
            """,
            (claim_id, payload.reviewer, "CONFLICT", payload.notes),
        )
    return {"id": claim_id, "status": "CONFLICT"}


@app.post("/api/admin/ingestion-jobs")
def create_ingestion_job(
    source_id: int,
    admin: dict = Depends(require_admin),
):
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        client = get_supabase_client()
        source = client.table("sources").select("id").eq("id", source_id).limit(1).execute().data or []
        if not source:
            raise HTTPException(status_code=404, detail="Source not found")
        try:
            row = client.table("ingestion_jobs").insert(
                {
                    "source_id": source_id,
                    "status": "QUEUED",
                    "started_at": datetime.now().astimezone().isoformat(),
                }
            ).execute().data[0]
        except Exception as exc:
            logger.exception("Supabase ingestion job create failed")
            raise HTTPException(status_code=503, detail="Could not queue document ingestion") from exc
        return {"id": row["id"], "status": row["status"]}
    with get_connection() as conn:
        source = conn.execute("SELECT * FROM sources WHERE id=?", (source_id,)).fetchone()
        if source is None:
            raise HTTPException(status_code=404, detail="Source not found")
        cursor = conn.execute(
            """
            INSERT INTO ingestion_jobs
            (source_id,status,started_at)
            VALUES (?,'QUEUED',CURRENT_TIMESTAMP)
            """,
            (source_id,),
        )
        job_id = cursor.lastrowid
    return {"id": job_id, "status": "QUEUED"}


@app.post("/api/admin/documents")
async def upload_document(
    file: UploadFile = File(...),
    model_variant_id: int = Query(default=1, ge=1),
    admin: dict = Depends(require_admin),
):
    if supabase_requested():
        raise HTTPException(
            status_code=501,
            detail="PDF upload storage is not configured for Supabase mode",
        )
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF documents are accepted")
    content = await _read_limited_upload(
        file, 25 * 1024 * 1024, "PDF exceeds 25 MB limit"
    )
    if content[:4] != b"%PDF":
        raise HTTPException(status_code=400, detail="File is not a valid PDF")

    safe_name = Path(file.filename.replace("\\", "/")).name[:255]

    try:
        import fitz
    except ImportError:
        text_count = 0
    else:
        try:
            document = fitz.open(stream=content, filetype="pdf")
        except fitz.FileDataError as exc:
            raise HTTPException(status_code=400, detail="File is not a readable PDF") from exc
        try:
            if document.page_count > 1000:
                raise HTTPException(status_code=413, detail="PDF exceeds the 1,000-page limit")
            text_count = sum(len(page.get_text()) for page in document)
        finally:
            document.close()

    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO sources
            (publisher,title,source_url,document_type,retrieval_date,reuse_permission_status)
            VALUES ('Upload','Uploaded PDF',?,?,CURRENT_TIMESTAMP,'NOT_REVIEWED')
            """,
            (f"local://{safe_name}", "PDF upload"),
        )
        source_id = cursor.lastrowid
        conn.execute(
            """
            INSERT INTO ingestion_jobs
            (source_id,status,started_at,completed_at,error_message)
            VALUES (?,'COMPLETED',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,?)
            """,
            (source_id, None if text_count else "No extractable text found"),
        )
    return {
        "source_id": source_id,
        "filename": safe_name,
        "extracted_text_characters": text_count,
        "status": "COMPLETED" if text_count else "NEEDS_REVIEW",
    }


@app.post("/api/admin/import/csv")
async def import_csv(file: UploadFile = File(...), admin: dict = Depends(require_admin)):
    if supabase_requested():
        raise HTTPException(
            status_code=501,
            detail="CSV import is not available in Supabase mode yet",
        )
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="CSV file required")
    content = await _read_limited_upload(
        file, 10 * 1024 * 1024, "CSV imports are limited to 10 MB"
    )
    try:
        decoded_content = content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=400, detail="CSV must use UTF-8 encoding") from exc
    reader = csv.DictReader(io.StringIO(decoded_content))
    required = {"brand", "family", "model_name"}
    if not reader.fieldnames or not required.issubset(set(reader.fieldnames)):
        raise HTTPException(status_code=422, detail="CSV requires brand, family, model_name")

    processed = 0
    with get_connection() as conn:
        for row_number, row in enumerate(reader, start=1):
            if row_number > 10000:
                raise HTTPException(status_code=413, detail="CSV imports are limited to 10,000 rows")
            if not any(value and str(value).strip() for value in row.values()):
                continue
            if not all(
                isinstance(row.get(field), str) and row[field].strip()
                for field in required
            ):
                raise HTTPException(
                    status_code=422,
                    detail=f"CSV row {row_number} must include brand, family, and model_name",
                )
            brand = conn.execute(
                "SELECT id FROM brands WHERE lower(name)=lower(?)",
                (row["brand"].strip(),),
            ).fetchone()
            if brand is None:
                continue
            family = conn.execute(
                "SELECT id FROM laptop_families WHERE brand_id=? AND lower(family_name)=lower(?)",
                (brand["id"], row["family"].strip()),
            ).fetchone()
            if family is None:
                family_cursor = conn.execute(
                    "INSERT INTO laptop_families (brand_id,family_name,slug) VALUES (?,?,?)",
                    (brand["id"], row["family"].strip(), row["family"].strip().lower().replace(" ", "-")),
                )
                family_id = family_cursor.lastrowid
            else:
                family_id = family["id"]
            conn.execute(
                """
                INSERT OR IGNORE INTO model_variants
                (family_id,model_name,machine_type,product_number,region,release_year,configuration_notes,published)
                VALUES (?,?,?,?,?,?,?,0)
                """,
                (
                    family_id,
                    row["model_name"].strip(),
                    row.get("machine_type") or None,
                    row.get("product_number") or None,
                    row.get("region") or None,
                    int(row["release_year"]) if row.get("release_year", "").isdigit() else None,
                    row.get("configuration_notes") or None,
                ),
            )
            processed += 1
        conn.execute(
            "INSERT INTO import_jobs (format,filename,status,records_processed) VALUES ('CSV',?, 'COMPLETED',?)",
            (Path(file.filename.replace("\\", "/")).name[:255], processed),
        )
    return {"processed": processed, "published": 0}


@app.post("/api/admin/import/json")
async def import_json(file: UploadFile = File(...), admin: dict = Depends(require_admin)):
    if supabase_requested():
        raise HTTPException(
            status_code=501,
            detail="JSON import is not available in Supabase mode yet",
        )
    if not file.filename or not file.filename.lower().endswith(".json"):
        raise HTTPException(status_code=400, detail="JSON file required")
    content = await _read_limited_upload(
        file, 10 * 1024 * 1024, "JSON imports are limited to 10 MB"
    )
    try:
        payload = json.loads(content.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=400, detail="JSON import must be valid UTF-8 JSON") from exc
    if isinstance(payload, list):
        records = payload
    elif isinstance(payload, dict):
        records = payload.get("items", [])
    else:
        records = None
    if not isinstance(records, list):
        raise HTTPException(status_code=422, detail="JSON must contain a list or items array")
    if len(records) > 10000:
        raise HTTPException(status_code=413, detail="JSON imports are limited to 10,000 rows")

    processed = 0
    with get_connection() as conn:
        for row_number, row in enumerate(records, start=1):
            if not isinstance(row, dict):
                raise HTTPException(
                    status_code=422,
                    detail=f"JSON row {row_number} must be an object",
                )
            if not {"brand", "family", "model_name"}.issubset(row):
                continue
            brand = conn.execute(
                "SELECT id FROM brands WHERE lower(name)=lower(?)",
                (str(row["brand"]).strip(),),
            ).fetchone()
            if brand is None:
                continue
            family = conn.execute(
                "SELECT id FROM laptop_families WHERE brand_id=? AND lower(family_name)=lower(?)",
                (brand["id"], str(row["family"]).strip()),
            ).fetchone()
            if family is None:
                cursor = conn.execute(
                    "INSERT INTO laptop_families (brand_id,family_name,slug) VALUES (?,?,?)",
                    (
                        brand["id"],
                        str(row["family"]).strip(),
                        str(row["family"]).strip().lower().replace(" ", "-"),
                    ),
                )
                family_id = cursor.lastrowid
            else:
                family_id = family["id"]
            conn.execute(
                """
                INSERT OR IGNORE INTO model_variants
                (family_id,model_name,machine_type,product_number,region,release_year,configuration_notes,published)
                VALUES (?,?,?,?,?,?,?,0)
                """,
                (
                    family_id,
                    str(row["model_name"]).strip(),
                    row.get("machine_type"),
                    row.get("product_number"),
                    row.get("region"),
                    row.get("release_year"),
                    row.get("configuration_notes"),
                ),
            )
            processed += 1
        conn.execute(
            "INSERT INTO import_jobs (format,filename,status,records_processed) VALUES ('JSON',?, 'COMPLETED',?)",
            (Path(file.filename.replace("\\", "/")).name[:255], processed),
        )
    return {"processed": processed, "published": 0}


@app.get("/api/admin/export/{format}")
def export_records(format: str, admin: dict = Depends(require_admin)):
    if format not in {"csv", "json"}:
        raise HTTPException(status_code=404, detail="Supported formats: csv, json")
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        try:
            records = supabase_export_published_laptops()
        except Exception as exc:
            logger.exception("Supabase export failed")
            raise HTTPException(status_code=503, detail="Could not export published laptop records") from exc
    else:
        with get_connection() as conn:
            rows = conn.execute(
                """
                SELECT b.name AS brand,f.family_name AS family,v.model_name,
                       v.machine_type,v.product_number,v.region,v.release_year,
                       v.configuration_notes,v.published
                FROM model_variants v
                JOIN laptop_families f ON f.id=v.family_id
                JOIN brands b ON b.id=f.brand_id
                WHERE v.published=1
                ORDER BY b.name,v.model_name
                """
            ).fetchall()
        records = [dict(row) for row in rows]
    if format == "json":
        content = json.dumps({"items": records}, indent=2)
        return StreamingResponse(
            io.BytesIO(content.encode("utf-8")),
            media_type="application/json",
            headers={"Content-Disposition": "attachment; filename=fitspecs-export.json"},
        )
    buffer = io.StringIO()
    if records:
        writer = csv.DictWriter(buffer, fieldnames=records[0].keys())
        writer.writeheader()
        writer.writerows(records)
    return StreamingResponse(
        io.BytesIO(buffer.getvalue().encode("utf-8")),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=fitspecs-export.csv"},
    )


@app.post("/api/admin/evidence")
def create_evidence(payload: EvidenceClaimCreate, admin: dict = Depends(require_admin)):
    if not payload.quoted_excerpt or not payload.quoted_excerpt.strip():
        raise HTTPException(
            status_code=422,
            detail="Evidence claims require a supporting excerpt",
        )
    if (payload.model_variant_id is None) == (payload.component_id is None):
        raise HTTPException(
            status_code=422,
            detail="Evidence must refer to exactly one laptop configuration or component",
        )
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        client = get_supabase_client()
        if not (client.table("sources").select("id").eq("id", payload.source_id).limit(1).execute().data or []):
            raise HTTPException(status_code=404, detail="Source not found")
        if payload.model_variant_id is not None and not (
            client.table("model_variants").select("id").eq(
                "id", payload.model_variant_id
            ).limit(1).execute().data or []
        ):
            raise HTTPException(status_code=404, detail="Laptop configuration not found")
        if payload.component_id is not None and not (
            client.table("components").select("id").eq(
                "id", payload.component_id
            ).limit(1).execute().data or []
        ):
            raise HTTPException(status_code=404, detail="Component not found")
        try:
            row = client.table("evidence_claims").insert(
                {
                    **payload.model_dump(),
                    "review_status": "PENDING",
                }
            ).execute().data[0]
            return {"id": row["id"], "review_status": "PENDING"}
        except Exception as exc:
            logger.exception("Supabase evidence claim create failed")
            raise HTTPException(status_code=503, detail="Could not save evidence claim") from exc
    with get_connection() as conn:
        source = conn.execute("SELECT id FROM sources WHERE id=?", (payload.source_id,)).fetchone()
        if source is None:
            raise HTTPException(status_code=404, detail="Source not found")
        if payload.model_variant_id is not None and conn.execute(
            "SELECT id FROM model_variants WHERE id=?", (payload.model_variant_id,)
        ).fetchone() is None:
            raise HTTPException(status_code=404, detail="Laptop configuration not found")
        if payload.component_id is not None:
            component = conn.execute(
                "SELECT category FROM components WHERE id=?", (payload.component_id,)
            ).fetchone()
            if component is None:
                raise HTTPException(status_code=404, detail="Component not found")
        cursor = conn.execute(
            """
            INSERT INTO evidence_claims
            (source_id,model_variant_id,component_id,component_category,field_name,extracted_value,
             page_number,quoted_excerpt,confidence,review_status,extraction_origin,evidence_type)
            VALUES (?,?,?,?,?,?,?,?,?,'PENDING',?,?)
            """,
            (
                payload.source_id,
                payload.model_variant_id,
                payload.component_id,
                payload.component_category,
                payload.field_name,
                payload.extracted_value,
                payload.page_number,
                payload.quoted_excerpt,
                payload.confidence,
                payload.extraction_origin,
                payload.evidence_type,
            ),
        )
        claim_id = cursor.lastrowid
    return {"id": claim_id, "review_status": "PENDING"}


@app.get("/api/admin/compatibility")
def admin_compatibility(admin: dict = Depends(require_admin)):
    if supabase_requested():
        try:
            return get_supabase_client().table("compatibility_rules").select(
                "*,sources(id,title,source_url),model_variants(id,configuration_label)"
            ).order("id", desc=True).execute().data or []
        except Exception as exc:
            logger.exception("Supabase compatibility rules query failed")
            raise HTTPException(status_code=503, detail="Could not load compatibility claims") from exc
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT r.*,s.title AS source_title,s.source_url
            FROM compatibility_rules r LEFT JOIN sources s ON s.id=r.source_id
            ORDER BY r.id DESC
            """
        ).fetchall()
    return [dict(row) for row in rows]


@app.post("/api/admin/compatibility")
def create_compatibility_rule(
    payload: CompatibilityRuleCreate,
    admin: dict = Depends(require_admin),
):
    if supabase_requested():
        if not supabase_configured():
            raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete")
        client = get_supabase_client()
        if payload.component_id is not None and not (
            client.table("components")
            .select("id")
            .eq("id", payload.component_id)
            .limit(1)
            .execute()
            .data
            or []
        ):
            raise HTTPException(status_code=404, detail="Component not found")
        evidence = None
        if payload.evidence_claim_id is not None:
            claims = client.table("evidence_claims").select("*").eq(
                "id", payload.evidence_claim_id
            ).limit(1).execute().data or []
            if claims:
                evidence = claims[0]
        if evidence and (
            evidence["source_id"] != payload.source_id
            or evidence["model_variant_id"] != payload.model_variant_id
            or evidence["page_number"] != payload.page_number
            or evidence["quoted_excerpt"] != payload.supporting_excerpt.strip()
        ):
            raise HTTPException(status_code=422, detail="Evidence must match the source, model, page and excerpt")
        if payload.status == "VERIFIED" and (
            evidence is None or evidence["review_status"] != "APPROVED"
        ):
            raise HTTPException(
                status_code=422,
                detail="VERIFIED requires a human-approved evidence claim",
            )
        values = {
            "model_variant_id": payload.model_variant_id,
            "component_id": payload.component_id,
            "component_category": payload.component_category,
            "status": payload.status,
            "conditions": payload.conditions,
            "explanation": payload.explanation,
            "source_id": payload.source_id,
            "document_name": payload.document_name,
            "page_number": payload.page_number,
            "supporting_excerpt": payload.supporting_excerpt.strip(),
            "evidence_type": payload.evidence_type,
            "verification_status": "REVIEWED" if payload.status == "VERIFIED" else "UNREVIEWED",
            "reviewer_id": admin["id"] if payload.status == "VERIFIED" else None,
            "reviewed_at": datetime.now().astimezone().isoformat() if payload.status == "VERIFIED" else None,
            "published": False,
        }
        try:
            rule = client.table("compatibility_rules").insert(values).execute().data[0]
            if evidence:
                client.table("compatibility_evidence").insert(
                    {
                        "compatibility_rule_id": rule["id"],
                        "evidence_claim_id": evidence["id"],
                    }
                ).execute()
            client.table("model_variant_sources").upsert(
                {
                    "model_variant_id": payload.model_variant_id,
                    "source_id": payload.source_id,
                },
                on_conflict="model_variant_id,source_id",
            ).execute()
            return {"id": rule["id"], "published": False, "status": rule["status"]}
        except Exception as exc:
            logger.exception("Supabase compatibility rule create failed")
            raise HTTPException(status_code=503, detail="Could not save compatibility claim") from exc

    with get_connection() as conn:
        variant = conn.execute(
            "SELECT id FROM model_variants WHERE id=?",
            (payload.model_variant_id,),
        ).fetchone()
        source = conn.execute(
            "SELECT id FROM sources WHERE id=?",
            (payload.source_id,),
        ).fetchone()
        if variant is None or source is None:
            raise HTTPException(status_code=404, detail="Laptop configuration or source not found")
        if payload.component_id is not None and conn.execute(
            "SELECT id FROM components WHERE id=?", (payload.component_id,)
        ).fetchone() is None:
            raise HTTPException(status_code=404, detail="Component not found")
        evidence = None
        if payload.evidence_claim_id is not None:
            evidence = conn.execute(
                "SELECT * FROM evidence_claims WHERE id=?",
                (payload.evidence_claim_id,),
            ).fetchone()
        if evidence and (
            evidence["source_id"] != payload.source_id
            or evidence["model_variant_id"] != payload.model_variant_id
            or evidence["page_number"] != payload.page_number
            or evidence["quoted_excerpt"] != payload.supporting_excerpt.strip()
        ):
            raise HTTPException(status_code=422, detail="Evidence must match the source, model, page and excerpt")
        if payload.status == "VERIFIED" and (
            evidence is None or evidence["review_status"] != "APPROVED"
        ):
            raise HTTPException(
                status_code=422,
                detail="VERIFIED requires a human-approved evidence claim",
            )
        cursor = conn.execute(
            """
            INSERT INTO compatibility_rules
            (model_variant_id,component_id,component_category,status,conditions,explanation,
             verification_status,source_id,document_name,page_number,supporting_excerpt,evidence_type,published)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0)
            """,
            (
                payload.model_variant_id,
                payload.component_id,
                payload.component_category,
                payload.status,
                payload.conditions,
                payload.explanation,
                "REVIEWED" if payload.status == "VERIFIED" else "UNREVIEWED",
                payload.source_id,
                payload.document_name,
                payload.page_number,
                payload.supporting_excerpt.strip(),
                payload.evidence_type,
            ),
        )
        if evidence:
            conn.execute(
                "INSERT INTO compatibility_evidence (compatibility_rule_id,evidence_claim_id) VALUES (?,?)",
                (cursor.lastrowid, evidence["id"]),
            )
        conn.execute(
            "INSERT OR IGNORE INTO model_variant_sources (model_variant_id,source_id) VALUES (?,?)",
            (payload.model_variant_id, payload.source_id),
        )
    return {"id": cursor.lastrowid, "published": False, "status": payload.status}


@app.post("/api/admin/compatibility/{rule_id}/publish")
def publish_compatibility_rule(rule_id: int, admin: dict = Depends(require_admin)):
    if admin["role"] not in {"admin", "reviewer"}:
        raise HTTPException(status_code=403, detail="Reviewer role required")
    if supabase_requested():
        client = get_supabase_client()
        rules = client.table("compatibility_rules").select("*").eq("id", rule_id).limit(1).execute().data or []
        if not rules:
            raise HTTPException(status_code=404, detail="Compatibility claim not found")
        rule = rules[0]
        source = client.table("sources").select("id").eq("id", rule["source_id"]).eq(
            "published", True
        ).limit(1).execute().data or []
        if not source:
            raise HTTPException(status_code=422, detail="Publish the cited source before its compatibility claim")
        claims = client.table("compatibility_evidence").select(
            "evidence_claims!inner(id,source_id,model_variant_id,page_number,quoted_excerpt,review_status)"
        ).eq("compatibility_rule_id", rule_id).execute().data or []
        approved = [
            row["evidence_claims"]
            for row in claims
            if row["evidence_claims"]["review_status"] == "APPROVED"
        ]
        if not any(
            claim["source_id"] == rule["source_id"]
            and claim["model_variant_id"] == rule["model_variant_id"]
            and claim["page_number"] == rule["page_number"]
            and claim["quoted_excerpt"] == rule["supporting_excerpt"]
            for claim in approved
        ):
            raise HTTPException(status_code=422, detail="Publish requires matching human-approved evidence")
        client.table("compatibility_rules").update(
            {
                "verification_status": "REVIEWED",
                "reviewer_id": admin["id"],
                "reviewed_at": datetime.now().astimezone().isoformat(),
                "published": True,
            }
        ).eq("id", rule_id).execute()
        return {"id": rule_id, "published": True}

    with get_connection() as conn:
        rule = conn.execute("SELECT * FROM compatibility_rules WHERE id=?", (rule_id,)).fetchone()
        if rule is None:
            raise HTTPException(status_code=404, detail="Compatibility claim not found")
        source = conn.execute(
            "SELECT id FROM sources WHERE id=? AND published=1",
            (rule["source_id"],),
        ).fetchone()
        if source is None:
            raise HTTPException(status_code=422, detail="Publish the cited source before its compatibility claim")
        approved = conn.execute(
            """
            SELECT 1 FROM compatibility_evidence ce
            JOIN evidence_claims e ON e.id=ce.evidence_claim_id
            WHERE ce.compatibility_rule_id=? AND e.review_status='APPROVED'
              AND e.source_id=? AND e.model_variant_id=? AND e.page_number=?
              AND e.quoted_excerpt=?
            LIMIT 1
            """,
            (
                rule_id,
                rule["source_id"],
                rule["model_variant_id"],
                rule["page_number"],
                rule["supporting_excerpt"],
            ),
        ).fetchone()
        if not approved:
            raise HTTPException(status_code=422, detail="Publish requires human-approved evidence")
        conn.execute(
            "UPDATE compatibility_rules SET verification_status='REVIEWED',published=1,"
            "reviewed_at=CURRENT_TIMESTAMP WHERE id=?",
            (rule_id,),
        )
    return {"id": rule_id, "published": True}


@app.get("/api/admin/connectors")
def list_connectors(admin: dict = Depends(require_admin)):
    connectors = [LenovoConnector()]
    return [
        {
            "manufacturer": connector.manufacturer_name,
            "models": list(connector.discover_models()),
        }
        for connector in connectors
    ]


@app.get("/api/admin/connectors/lenovo/models")
def discover_lenovo_models(admin: dict = Depends(require_admin)):
    connector = LenovoConnector()
    models = list(connector.discover_models())
    documents = {
        model: list(connector.collect_documents(model))
        for model in models
    }
    return {"manufacturer": connector.manufacturer_name, "models": models, "documents": documents}


@app.post("/api/admin/extract-pdf")
async def extract_pdf(
    file: UploadFile = File(...),
    admin: dict = Depends(require_admin),
):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="PDF file required")
    content = await _read_limited_upload(file, 25 * 1024 * 1024, "PDF exceeds 25 MB limit")
    if content[:4] != b"%PDF":
        raise HTTPException(status_code=400, detail="Invalid PDF")
    safe_name = Path(file.filename.replace("\\", "/")).name[:255]
    try:
        import fitz
    except ImportError as exc:
        raise HTTPException(status_code=503, detail="PDF extraction is unavailable") from exc
    try:
        with tempfile.TemporaryDirectory(prefix="fitspecs-pdf-") as temp_dir:
            temp_path = Path(temp_dir) / "document.pdf"
            temp_path.write_bytes(content)
            pages = PdfTextExtractor().extract(temp_path)
    except fitz.FileDataError as exc:
        raise HTTPException(status_code=400, detail="Invalid or unreadable PDF") from exc
    return {"filename": safe_name, "pages": pages}


@app.post("/api/admin/ai/extract")
def ai_extract(
    text: str,
    source_url: str,
    page_number: int = Query(default=1, ge=1),
    admin: dict = Depends(require_admin),
):
    extractor = ProviderIndependentExtractor()
    return {
        "provider_configured": bool(os.getenv("AI_EXTRACTION_API_KEY")),
        "claims": [
            claim
            for claim in extractor.extract(text, source_url, page_number)
            if validate_extraction_payload(claim)
        ],
        "message": "No provider implementation or API key is configured; no data was inferred.",
    }
