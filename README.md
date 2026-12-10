# FitSpecs

FitSpecs is a source-backed laptop hardware compatibility platform. It starts with a Lenovo ThinkPad T480 record and intentionally displays UNKNOWN rather than inventing compatibility.

## Requirements

- Node.js 20+
- Python 3.11+ (Python 3.15 may require newer package builds)

## Start the API

```powershell
cd D:\test\backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
py -m pip install -r requirements.txt
Copy-Item .env.example .env
py -m uvicorn app.main:app --reload --port 8000
```

API documentation: <http://localhost:8000/docs>

## Start the frontend

```powershell
cd D:\test\frontend
npm.cmd install
npm.cmd run dev
```

Frontend: <http://localhost:3000>

Set `NEXT_PUBLIC_API_URL` if the API is not at `http://localhost:8000`. For Supabase Auth in local frontend development, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `frontend/.env.local`.

## Tests

```powershell
cd D:\test\backend
py -m pytest
```

```powershell
cd D:\test\frontend
npm.cmd run build
```

```powershell
cd D:\test\frontend
npm.cmd run lint
```

## Docker
```powershell
# Configure a production admin username/password/salt and HTTPS CORS_ORIGINS in .env first.
docker compose up --build
```

## Data policy

Compatibility claims are not published without source-backed evidence and a human review decision. Hardware specifications also require matching approved evidence before publication. The initial T480 data links Lenovo's PSREF, Hardware Maintenance Manual and User Guide; no exact configuration or upgrade result is fabricated.

## Implemented platform areas

- Searchable laptop and brand database
- Source-attributed T480 model detail page
- Unknown-safe compatibility status handling
- Protected admin dashboard
- Evidence review and approval queue
- Source-backed component catalog with multiple part numbers and component evidence review
- Part-number search and side-by-side, evidence-cited component comparisons
- PDF upload with type, signature and size validation
- PyMuPDF page extraction
- Lenovo connector and extensible manufacturer connector interface
- Provider-independent AI extraction adapter
- CSV and JSON import/export
- SQLite local fallback and Supabase PostgreSQL support, environment configuration and Docker support
- API health, Swagger documentation, validation and 120 requests/minute API rate limit

PDF file storage and CSV/JSON import currently remain SQLite-only; Supabase-mode requests return an explicit unsupported response rather than silently writing to SQLite. Public laptop export and source/evidence management are database-backed.

## Supabase PostgreSQL setup

SQLite is the local fallback. To use Supabase:

1. Create a Supabase project and open its SQL Editor.
2. Run [`backend/supabase/migrations/202612100001_fitspecs_schema.sql`](./backend/supabase/migrations/202612100001_fitspecs_schema.sql), then [`backend/supabase/migrations/202612100002_component_evidence_comparison.sql`](./backend/supabase/migrations/202612100002_component_evidence_comparison.sql), [`backend/supabase/migrations/202612100003_repair_outcome_reports.sql`](./backend/supabase/migrations/202612100003_repair_outcome_reports.sql), [`backend/supabase/migrations/202612100004_repair_shop_workspace.sql`](./backend/supabase/migrations/202612100004_repair_shop_workspace.sql), and [`backend/supabase/migrations/202612100005_workspace_invitations.sql`](./backend/supabase/migrations/202612100005_workspace_invitations.sql). The first migration creates the normalized schema and a ThinkPad T480 model with an unspecified configuration; later migrations add evidence-backed component comparison, private repair reports, repair-shop workspaces, and owner-managed technician invitations. They do not add inferred laptop specifications or compatibility claims.
3. In Supabase Authentication, create an admin user. Grant its role in the SQL Editor, replacing the email:

   ```sql
   update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
   where email = 'admin@example.com';
   ```

   Supported roles are `admin`, `reviewer`, and `editor`. The `service_role` key bypasses RLS, so keep it server-side.
4. For local API use, set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `backend/.env`. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `frontend/.env.local`. Never put the service-role key in a `NEXT_PUBLIC_` variable or the frontend environment.
5. Restart the API and frontend. Visit `/admin`, sign in with the Supabase user, and check that the T480 appears. Supabase mode is active only when `SUPABASE_URL` is set; if the credentials are incomplete, the API reports a configuration error rather than falling back to SQLite.

