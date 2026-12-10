import os
import re
from functools import lru_cache
from typing import Any

from supabase import Client, create_client
from supabase_auth.errors import AuthApiError


def supabase_requested() -> bool:
    return bool(os.getenv("SUPABASE_URL"))


def supabase_configured() -> bool:
    return bool(os.getenv("SUPABASE_URL") and os.getenv("SUPABASE_SERVICE_ROLE_KEY"))


@lru_cache(maxsize=1)
def get_client() -> Client:
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must both be configured")
    return create_client(url, key)


def _data(query: Any) -> list[dict]:
    return query.execute().data or []


def slugify(value: str) -> str:
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", value.lower())).strip("-")


def list_brands() -> list[dict]:
    return _data(get_client().table("brands").select("id,name,slug,website").order("name"))


def list_admin_components(limit: int = 200) -> list[dict]:
    rows = _data(
        get_client()
        .table("components")
        .select("*,component_part_numbers(id,part_number,identifier_type)")
        .order("id", desc=True)
        .limit(limit)
    )
    return [_component_row(row) for row in rows]


def _component_row(row: dict) -> dict:
    return {
        "id": row["id"],
        "category": row["category"],
        "name": row["name"],
        "manufacturer": row.get("manufacturer"),
        "model_number": row.get("model_number"),
        "part_numbers": row.get("component_part_numbers") or [],
        "interface": row.get("interface"),
        "dimensions": row.get("dimensions"),
        "connector_type": row.get("connector_type"),
        "connector_pin_count": row.get("connector_pin_count"),
        "voltage": row.get("voltage"),
        "capacity": row.get("capacity"),
        "revision": row.get("revision"),
        "physical_specifications": row.get("specifications") or {},
        "published": row["published"],
    }


def search_components(query: str, category: str | None = None, limit: int = 30) -> list[dict]:
    term = query.strip()
    if not term:
        return []
    client = get_client()
    pattern = f"%{term}%"
    ids: set[int] = set()
    for column in ("name", "manufacturer", "model_number", "revision"):
        rows = _data(
            client.table("components")
            .select("id")
            .eq("published", True)
            .ilike(column, pattern)
        )
        ids.update(row["id"] for row in rows)
    part_rows = _data(
        client.table("component_part_numbers")
        .select("component_id,components!inner(id,published)")
        .ilike("part_number", pattern)
        .eq("components.published", True)
    )
    ids.update(row["component_id"] for row in part_rows)
    if not ids:
        return []
    request = (
        client.table("components")
        .select("*,component_part_numbers(id,part_number,identifier_type)")
        .eq("published", True)
        .in_("id", list(ids))
    )
    if category:
        request = request.ilike("category", category.strip())
    return [
        _component_row(row)
        for row in _data(request.order("name").limit(limit))
    ]


def get_component(component_id: int, include_unpublished: bool = False) -> dict | None:
    client = get_client()
    query = (
        client.table("components")
        .select("*,component_part_numbers(id,part_number,identifier_type)")
        .eq("id", component_id)
        .limit(1)
    )
    if not include_unpublished:
        query = query.eq("published", True)
    rows = _data(query)
    if not rows:
        return None
    component = _component_row(rows[0])
    evidence_rows = _data(
        client.table("evidence_claims")
        .select(
            "*,sources!inner(publisher,title,source_url,retrieval_date,published),"
            "verification_reviews(reviewed_at,decision)"
        )
        .eq("component_id", component_id)
        .in_("review_status", ["APPROVED", "CONFLICT"])
        .eq("sources.published", True)
        .order("id")
    )
    evidence = []
    for row in evidence_rows:
        reviews = [
            review["reviewed_at"]
            for review in row.get("verification_reviews", [])
            if review.get("decision") in {"APPROVED", "CONFLICT"} and review.get("reviewed_at")
        ]
        evidence.append(
            {
                **row,
                "source": row.get("sources"),
                "verification_date": max(reviews) if reviews else None,
            }
        )
    component["evidence"] = evidence
    rules = _data(
        client.table("compatibility_rules")
        .select(
            "*,sources!inner(publisher,title,source_url,retrieval_date,published),"
            "model_variants!inner(id,machine_type,product_number,region,configuration_label,"
            "laptop_models!inner(model_name,laptop_families!inner(family_name,brands!inner(name))))"
        )
        .eq("component_id", component_id)
        .eq("published", True)
        .eq("verification_status", "REVIEWED")
        .eq("sources.published", True)
    )
    compatibility = []
    for rule in rules:
        variant = rule["model_variants"]
        model = variant["laptop_models"]
        family = model["laptop_families"]
        compatibility.append(
            {
                **rule,
                "source": rule.get("sources"),
                "verification_date": rule.get("reviewed_at"),
                "laptop": {
                    "brand": family["brands"]["name"],
                    "family_name": family["family_name"],
                    "model_name": model["model_name"],
                    "machine_type": variant.get("machine_type"),
                    "product_number": variant.get("product_number"),
                    "region": variant.get("region"),
                    "configuration_label": variant["configuration_label"],
                },
            }
        )
    component["compatibility"] = compatibility
    return component


