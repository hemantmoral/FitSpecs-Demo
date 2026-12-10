import os
import sys
import json
import io
from uuid import uuid4
from unittest.mock import Mock, patch
import time

from PIL import Image
import pytest
from supabase_auth.errors import AuthApiError

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from fastapi.testclient import TestClient
from app.main import (
    app,
    _admin_auth_windows,
    _rate_windows,
    _report_submission_windows,
    _workspace_auth_windows,
    _validate_runtime_configuration,
)
from app.database import get_connection
from app import supabase_store


client = TestClient(app)


@pytest.fixture(autouse=True)
def clear_rate_limit_state():
    for limiter in (
        _admin_auth_windows,
        _rate_windows,
        _report_submission_windows,
        _workspace_auth_windows,
    ):
        limiter.clear()
    yield
    for limiter in (
        _admin_auth_windows,
        _rate_windows,
        _report_submission_windows,
        _workspace_auth_windows,
    ):
        limiter.clear()


def test_health():
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"


def test_rate_limit_returns_json_429_and_retry_after():
    _rate_windows.clear()
    _rate_windows["testclient"].extend([time.monotonic()] * 120)
    try:
        response = client.get("/api/health")
        assert response.status_code == 429
        assert response.json() == {"detail": "Rate limit exceeded"}
        assert int(response.headers["retry-after"]) > 0
        assert response.headers["x-content-type-options"] == "nosniff"
    finally:
        _rate_windows.clear()


def test_admin_authentication_failures_are_rate_limited_and_reset_on_success():
    _admin_auth_windows.clear()
    _rate_windows.clear()
    try:
        for _ in range(9):
            assert client.get("/api/admin/stats", auth=("admin", "incorrect")).status_code == 401
        assert client.get("/api/admin/stats", auth=("admin", "change-me")).status_code == 200
        assert not _admin_auth_windows["testclient"]

        for _ in range(10):
            assert client.get("/api/admin/stats", auth=("admin", "incorrect")).status_code == 401
        limited = client.get("/api/admin/stats", auth=("admin", "incorrect"))
        assert limited.status_code == 429
        assert int(limited.headers["retry-after"]) > 0
    finally:
        _admin_auth_windows.clear()
        _rate_windows.clear()


def test_production_configuration_requires_explicit_secrets_and_origins(monkeypatch):
    monkeypatch.setenv("FITSPECS_ENV", "production")
    monkeypatch.setenv("ADMIN_USERNAME", "admin")
    monkeypatch.setenv("ADMIN_PASSWORD", "change-me")
    monkeypatch.setenv("ADMIN_PASSWORD_SALT", "replace-me-with-a-random-salt")
    monkeypatch.setenv("CORS_ORIGINS", "*")
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    with pytest.raises(RuntimeError, match="ADMIN_USERNAME"):
        _validate_runtime_configuration()

    monkeypatch.setenv("ADMIN_USERNAME", "fitspecs-operator")
    monkeypatch.setenv("ADMIN_PASSWORD", "local-test-password-2026")
    monkeypatch.setenv("ADMIN_PASSWORD_SALT", "a" * 48)
    for origin in (
        "http://fitspecs.example",
        "https://localhost:3000",
        "https://fitspecs.example/app",
    ):
        monkeypatch.setenv("CORS_ORIGINS", origin)
        with pytest.raises(RuntimeError, match="HTTPS CORS_ORIGINS"):
            _validate_runtime_configuration()

    monkeypatch.setenv("CORS_ORIGINS", "https://fitspecs.example")
    _validate_runtime_configuration()


def test_imports_enforce_size_and_roll_back_invalid_batches():
    auth = ("admin", "change-me")
    too_large = b"x" * (10 * 1024 * 1024 + 1)
    for extension, endpoint in (
        ("csv", "/api/admin/import/csv"),
        ("json", "/api/admin/import/json"),
    ):
        response = client.post(
            endpoint,
            files={"file": (f"oversized.{extension}", too_large, "application/octet-stream")},
            auth=auth,
        )
        assert response.status_code == 413

    invalid_json = client.post(
        "/api/admin/import/json",
        files={"file": ("invalid.json", b"{not-json", "application/json")},
        auth=auth,
    )
    assert invalid_json.status_code == 400

    suffix = uuid4().hex
    csv_family = f"CSV Rollback {suffix}"
    csv_content = (
        "brand,family,model_name\n"
        f"Lenovo,{csv_family},Temporary CSV model\n"
        f"Lenovo,{csv_family},\n"
    ).encode()
    invalid_csv = client.post(
        "/api/admin/import/csv",
        files={"file": ("invalid.csv", csv_content, "text/csv")},
        auth=auth,
    )
    assert invalid_csv.status_code == 422

    json_family = f"JSON Rollback {suffix}"
    invalid_json_rows = client.post(
        "/api/admin/import/json",
        files={
            "file": (
                "invalid-rows.json",
                json.dumps(
                    [
                        {"brand": "Lenovo", "family": json_family, "model_name": "Temporary JSON model"},
                        "not an object",
                    ]
                ).encode(),
                "application/json",
            )
        },
        auth=auth,
    )
    assert invalid_json_rows.status_code == 422

    with get_connection() as conn:
        assert conn.execute(
            "SELECT id FROM laptop_families WHERE family_name=?", (csv_family,)
        ).fetchone() is None
        assert conn.execute(
            "SELECT id FROM laptop_families WHERE family_name=?", (json_family,)
        ).fetchone() is None