For Docker Compose, copy `.env.example` to `.env`, set a non-default `ADMIN_USERNAME`, a strong `ADMIN_PASSWORD`, a random `ADMIN_PASSWORD_SALT` of at least 32 characters, and `CORS_ORIGINS` to the exact HTTPS origin serving the frontend (for example `https://fitspecs.example`, without a path). Production rejects wildcard, localhost, non-HTTPS and path-bearing origins. The service-role key is passed only to the API container; the public URL and anon key are frontend build arguments. `NEXT_PUBLIC_API_URL` must also use the publicly reachable HTTPS API URL in production.

No hosted Supabase project is configured in this workspace, so the migration and hosted Auth/database flow still need to be exercised against your project.

## Component evidence and comparison

The local SQLite database applies numbered migrations from `backend/sqlite_migrations` at API startup. Supabase users must apply the component/evidence migration above after the existing schema migration.

In `/admin`, add a component and one or more part numbers as a draft. Add a source, verify it, and publish its source metadata. Then add an evidence claim for each part number and every populated technical field, using field names such as `part_number`, `interface`, `manufacturer`, or `physical_specifications.weight`. Claims remain pending until a reviewer approves, rejects or flags them as conflicting. Publishing a component is blocked unless its part numbers and populated technical fields match approved claims from published sources and no conflicting claim remains unresolved. Editing a component returns its approved claims to the review queue. Keep the excerpt, source page and evidence type accurate; do not approve unverified or AI-generated information.

The public `/components/compare` page searches published components by name or part number and compares two or more records. It shows matching fields, differences, missing information and flagged or contradictory claims with their citations. Published compatibility statements are shown separately with their conditions and evidence. A specification match alone is not represented as proof of interchangeability. Comparison history tables are present for a later authenticated workspace phase; comparisons are currently not saved.

## Repair outcome reports (Phase 3)

The local SQLite database applies migration `0003_repair_outcome_reports.sql` automatically at API startup. For Supabase, apply migration `202612100003_repair_outcome_reports.sql` after migrations 0001 and 0002. It creates private report, photo metadata and audit tables; an aggregate-only public view; the private Storage bucket; and service-role-only edit/review functions. Keep the Supabase service-role key on the backend.

The public `/repair-reports` form accepts exact laptop and part details plus up to three JPG, PNG or WEBP photos (5 MB each). Reports start as `PENDING_REVIEW`. In `/admin`, reviewers can approve, reject or request more evidence; administrators can edit a report, which returns it to pending review and records the before/after state in the audit history. Private photos can only be retrieved through the authenticated admin API. Only approved reports contribute grouped counts to laptop details, with a clear warning that these counts do not prove universal compatibility. Notes, contributor identity and photos are not included in public output.

For local development, private photos are stored outside the public frontend at `backend/private_uploads/repair_reports`; set `REPAIR_REPORT_STORAGE_PATH` to choose another private location. The public submission limiter is five reports per client IP per hour in each API process; use an edge/API gateway rate limit for multi-worker or production deployments. Hosted Supabase SQL, Auth roles, RPCs and Storage policies still require validation against the configured project.

## Photo-to-part identification (Phase 4)

Visit `/identify` to upload a JPG, JPEG, PNG or WEBP component photo (maximum 5 MB). The API verifies the file format and image dimensions, processes it for that request only, and does not retain it in FitSpecs storage. The result is a search aid only: OCR candidates require manual correction, and image similarity is never used to assert compatibility.

The OCR adapter uses the free, local Tesseract executable through `pytesseract`; no paid or external AI service is needed. Install Tesseract OCR on the backend host and set `TESSERACT_CMD` in `backend/.env` to its executable path when it is not on `PATH` (for example, `C:\Program Files\Tesseract-OCR\tesseract.exe` on Windows). Install Python packages from `backend/requirements.txt` after updating dependencies. Without Tesseract, image preview, manual part-number correction and database search remain available.