def create_component(payload: dict) -> dict:
    client = get_client()
    part_numbers = payload["part_numbers"]
    row = _data(
        client.table("components")
        .insert(
            {
                "category": payload["category"].strip(),
                "name": payload["name"].strip(),
                "manufacturer": payload.get("manufacturer"),
                "model_number": part_numbers[0]["part_number"].strip(),
                "interface": payload.get("interface"),
                "dimensions": payload.get("dimensions"),
                "connector_type": payload.get("connector_type"),
                "connector_pin_count": payload.get("connector_pin_count"),
                "voltage": payload.get("voltage"),
                "capacity": payload.get("capacity"),
                "revision": payload.get("revision"),
                "specifications": payload.get("physical_specifications") or {},
                "published": False,
            }
        )
        .select("id")
    )[0]
    client.table("component_part_numbers").insert(
        [
            {
                "component_id": row["id"],
                "part_number": part["part_number"].strip(),
                "identifier_type": part["identifier_type"],
            }
            for part in part_numbers
        ]
    ).execute()
    return row


def update_component(component_id: int, payload: dict) -> dict | None:
    client = get_client()
    existing = _data(
        client.table("components").select("id").eq("id", component_id).limit(1)
    )
    if not existing:
        return None
    part_numbers = payload["part_numbers"]
    row = _data(
        client.table("components")
        .update(
            {
                "category": payload["category"].strip(),
                "name": payload["name"].strip(),
                "manufacturer": payload.get("manufacturer"),
                "model_number": part_numbers[0]["part_number"].strip(),
                "interface": payload.get("interface"),
                "dimensions": payload.get("dimensions"),
                "connector_type": payload.get("connector_type"),
                "connector_pin_count": payload.get("connector_pin_count"),
                "voltage": payload.get("voltage"),
                "capacity": payload.get("capacity"),
                "revision": payload.get("revision"),
                "specifications": payload.get("physical_specifications") or {},
                "published": False,
            }
        )
        .eq("id", component_id)
        .select("id")
    )
    client.table("evidence_claims").update({"review_status": "PENDING"}).eq(
        "component_id", component_id
    ).eq("review_status", "APPROVED").execute()
    client.table("component_part_numbers").delete().eq("component_id", component_id).execute()
    client.table("component_part_numbers").insert(
        [
            {
                "component_id": component_id,
                "part_number": part["part_number"].strip(),
                "identifier_type": part["identifier_type"],
            }
            for part in part_numbers
        ]
    ).execute()
    return row[0] if row else None


def delete_component(component_id: int) -> bool:
    client = get_client()
    existing = _data(client.table("components").select("id").eq("id", component_id).limit(1))
    if not existing:
        return False
    client.table("components").delete().eq("id", component_id).execute()
    return True