def test_workspace_accounts_and_shop_scoped_records():
    suffix = uuid4().hex
    accounts = [
        {
            "email": f"workspace-{suffix}-{index}@example.test",
            "password": "valid-test-password-123",
            "display_name": f"Technician {index}",
            "shop_name": f"Test Repair Shop {suffix}-{index}",
        }
        for index in (1, 2)
    ]
    registrations = []
    try:
        for account in accounts:
            response = client.post("/api/workspace/register", json=account)
            assert response.status_code == 200
            registrations.append(response.json())

        first_token = registrations[0]["access_token"]
        second_token = registrations[1]["access_token"]
        first_auth = {"Authorization": f"Bearer {first_token}"}
        second_auth = {"Authorization": f"Bearer {second_token}"}

        first_dashboard = client.get("/api/workspace/dashboard", headers=first_auth)
        assert first_dashboard.status_code == 200
        assert first_dashboard.json()["member"]["email"] == accounts[0]["email"]
        assert first_dashboard.json()["stats"]["saved_searches"] == 0

        saved = client.post(
            "/api/workspace/saved-searches",
            headers=first_auth,
            json={"query": "ThinkPad T480", "brand": "Lenovo", "component_category": "Battery"},
        )
        assert saved.status_code == 200
        note = client.post(
            "/api/workspace/notes",
            headers=first_auth,
            json={"target_type": "GENERAL", "note": "Check the connector before ordering."},
        )
        assert note.status_code == 200

        second_dashboard = client.get("/api/workspace/dashboard", headers=second_auth).json()
        assert second_dashboard["saved_searches"] == []
        assert second_dashboard["notes"] == []
        assert client.delete(
            f"/api/workspace/saved-searches/{saved.json()['id']}",
            headers=second_auth,
        ).status_code == 404

        profile = client.patch(
            "/api/workspace/me",
            headers=first_auth,
            json={"display_name": "Updated Technician", "shop_name": "Updated Repair Shop"},
        )
        assert profile.status_code == 200
        assert profile.json()["display_name"] == "Updated Technician"

        assert client.post("/api/workspace/logout", headers=first_auth).status_code == 200
        assert client.get("/api/workspace/dashboard", headers=first_auth).status_code == 401
        assert client.get(
            "/api/workspace/dashboard",
            headers={"Authorization": "Bearer invalid-session-token"},
        ).status_code == 401
    finally:
        user_ids = [entry["member"]["user_id"] for entry in registrations]
        if user_ids:
            placeholders = ",".join("?" for _ in user_ids)
            with get_connection() as conn:
                shop_ids = [
                    row["shop_id"]
                    for row in conn.execute(
                        f"SELECT DISTINCT shop_id FROM repair_shop_members WHERE user_id IN ({placeholders})",
                        user_ids,
                    ).fetchall()
                ]
                conn.execute(
                    f"DELETE FROM repair_shop_members WHERE user_id IN ({placeholders})",
                    user_ids,
                )
                if shop_ids:
                    shop_placeholders = ",".join("?" for _ in shop_ids)
                    conn.execute(
                        f"DELETE FROM repair_shop_accounts WHERE id IN ({shop_placeholders})",
                        shop_ids,
                    )