Every suggested match links to approved, published part-number evidence where available. A “confirmed catalog part-number match” is shown only when the user explicitly confirms the visible part number and it exactly matches a cited catalog identifier; this still does not establish laptop compatibility or interchangeability. This feature uses existing component records and requires no schema migration.

## Repair-shop workspace (Phase 5)

Open `/workspace` to create a repair-shop owner account or sign in. Local development uses the SQLite workspace migration `0004_repair_shop_workspace.sql`; apply the Supabase workspace migration listed above when using hosted mode. Supabase registration uses Supabase Auth and requires the browser URL/anon key plus the server URL/service-role key. Hosted database/Auth behavior has not been validated against a configured project.

The private dashboard provides shop-scoped saved laptop configurations, saved searches, research history, linked repair submissions, personal notes and account settings. Save a laptop from its detail page, save a compatibility report there, save searches from the homepage, and save photo-identification or comparison research after using those tools. Repair reports submitted while signed in are associated with that shop; anonymous repair submission remains available. Uploaded photo-identification images are not retained, and history stores corrected search details and catalog references rather than images or unverified compatibility claims. Dashboard metrics are counts of the account’s stored records, not invented business statistics.

Local workspace accounts use a hashed password and expiring bearer sessions; keep the API private and use HTTPS in production. Supabase users create one shop workspace on first sign-in. Owner accounts can create a single-use technician invitation bound to an email address, copy its link from the dashboard, and revoke pending invitations. Links expire after seven days. FitSpecs does not send invitation email: share the generated link securely with the intended technician. Its token is stored in the URL fragment so it is not sent in the initial HTTP request or Referer header. On `/workspace/join`, local accounts set a password; Supabase accounts sign up or sign in with the invited email before acceptance. To test locally, create an owner at `/workspace`, issue an invitation, open the link in a private browser window, join with the invited email, and confirm the owner dashboard no longer lists it as pending. Also verify a second use of the link fails.

## Security hardening (Phase 6)

The local SQLite database applies [`0005_workspace_invitations.sql`](./backend/sqlite_migrations/0005_workspace_invitations.sql) automatically at API startup. For hosted PostgreSQL, apply the fifth Supabase migration listed above after the existing workspace migration. Invitation tokens are random, single-use, email-matched, expire after seven days, and are stored only as hashes. Only workspace owners can create or revoke invitations; technicians cannot manage membership. Supabase invitation acceptance is handled by a `service_role`-only function. Hosted Supabase RLS, RPC and Auth behavior still require validation against your configured project.

Production startup requires non-default admin credentials, an explicit strong password salt, HTTPS CORS origins, and complete Supabase server credentials when Supabase mode is enabled. API responses include security headers and rate limits return `429` responses with `Retry-After`; failed admin logins are throttled. Upload reads are size-bounded before processing, imported PDF files use temporary directories, and submitted photos are decoded and format-checked rather than trusted by filename or signature alone. Configure TLS at the reverse proxy and restrict direct access to the API. Rate-limit state is process-local; use an edge/API gateway for shared limits across multiple workers or replicas.

Run backend tests with `py -m pytest` in `backend`, and frontend checks with `npm.cmd run lint` and `npm.cmd run build` in `frontend`. Hosted Supabase migrations and production deployment settings are not exercised by the local test suite.

## Backup and restore

SQLite local:

```powershell
Copy-Item backend\fitspecs.db backend\fitspecs-backup-2026-12-10.db
```

Restore by stopping the API and replacing `fitspecs.db` with the backup.

Supabase PostgreSQL:

```powershell
pg_dump -Fc fitspecs > fitspecs.dump
pg_restore --clean --create -d postgres fitspecs.dump
```

## Security notes

- Change `ADMIN_USERNAME`, `ADMIN_PASSWORD` and `ADMIN_PASSWORD_SALT` before deployment.
- Keep `AI_EXTRACTION_API_KEY` server-side only.
- Review source reuse permissions before ingestion.
- Uploaded PDFs are limited to 25 MB and must begin with a PDF signature.