def publish_component(component_id: int) -> bool:
    client = get_client()
    components = _data(
        client.table("components")
        .select("id,manufacturer,interface,dimensions,connector_type,connector_pin_count,voltage,capacity,revision,specifications")
        .eq("id", component_id)
        .limit(1)
    )
    if not components:
        return False
    parts = _data(
        client.table("component_part_numbers")
        .select("part_number")
        .eq("component_id", component_id)
    )
    if not parts:
        raise ValueError("A component needs at least one sourced part number before publishing")
    claims = _data(
        client.table("evidence_claims")
        .select("field_name,extracted_value,source_id,review_status,sources!inner(published)")
        .eq("component_id", component_id)
        .in_("review_status", ["APPROVED", "CONFLICT"])
        .eq("sources.published", True)
    )
    by_field: dict[str, set[str]] = {}
    for claim in claims:
        if claim.get("extracted_value") is not None:
            by_field.setdefault(claim["field_name"], set()).add(str(claim["extracted_value"]).strip())
        if claim["review_status"] == "CONFLICT":
            raise ValueError(f"Conflicting evidence for {claim['field_name']} must be resolved before publishing")
    if any(part["part_number"].strip() not in by_field.get("part_number", set()) for part in parts):
        raise ValueError("Every part number needs matching human-approved evidence from a published source")
    field_map = {
        "manufacturer": components[0].get("manufacturer"),
        "interface": components[0].get("interface"),
        "dimensions": components[0].get("dimensions"),
        "connector_type": components[0].get("connector_type"),
        "connector_pin_count": components[0].get("connector_pin_count"),
        "voltage": components[0].get("voltage"),
        "capacity": components[0].get("capacity"),
        "revision": components[0].get("revision"),
    }
    field_map.update(
        {
            f"physical_specifications.{key}": value
            for key, value in (components[0].get("specifications") or {}).items()
        }
    )
    for field, stored_value in field_map.items():
        if stored_value is not None and str(stored_value).strip() not in by_field.get(field, set()):
            raise ValueError(f"{field.replace('_', ' ').capitalize()} needs matching approved evidence")
        if len(by_field.get(field, set())) > 1:
            raise ValueError(f"Conflicting approved evidence exists for {field.replace('_', ' ')}")
    client.table("components").update({"published": True}).eq("id", component_id).execute()
    return True


def search_laptops(
    query: str = "",
    brand: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[dict], int]:
    request = get_client().table("public_laptop_search").select("*", count="exact")
    if query.strip():
        request = request.ilike("search_text", f"%{query.strip()}%")
    if brand:
        request = request.ilike("brand", brand.strip())
    response = request.order("brand").order("model_name").range(offset, offset + limit - 1).execute()
    rows = response.data or []
    return [_search_row(row) for row in rows], response.count or 0


def _search_row(row: dict) -> dict:
    return {
        "id": row["variant_id"],
        "model_id": row["model_id"],
        "model_name": row["model_name"],
        "machine_type": row.get("machine_type"),
        "product_number": row.get("product_number"),
        "region": row.get("region"),
        "release_year": row.get("release_year"),
        "configuration_label": row["configuration_label"],
        "configuration_notes": row.get("configuration_notes"),
        "brand": row["brand"],
        "family_name": row["family_name"],
    }


def get_laptop_detail(variant_id: int) -> dict | None:
    client = get_client()
    variants = _data(
        client.table("public_laptop_search")
        .select("*")
        .eq("variant_id", variant_id)
        .limit(1)
    )
    if not variants:
        return None

    variant = variants[0]
    specs = _data(
        client.table("hardware_specs")
        .select("*,sources!inner(id,publisher,title,source_url,document_type,published)")
        .eq("model_variant_id", variant_id)
        .eq("published", True)
        .eq("verification_status", "REVIEWED")
        .eq("sources.published", True)
        .order("component_category")
    )
    slots = _data(
        client.table("hardware_slots")
        .select("*,sources!inner(id,publisher,title,source_url,document_type,published)")
        .eq("model_variant_id", variant_id)
        .eq("published", True)
        .eq("verification_status", "REVIEWED")
        .eq("sources.published", True)
        .order("component_category")
    )
    rules = _data(
        client.table("compatibility_rules")
        .select("*,sources!inner(id,publisher,title,source_url,document_type,published)")
        .eq("model_variant_id", variant_id)
        .eq("published", True)
        .eq("verification_status", "REVIEWED")
        .eq("sources.published", True)
        .order("component_category")
    )
    linked_sources = _data(
        client.table("model_variant_sources")
        .select("sources!inner(id,publisher,title,source_url,document_type,published)")
        .eq("model_variant_id", variant_id)
        .eq("sources.published", True)
    )
    sources = [row["sources"] for row in linked_sources if row.get("sources")]
    sources.extend(
        row["sources"]
        for row in rules
        if row.get("sources") and row["sources"]["id"] not in {source["id"] for source in sources}
    )
    laptop = _search_row(variant)
    return {
        "laptop": laptop,
        "hardware_slots": slots,
        "hardware_specs": specs,
        "compatibility": rules,
        "sources": sources,
    }