def test_workspace_technician_invitation_lifecycle_and_permissions():
    suffix = uuid4().hex
    accounts = [
        {
            "email": f"owner-{suffix}-{index}@example.test",
            "password": "valid-test-password-123",
            "display_name": f"Owner {index}",
            "shop_name": f"Invitation Test Shop {suffix}-{index}",
        }
        for index in (1, 2)
    ]
    registrations = []
    try:
        for account in accounts:
            response = client.post("/api/workspace/register", json=account)
            assert response.status_code == 200
            registrations.append(response.json())
        first_owner_token = registrations[0]["access_token"]
        second_owner_token = registrations[1]["access_token"]
        first_owner_headers = {"Authorization": f"Bearer {first_owner_token}"}
        second_owner_headers = {"Authorization": f"Bearer {second_owner_token}"}

        invite_payload = {"email": f"tech-{suffix}@example.test"}
        first_invite = client.post(
            "/api/workspace/invitations",
            headers=first_owner_headers,
            json=invite_payload,
        )
        assert first_invite.status_code == 200
        invitation_link_data = first_invite.json()
        assert invitation_link_data["role"] == "TECHNICIAN"
        assert len(invitation_link_data["invitation_token"]) >= 32
        assert client.get("/api/workspace/dashboard", headers=first_owner_headers).json()["invitations"]

        replacement_invite = client.post(
            "/api/workspace/invitations",
            headers=first_owner_headers,
            json=invite_payload,
        )
        assert replacement_invite.status_code == 200
        assert client.post(
            "/api/workspace/invitations/lookup",
            json={"token": invitation_link_data["invitation_token"]},
        ).status_code == 404
        token = replacement_invite.json()["invitation_token"]
        lookup = client.post("/api/workspace/invitations/lookup", json={"token": token})
        assert lookup.status_code == 200
        assert lookup.json()["email"] == invite_payload["email"]
        assert lookup.json()["shop_name"] == accounts[0]["shop_name"]

        incomplete = client.post(
            "/api/workspace/invitations/accept",
            json={"token": token, "display_name": "Invited technician"},
        )
        assert incomplete.status_code == 422
        accepted = client.post(
            "/api/workspace/invitations/accept",
            json={
                "token": token,
                "display_name": "Invited technician",
                "password": "valid-technician-password-123",
            },
        )
        assert accepted.status_code == 200
        technician = accepted.json()["member"]
        assert technician["role"] == "TECHNICIAN"
        assert technician["shop_id"] == registrations[0]["member"]["shop_id"]
        technician_headers = {"Authorization": f"Bearer {accepted.json()['access_token']}"}
        assert client.post(
            "/api/workspace/invitations",
            headers=technician_headers,
            json={"email": f"other-{suffix}@example.test"},
        ).status_code == 403
        assert client.post(
            "/api/workspace/invitations/accept",
            json={
                "token": token,
                "display_name": "Duplicate technician",
                "password": "valid-technician-password-123",
            },
        ).status_code == 404

        pending = client.post(
            "/api/workspace/invitations",
            headers=first_owner_headers,
            json={"email": f"pending-{suffix}@example.test"},
        ).json()
        pending_id = pending["id"]
        assert client.delete(
            f"/api/workspace/invitations/{pending_id}",
            headers=second_owner_headers,
        ).status_code == 404
        assert client.delete(
            f"/api/workspace/invitations/{pending_id}",
            headers=first_owner_headers,
        ).status_code == 200
        assert client.post(
            "/api/workspace/invitations/lookup",
            json={"token": pending["invitation_token"]},
        ).status_code == 404
        dashboard = client.get("/api/workspace/dashboard", headers=first_owner_headers).json()
        assert dashboard["stats"]["pending_invitations"] == 0
        assert dashboard["invitations"] == []
    finally:
        user_ids = [entry["member"]["user_id"] for entry in registrations]
        if user_ids:
            placeholders = ",".join("?" for _ in user_ids)
            with get_connection() as conn:
                shop_ids = [
                    row["shop_id"]
                    for row in conn.execute(
                        f"SELECT DISTINCT shop_id FROM repair_shop_members WHERE user_id IN ({placeholders})",
                        user_ids,
                    ).fetchall()
                ]
                conn.execute(
                    f"DELETE FROM repair_shop_members WHERE user_id IN ({placeholders})",
                    user_ids,
                )
                if shop_ids:
                    shop_placeholders = ",".join("?" for _ in shop_ids)
                    conn.execute(
                        f"DELETE FROM repair_shop_accounts WHERE id IN ({shop_placeholders})",
                        shop_ids,
                    )


def test_invalid_supabase_workspace_token_is_unauthenticated():
    client_mock = Mock()
    client_mock.auth.get_user.side_effect = AuthApiError("Invalid token", 401, None)
    with patch.object(supabase_store, "get_client", return_value=client_mock):
        assert supabase_store.authenticate_workspace_user("invalid-token") is None

    client_mock.auth.get_user.side_effect = AuthApiError("Service unavailable", 503, None)
    with patch.object(supabase_store, "get_client", return_value=client_mock):
        with pytest.raises(AuthApiError):
            supabase_store.authenticate_workspace_user("token")


def test_laptop_search():
    response = client.get("/api/laptops/search", params={"q": "T480"})
    assert response.status_code == 200
    assert any(row["model_name"] == "ThinkPad T480" for row in response.json())

def test_public_laptop_list_filters_brand():
    response = client.get("/api/laptops", params={"brand": "Lenovo"})
    assert response.status_code == 200
    data = response.json()
    assert data["items"]
    assert all(row["brand"] == "Lenovo" for row in data["items"])

    empty = client.get("/api/laptops", params={"brand": "No such brand"}).json()
    assert empty == {"items": [], "total": 0}


def test_detail_and_source_attribution():
    response = client.get("/api/laptops/1")
    assert response.status_code == 200
    data = response.json()
    assert data["laptop"]["brand"] == "Lenovo"
    assert data["sources"]


def test_unknown_without_evidence_is_not_verified():
    response = client.get("/api/laptops/1/compatibility")
    assert response.status_code == 200
    for rule in response.json():
        assert rule["status"] != "VERIFIED"


def test_admin_requires_authentication():
    response = client.post(
        "/api/admin/laptops",
        json={
            "brand": "Lenovo",
            "family": "ThinkPad T Series",
            "model_name": "ThinkPad Test",
        },
    )
    assert response.status_code == 401

def test_configurations_publish_separately_and_updates_unpublish():
    auth = ("admin", "change-me")
    created_ids = []
    try:
        for label in ("Test 8 GB", "Test 16 GB"):
            response = client.post(
                "/api/admin/laptops",
                json={
                    "brand": "Lenovo",
                    "family": "ThinkPad T Series",
                    "model_name": "ThinkPad Test Multi-Config",
                    "configuration_label": label,
                },
                auth=auth,
            )
            assert response.status_code == 200
            created_ids.append(response.json()["id"])

        assert client.post(
            f"/api/admin/laptops/{created_ids[0]}/publish", auth=auth
        ).status_code == 422

        spec = client.post(
            "/api/admin/specifications",
            json={
                "model_variant_id": created_ids[0],
                "component_category": "Test",
                "field_name": "Test-only property",
                "field_value": "Test value",
                "source_id": 1,
                "page_number": 1,
                "supporting_excerpt": "Test-only citation",
            },
            auth=auth,
        )
        assert spec.status_code == 200
        assert client.post(
            f"/api/admin/laptops/{created_ids[0]}/publish", auth=auth
        ).status_code == 200

        public_rows = client.get(
            "/api/laptops/search", params={"q": "ThinkPad Test Multi-Config"}
        ).json()
        assert [row["configuration_label"] for row in public_rows] == ["Test 8 GB"]

        update = client.put(
            f"/api/admin/laptops/{created_ids[0]}",
            json={
                "brand": "Lenovo",
                "family": "ThinkPad T Series",
                "model_name": "ThinkPad Test Renamed",
                "configuration_label": "Test 8 GB",
            },
            auth=auth,
        )
        assert update.status_code == 200
        assert update.json()["published"] is False
        sibling = client.get(
            f"/api/admin/laptops", auth=auth
        ).json()
        sibling_record = next(row for row in sibling if row["id"] == created_ids[1])
        assert sibling_record["model_name"] == "ThinkPad Test Multi-Config"
    finally:
        for variant_id in created_ids:
            client.delete(f"/api/admin/laptops/{variant_id}", auth=auth)

def test_specification_cannot_publish_without_approved_matching_evidence():
    auth = ("admin", "change-me")
    response = client.post(
        "/api/admin/specifications",
        json={
            "model_variant_id": 1,
            "component_category": "Test",
            "field_name": "Unverified test property",
            "field_value": "Unverified test value",
            "source_id": 1,
            "page_number": 1,
            "supporting_excerpt": "Unapproved test excerpt",
        },
        auth=auth,
    )
    assert response.status_code == 200
    spec_id = response.json()["id"]
    try:
        publication = client.post(
            f"/api/admin/specifications/{spec_id}/publish", auth=auth
        )
        assert publication.status_code == 422
        public_detail = client.get("/api/laptops/1").json()
        assert not any(row["id"] == spec_id for row in public_detail["hardware_specs"])
    finally:
        client.delete(f"/api/admin/specifications/{spec_id}", auth=auth)