def list_admin_laptops(limit: int = 100, offset: int = 0) -> list[dict]:
    rows = _data(
        get_client()
        .table("model_variants")
        .select(
            "*,laptop_models!inner(id,model_name,family_id,laptop_families!inner(id,family_name,brands!inner(id,name)))"
        )
        .order("id")
        .range(offset, offset + limit - 1)
    )
    result = []
    for row in rows:
        model = row["laptop_models"]
        family = model["laptop_families"]
        brand = family["brands"]
        result.append(
            {
                **row,
                "model_id": model["id"],
                "model_name": model["model_name"],
                "family_id": family["id"],
                "family_name": family["family_name"],
                "brand_id": brand["id"],
                "brand": brand["name"],
            }
        )
    return result


def export_published_laptops() -> list[dict]:
    rows = _data(
        get_client()
        .table("model_variants")
        .select(
            "*,laptop_models!inner(model_name,laptop_families!inner(family_name,brands!inner(name)))"
        )
        .eq("published", True)
        .order("id")
    )
    return [
        {
            "brand": row["laptop_models"]["laptop_families"]["brands"]["name"],
            "family": row["laptop_models"]["laptop_families"]["family_name"],
            "model_name": row["laptop_models"]["model_name"],
            "machine_type": row.get("machine_type"),
            "product_number": row.get("product_number"),
            "region": row.get("region"),
            "release_year": row.get("release_year"),
            "configuration_notes": row.get("configuration_notes"),
            "published": row["published"],
        }
        for row in rows
    ]


def create_variant(payload: dict) -> dict:
    client = get_client()
    brands = _data(client.table("brands").select("id").ilike("name", payload["brand"].strip()).limit(1))
    if not brands:
        raise ValueError("Brand does not exist")
    brand_id = brands[0]["id"]

    families = _data(
        client.table("laptop_families")
        .select("id")
        .eq("brand_id", brand_id)
        .ilike("family_name", payload["family"].strip())
        .limit(1)
    )
    if families:
        family_id = families[0]["id"]
    else:
        families = _data(
            client.table("laptop_families")
            .insert(
                {
                    "brand_id": brand_id,
                    "family_name": payload["family"].strip(),
                    "slug": slugify(payload["family"]),
                }
            )
            .select("id")
        )
        family_id = families[0]["id"]

    model_slug = slugify(payload["model_name"])
    models = _data(
        client.table("laptop_models")
        .select("id")
        .eq("family_id", family_id)
        .eq("slug", model_slug)
        .limit(1)
    )
    if models:
        model_id = models[0]["id"]
    else:
        models = _data(
            client.table("laptop_models")
            .insert(
                {
                    "family_id": family_id,
                    "model_name": payload["model_name"].strip(),
                    "slug": model_slug,
                }
            )
            .select("id")
        )
        model_id = models[0]["id"]

    variant = {
        "model_id": model_id,
        "machine_type": payload.get("machine_type"),
        "product_number": payload.get("product_number"),
        "region": payload.get("region"),
        "release_year": payload.get("release_year"),
        "configuration_label": payload.get("configuration_label") or "Unspecified configuration",
        "configuration_notes": payload.get("configuration_notes"),
        "published": False,
    }
    return _data(client.table("model_variants").insert(variant).select("*"))[0]


def update_variant(variant_id: int, payload: dict) -> dict | None:
    client = get_client()
    current = _data(
        client.table("model_variants")
        .select("id,model_id,laptop_models!inner(id,family_id)")
        .eq("id", variant_id)
        .limit(1)
    )
    if not current:
        return None
    brand = _data(
        client.table("brands")
        .select("id")
        .ilike("name", payload["brand"].strip())
        .limit(1)
    )
    if not brand:
        raise ValueError("Brand does not exist")
    family = _data(
        client.table("laptop_families")
        .select("id")
        .eq("brand_id", brand[0]["id"])
        .ilike("family_name", payload["family"].strip())
        .limit(1)
    )
    if family:
        family_id = family[0]["id"]
    else:
        family = _data(
            client.table("laptop_families")
            .insert(
                {
                    "brand_id": brand[0]["id"],
                    "family_name": payload["family"].strip(),
                    "slug": slugify(payload["family"]),
                }
            )
            .select("id")
        )
        family_id = family[0]["id"]
    model_slug = slugify(payload["model_name"])
    model = _data(
        client.table("laptop_models")
        .select("id")
        .eq("family_id", family_id)
        .eq("slug", model_slug)
        .limit(1)
    )
    if model:
        model_id = model[0]["id"]
    else:
        model = _data(
            client.table("laptop_models")
            .insert(
                {
                    "family_id": family_id,
                    "model_name": payload["model_name"].strip(),
                    "slug": model_slug,
                }
            )
            .select("id")
        )
        model_id = model[0]["id"]
    fields = {
        "model_id": model_id,
        "published": False,
        **{
            key: payload.get(key)
            for key in (
            "machine_type",
            "product_number",
            "region",
            "release_year",
            "configuration_label",
            "configuration_notes",
            )
        },
    }
    updated = _data(
        client.table("model_variants").update(fields).eq("id", variant_id).select("*")
    )[0]
    client.table("hardware_specs").update(
        {"published": False, "verification_status": "UNREVIEWED"}
    ).eq("model_variant_id", variant_id).execute()
    client.table("hardware_slots").update(
        {"published": False, "verification_status": "UNREVIEWED"}
    ).eq("model_variant_id", variant_id).execute()
    client.table("compatibility_rules").update(
        {"published": False, "verification_status": "UNREVIEWED", "reviewer_id": None, "reviewed_at": None}
    ).eq("model_variant_id", variant_id).execute()
    return updated