def test_all_compatibility_statuses_are_accepted_but_verified_requires_approval():
    auth = ("admin", "change-me")
    created = client.post(
        "/api/admin/laptops",
        json={
            "brand": "Lenovo",
            "family": "ThinkPad T Series",
            "model_name": "ThinkPad Status Test",
            "configuration_label": "Status test configuration",
        },
        auth=auth,
    )
    assert created.status_code == 200
    variant_id = created.json()["id"]
    try:
        for status in ("CONDITIONAL", "UNSUPPORTED", "UNKNOWN"):
            response = client.post(
                "/api/admin/compatibility",
                json={
                    "model_variant_id": variant_id,
                    "component_category": "Test",
                    "status": status,
                    "explanation": "Test-only unpublished claim",
                    "source_id": 1,
                    "document_name": "Test source",
                    "page_number": 1,
                    "supporting_excerpt": "Test-only excerpt",
                },
                auth=auth,
            )
            assert response.status_code == 200

        verified = client.post(
            "/api/admin/compatibility",
            json={
                "model_variant_id": variant_id,
                "component_category": "Test",
                "status": "VERIFIED",
                "explanation": "Must remain unpublished",
                "source_id": 1,
                "document_name": "Test source",
                "page_number": 1,
                "supporting_excerpt": "Test-only excerpt",
            },
            auth=auth,
        )
        assert verified.status_code == 422
    finally:
        client.delete(f"/api/admin/laptops/{variant_id}", auth=auth)


def test_evidence_claim_requires_excerpt():
    response = client.post(
        "/api/admin/evidence",
        json={
            "source_id": 1,
            "model_variant_id": 1,
            "field_name": "RAM",
            "quoted_excerpt": "",
        },
        auth=("admin", "change-me"),
    )
    assert response.status_code == 422


def test_admin_stats_are_available():
    response = client.get("/api/admin/stats", auth=("admin", "change-me"))
    assert response.status_code == 200
    assert "pending_reviews" in response.json()
    assert "pending_repair_reports" in response.json()


def _repair_report_for_laptop(laptop: dict) -> dict:
    return {
        "brand": laptop["brand"],
        "family": laptop["family_name"],
        "exact_model": laptop["model_name"],
        "machine_type": laptop.get("machine_type"),
        "product_number": laptop.get("product_number"),
        "original_part_number": "TEST-ORIGINAL-480",
        "replacement_part_number": "TEST-REPLACEMENT-480",
        "component_category": "Test battery",
        "installation_outcome": "SUCCESSFUL_INSTALLATION",
        "physically_fitted": True,
        "functioned_correctly": True,
        "modifications_required": None,
        "notes": "Synthetic report used only by automated tests.",
    }


def _test_jpeg() -> bytes:
    image = Image.new("RGB", (4, 4), color=(20, 90, 160))
    output = io.BytesIO()
    image.save(output, format="JPEG")
    image.close()
    return output.getvalue()


def test_repair_report_is_private_until_approved_and_admin_actions_are_audited(
    tmp_path, monkeypatch
):
    _report_submission_windows.clear()
    monkeypatch.setenv("REPAIR_REPORT_STORAGE_PATH", str(tmp_path))
    laptop = client.get("/api/laptops/1").json()["laptop"]
    report = _repair_report_for_laptop(laptop)
    photo_content = _test_jpeg()
    submitted = client.post(
        "/api/repair-reports",
        data={"report": json.dumps(report)},
        files=[("photos", ("installation.jpg", photo_content, "image/jpeg"))],
    )
    assert submitted.status_code == 200
    report_id = submitted.json()["id"]
    assert submitted.json()["review_status"] == "PENDING_REVIEW"
    assert client.get("/api/admin/repair-reports").status_code == 401

    pending = client.get(
        "/api/admin/repair-reports",
        params={"status": "PENDING_REVIEW"},
        auth=("admin", "change-me"),
    )
    assert pending.status_code == 200
    record = next(row for row in pending.json() if row["id"] == report_id)
    photo_id = record["photos"][0]["id"]
    assert record["review_status"] == "PENDING_REVIEW"
    assert client.get(
        f"/api/admin/repair-reports/{report_id}/photos/{photo_id}"
    ).status_code == 401
    photo = client.get(
        f"/api/admin/repair-reports/{report_id}/photos/{photo_id}",
        auth=("admin", "change-me"),
    )
    assert photo.status_code == 200
    assert photo.content == photo_content
    assert photo.headers["cache-control"] == "private, no-store"

    before_review = client.get("/api/laptops/1").json()["repair_evidence"]
    assert not any(
        item["replacement_part_number"] == report["replacement_part_number"]
        for item in before_review
    )
    approved = client.post(
        f"/api/admin/repair-reports/{report_id}/review",
        json={"decision": "APPROVED", "notes": "Checked synthetic test report."},
        auth=("admin", "change-me"),
    )
    assert approved.status_code == 200
    public_items = client.get("/api/laptops/1").json()["repair_evidence"]
    public_report = next(
        item for item in public_items
        if item["replacement_part_number"] == report["replacement_part_number"]
    )
    assert public_report["report_count"] == 1
    assert public_report["successful_reports"] == 1
    assert "not proof of universal compatibility" in public_report["evidence_limitations"]
    assert "notes" not in public_report

    edit = client.put(
        f"/api/admin/repair-reports/{report_id}",
        json={**report, "notes": "Edited test note."},
        auth=("admin", "change-me"),
    )
    assert edit.status_code == 200
    assert edit.json()["review_status"] == "PENDING_REVIEW"
    assert not any(
        item["replacement_part_number"] == report["replacement_part_number"]
        for item in client.get("/api/laptops/1").json()["repair_evidence"]
    )
    audit = client.get(
        f"/api/admin/repair-reports/{report_id}/audit",
        auth=("admin", "change-me"),
    )
    assert audit.status_code == 200
    assert [entry["action"] for entry in audit.json()] == ["EDITED", "APPROVED"]
    assert audit.json()[0]["before_record"]["review_status"] == "APPROVED"
    assert audit.json()[0]["after_record"]["review_status"] == "PENDING_REVIEW"

    with get_connection() as conn:
        conn.execute("DELETE FROM repair_outcome_reports WHERE id=?", (report_id,))


def test_repair_report_rejects_inconsistent_outcomes_and_invalid_photos():
    _report_submission_windows.clear()
    laptop = client.get("/api/laptops/1").json()["laptop"]
    invalid_outcome = _repair_report_for_laptop(laptop)
    invalid_outcome["installation_outcome"] = "DID_NOT_FIT"
    response = client.post(
        "/api/repair-reports",
        data={"report": json.dumps(invalid_outcome)},
    )
    assert response.status_code == 422

    valid_report = _repair_report_for_laptop(laptop)
    response = client.post(
        "/api/repair-reports",
        data={"report": json.dumps(valid_report)},
        files=[("photos", ("fake.jpg", b"\xff\xd8\xffnot-a-valid-image", "image/jpeg"))],
    )
    assert response.status_code == 400
    assert "matching extension" in response.json()["detail"]


def test_repair_report_can_be_flagged_then_rejected_without_publication():
    _report_submission_windows.clear()
    laptop = client.get("/api/laptops/1").json()["laptop"]
    report = _repair_report_for_laptop(laptop)
    report["installation_outcome"] = "NOT_YET_TESTED"
    report["physically_fitted"] = None
    report["functioned_correctly"] = None
    submitted = client.post(
        "/api/repair-reports",
        data={"report": json.dumps(report)},
    )
    assert submitted.status_code == 200
    report_id = submitted.json()["id"]
    auth = ("admin", "change-me")

    flagged = client.post(
        f"/api/admin/repair-reports/{report_id}/review",
        json={"decision": "NEEDS_EVIDENCE", "notes": "Need installation details."},
        auth=auth,
    )
    assert flagged.status_code == 200
    pending = client.get(
        "/api/admin/repair-reports",
        params={"status": "NEEDS_EVIDENCE"},
        auth=auth,
    )
    assert any(item["id"] == report_id for item in pending.json())

    rejected = client.post(
        f"/api/admin/repair-reports/{report_id}/review",
        json={"decision": "REJECTED", "notes": "Insufficient evidence."},
        auth=auth,
    )
    assert rejected.status_code == 200
    assert rejected.json()["review_status"] == "REJECTED"
    assert not any(
        item["replacement_part_number"] == report["replacement_part_number"]
        for item in client.get("/api/laptops/1").json()["repair_evidence"]
    )
    audit = client.get(
        f"/api/admin/repair-reports/{report_id}/audit",
        auth=auth,
    )
    assert [entry["action"] for entry in audit.json()] == ["REJECTED", "NEEDS_EVIDENCE"]
    with get_connection() as conn:
        conn.execute("DELETE FROM repair_outcome_reports WHERE id=?", (report_id,))


def test_lenovo_connector_discovery():
    response = client.get(
        "/api/admin/connectors/lenovo/models",
        auth=("admin", "change-me"),
    )
    assert response.status_code == 200
    assert "ThinkPad T480" in response.json()["models"]