def delete_variant(variant_id: int) -> bool:
    client = get_client()
    exists = _data(client.table("model_variants").select("id").eq("id", variant_id).limit(1))
    if not exists:
        return False
    rules = _data(
        client.table("compatibility_rules")
        .select("id")
        .eq("model_variant_id", variant_id)
    )
    if rules:
        client.table("compatibility_evidence").delete().in_(
            "compatibility_rule_id", [rule["id"] for rule in rules]
        ).execute()
    claims = _data(
        client.table("evidence_claims")
        .select("id")
        .eq("model_variant_id", variant_id)
    )
    if claims:
        client.table("compatibility_evidence").delete().in_(
            "evidence_claim_id", [claim["id"] for claim in claims]
        ).execute()
    client.table("model_variants").delete().eq("id", variant_id).execute()
    return True


def list_variant_specs(variant_id: int) -> list[dict]:
    return _data(
        get_client()
        .table("hardware_specs")
        .select("*")
        .eq("model_variant_id", variant_id)
        .order("component_category")
    )


def create_spec(payload: dict) -> dict:
    spec = {**payload, "published": False, "verification_status": "UNREVIEWED"}
    client = get_client()
    row = _data(client.table("hardware_specs").insert(spec).select("*"))[0]
    if payload.get("source_id"):
        client.table("model_variant_sources").upsert(
            {
                "model_variant_id": payload["model_variant_id"],
                "source_id": payload["source_id"],
            },
            on_conflict="model_variant_id,source_id",
        ).execute()
    return row


def update_spec(spec_id: int, payload: dict) -> dict | None:
    payload = {
        **payload,
        "published": False,
        "verification_status": "UNREVIEWED",
    }
    client = get_client()
    rows = _data(
        client.table("hardware_specs")
        .update(payload)
        .eq("id", spec_id)
        .select("*")
    )
    if rows and payload.get("source_id"):
        client.table("model_variant_sources").upsert(
            {
                "model_variant_id": payload["model_variant_id"],
                "source_id": payload["source_id"],
            },
            on_conflict="model_variant_id,source_id",
        ).execute()
    return rows[0] if rows else None


def delete_spec(spec_id: int) -> bool:
    exists = _data(get_client().table("hardware_specs").select("id").eq("id", spec_id).limit(1))
    if not exists:
        return False
    get_client().table("hardware_specs").delete().eq("id", spec_id).execute()
    return True


def authenticate_admin_token(access_token: str) -> dict | None:
    try:
        user_response = get_client().auth.get_user(access_token)
    except Exception:
        return None
    user = user_response.user
    if user is None:
        return None
    app_metadata = user.app_metadata or {}
    role = app_metadata.get("role")
    if role not in {"admin", "reviewer", "editor"}:
        return None
    return {"id": str(user.id), "username": user.email or str(user.id), "role": role}


def authenticate_workspace_user(access_token: str) -> dict | None:
    try:
        user_response = get_client().auth.get_user(access_token)
    except AuthApiError as exc:
        if exc.status in {400, 401, 403}:
            return None
        raise
    user = user_response.user
    if user is None:
        return None
    return {
        "user_id": str(user.id),
        "email": user.email or "",
    }