def _create_reviewed_component(name: str, part_number: str, interface: str) -> tuple[int, list[int]]:
    auth = ("admin", "change-me")
    response = client.post(
        "/api/admin/components",
        json={
            "category": "Test component",
            "name": name,
            "manufacturer": None,
            "part_numbers": [{"part_number": part_number, "identifier_type": "MPN"}],
            "interface": interface,
            "physical_specifications": {},
        },
        auth=auth,
    )
    assert response.status_code == 200
    component_id = response.json()["id"]
    claim_ids = []
    for field_name, value in (("part_number", part_number), ("interface", interface)):
        evidence = client.post(
            "/api/admin/evidence",
            json={
                "source_id": 1,
                "component_id": component_id,
                "component_category": "Test component",
                "field_name": field_name,
                "extracted_value": value,
                "page_number": 1,
                "quoted_excerpt": f"Test source excerpt for {field_name}: {value}.",
                "extraction_origin": "MANUAL",
                "evidence_type": "MANUFACTURER_DOCUMENTATION",
            },
            auth=auth,
        )
        assert evidence.status_code == 200
        claim_id = evidence.json()["id"]
        claim_ids.append(claim_id)
        approved = client.post(
            f"/api/admin/reviews/{claim_id}/approve",
            json={
                "reviewer": "test-admin",
                "decision": "APPROVED",
                "notes": "Synthetic test evidence",
            },
            auth=auth,
        )
        assert approved.status_code == 200
    published = client.post(f"/api/admin/components/{component_id}/publish", auth=auth)
    assert published.status_code == 200
    return component_id, claim_ids


def _cleanup_test_components(components: list[int], claims: list[int]) -> None:
    with get_connection() as conn:
        for claim_id in claims:
            conn.execute(
                "DELETE FROM verification_reviews WHERE evidence_claim_id=?",
                (claim_id,),
            )
            conn.execute("DELETE FROM evidence_claims WHERE id=?", (claim_id,))
        for component_id in components:
            conn.execute("DELETE FROM components WHERE id=?", (component_id,))


def test_component_admin_requires_auth_and_drafts_are_not_searchable():
    payload = {
        "category": "Test component",
        "name": "Private test component",
        "part_numbers": [{"part_number": "TEST-PRIVATE-001", "identifier_type": "MPN"}],
        "physical_specifications": {},
    }
    assert client.post("/api/admin/components", json=payload).status_code == 401
    created = client.post(
        "/api/admin/components",
        json=payload,
        auth=("admin", "change-me"),
    )
    assert created.status_code == 200
    component_id = created.json()["id"]
    try:
        assert client.get(
            "/api/components/search", params={"q": "TEST-PRIVATE-001"}
        ).json() == []
        assert client.post(
            f"/api/admin/components/{component_id}/publish",
            auth=("admin", "change-me"),
        ).status_code == 422
    finally:
        _cleanup_test_components([component_id], [])


def test_part_number_search_and_comparison_use_approved_cited_evidence():
    component_ids: list[int] = []
    claim_ids: list[int] = []
    try:
        for name, part_number, interface in (
            ("Synthetic comparison A", "TEST-COMPARE-A", "Interface A"),
            ("Synthetic comparison B", "TEST-COMPARE-B", "Interface B"),
        ):
            component_id, claims = _create_reviewed_component(name, part_number, interface)
            component_ids.append(component_id)
            claim_ids.extend(claims)

        search = client.get(
            "/api/components/search", params={"q": "TEST-COMPARE-A"}
        )
        assert search.status_code == 200
        assert [row["id"] for row in search.json()] == [component_ids[0]]

        response = client.post(
            "/api/components/compare",
            json={"component_ids": component_ids},
        )
        assert response.status_code == 200
        comparison = response.json()
        interface = next(field for field in comparison["fields"] if field["key"] == "interface")
        assert interface["state"] == "different"
        assert [value["value"] for value in interface["values"]] == ["Interface A", "Interface B"]
        assert all(value["evidence"][0]["source"]["source_url"].startswith("https://") for value in interface["values"])
        manufacturer = next(field for field in comparison["fields"] if field["key"] == "manufacturer")
        assert manufacturer["state"] == "incomplete"
        assert all(value["state"] == "missing" for value in manufacturer["values"])

        conflict = client.post(
            "/api/admin/evidence",
            json={
                "source_id": 1,
                "component_id": component_ids[0],
                "component_category": "Test component",
                "field_name": "interface",
                "extracted_value": "Conflicting interface",
                "page_number": 2,
                "quoted_excerpt": "Synthetic conflicting evidence excerpt.",
            },
            auth=("admin", "change-me"),
        )
        assert conflict.status_code == 200
        conflict_id = conflict.json()["id"]
        claim_ids.append(conflict_id)
        flagged = client.post(
            f"/api/admin/reviews/{conflict_id}/conflict",
            json={
                "reviewer": "test-admin",
                "decision": "CONFLICT",
                "notes": "Synthetic conflict test",
            },
            auth=("admin", "change-me"),
        )
        assert flagged.status_code == 200
        conflict_comparison = client.post(
            "/api/components/compare",
            json={"component_ids": component_ids},
        ).json()
        interface = next(field for field in conflict_comparison["fields"] if field["key"] == "interface")
        assert interface["state"] == "conflict"
        assert any(
            evidence["review_status"] == "CONFLICT"
            for value in interface["values"]
            for evidence in value["evidence"]
        )
    finally:
        _cleanup_test_components(component_ids, claim_ids)


def test_component_comparison_rejects_duplicate_ids():
    response = client.post("/api/components/compare", json={"component_ids": [1, 1]})
    assert response.status_code == 422


def _small_png() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (4, 4), color="white").save(buffer, format="PNG")
    return buffer.getvalue()


def test_photo_identification_searches_published_part_numbers_with_citations(monkeypatch):
    component_ids: list[int] = []
    claim_ids: list[int] = []
    component_id, claims = _create_reviewed_component(
        "Synthetic photo identification component",
        "TEST-PHOTO-PART-123",
        "Test interface",
    )
    component_ids.append(component_id)
    claim_ids.extend(claims)
    monkeypatch.setattr(
        "app.main.run_photo_ocr",
        lambda _image: "LENOVO\nP/N TEST-PHOTO-PART-123\nREV 1.2",
    )
    image = _small_png()
    try:
        identified = client.post(
            "/api/components/identify",
            data={"additional_info": "", "component_category": "Test component"},
            files={"file": ("component.png", image, "image/png")},
        )
        assert identified.status_code == 200
        result = identified.json()
        assert result["ocr_status"] == "available"
        assert "TEST-PHOTO-PART-123" in result["extracted"]["part_numbers"]
        assert result["extracted"]["manufacturer"] == "LENOVO"
        assert result["extracted"]["revision_candidates"] == ["REV 1.2"]
        assert result["image_stored"] is False
        possible = next(
            match for match in result["matches"]
            if match["component"]["id"] == component_id
        )
        assert possible["identification_status"] == "POSSIBLE_MATCH"
        assert possible["evidence"]
        assert possible["evidence"][0]["source"]["source_url"].startswith("https://")

        confirmed = client.post(
            "/api/components/identify/search",
            json={
                "part_numbers": ["TEST-PHOTO-PART-123"],
                "component_category": "Test component",
                "visually_confirmed": True,
            },
        )
        assert confirmed.status_code == 200
        exact_match = next(
            match for match in confirmed.json()["matches"]
            if match["component"]["id"] == component_id
        )
        assert exact_match["identification_status"] == "CONFIRMED_CATALOG_PART_NUMBER"
        assert "compatibility" not in exact_match
        assert "VERIFIED" not in exact_match
    finally:
        _cleanup_test_components(component_ids, claim_ids)


def test_photo_identification_handles_missing_or_failed_ocr_and_manual_search(monkeypatch, tmp_path):
    image = _small_png()
    monkeypatch.setenv("TESSERACT_CMD", str(tmp_path / "missing-tesseract.exe"))
    unavailable_result = client.post(
        "/api/components/identify",
        files={"file": ("component.png", image, "image/png")},
    )
    assert unavailable_result.status_code == 200
    assert unavailable_result.json()["ocr_status"] == "unavailable"
    assert unavailable_result.json()["matches"] == []

    def failed(_image):
        from app.main import OCRProcessingError
        raise OCRProcessingError("Synthetic OCR failure")

    monkeypatch.setattr("app.main.run_photo_ocr", failed)
    failed_result = client.post(
        "/api/components/identify",
        files={"file": ("component.png", image, "image/png")},
    )
    assert failed_result.status_code == 200
    assert failed_result.json()["ocr_status"] == "failed"
    assert "manually" in failed_result.json()["ocr_message"]


def test_photo_identification_validates_type_and_size():
    unsupported = client.post(
        "/api/components/identify",
        files={"file": ("component.gif", b"GIF89a", "image/gif")},
    )
    assert unsupported.status_code == 400

    oversized = client.post(
        "/api/components/identify",
        files={"file": ("component.jpg", b"x" * (5 * 1024 * 1024 + 1), "image/jpeg")},
    )
    assert oversized.status_code == 413


def test_ocr_candidate_extraction_is_bounded_and_deduplicated():
    from app.photo_identification import extract_visible_candidates

    text = "\n".join(f"PN TEST-PART-{number:02d}" for number in range(12))
    result = extract_visible_candidates(text + "\nPN TEST-PART-00")
    assert len(result["part_numbers"]) == 10
    assert len({part.casefold() for part in result["part_numbers"]}) == 10
