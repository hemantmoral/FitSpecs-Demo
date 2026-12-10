CREATE TABLE repair_shop_accounts (
    id INTEGER PRIMARY KEY,
    shop_name TEXT NOT NULL CHECK (length(trim(shop_name)) > 0),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE repair_shop_members (
    user_id TEXT PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES repair_shop_accounts(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
    role TEXT NOT NULL CHECK (role IN ('OWNER', 'TECHNICIAN')),
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX uq_repair_shop_member_email ON repair_shop_members(lower(email));
CREATE INDEX idx_repair_shop_members_shop ON repair_shop_members(shop_id, role);

CREATE TABLE workspace_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES repair_shop_members(user_id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_workspace_sessions_expiry ON workspace_sessions(expires_at);

CREATE TABLE workspace_saved_laptops (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES repair_shop_accounts(id) ON DELETE CASCADE,
    model_variant_id INTEGER NOT NULL REFERENCES model_variants(id) ON DELETE CASCADE,
    saved_by TEXT NOT NULL REFERENCES repair_shop_members(user_id) ON DELETE CASCADE,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(shop_id, model_variant_id)
);
CREATE INDEX idx_workspace_saved_laptops_shop ON workspace_saved_laptops(shop_id, created_at DESC);

CREATE TABLE workspace_saved_searches (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES repair_shop_accounts(id) ON DELETE CASCADE,
    created_by TEXT NOT NULL REFERENCES repair_shop_members(user_id) ON DELETE CASCADE,
    query TEXT NOT NULL CHECK (length(trim(query)) > 0),
    brand TEXT,
    component_category TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_workspace_saved_searches_shop ON workspace_saved_searches(shop_id, created_at DESC);

CREATE TABLE workspace_research_history (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES repair_shop_accounts(id) ON DELETE CASCADE,
    created_by TEXT NOT NULL REFERENCES repair_shop_members(user_id) ON DELETE CASCADE,
    event_type TEXT NOT NULL CHECK (event_type IN (
        'COMPATIBILITY_REPORT', 'PHOTO_IDENTIFICATION', 'COMPONENT_COMPARISON'
    )),
    model_variant_id INTEGER REFERENCES model_variants(id) ON DELETE SET NULL,
    component_category TEXT,
    search_query TEXT,
    part_numbers_json TEXT NOT NULL DEFAULT '[]',
    manufacturer TEXT,
    revision TEXT,
    component_ids_json TEXT NOT NULL DEFAULT '[]',
    result_count INTEGER CHECK (result_count IS NULL OR result_count >= 0),
    ocr_status TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_workspace_history_shop ON workspace_research_history(shop_id, created_at DESC);

CREATE TABLE workspace_notes (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES repair_shop_accounts(id) ON DELETE CASCADE,
    created_by TEXT NOT NULL REFERENCES repair_shop_members(user_id) ON DELETE CASCADE,
    target_type TEXT NOT NULL CHECK (target_type IN ('GENERAL', 'LAPTOP', 'COMPONENT')),
    model_variant_id INTEGER REFERENCES model_variants(id) ON DELETE CASCADE,
    component_id INTEGER REFERENCES components(id) ON DELETE CASCADE,
    note TEXT NOT NULL CHECK (length(trim(note)) > 0 AND length(note) <= 5000),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (
        (target_type='GENERAL' AND model_variant_id IS NULL AND component_id IS NULL)
        OR (target_type='LAPTOP' AND model_variant_id IS NOT NULL AND component_id IS NULL)
        OR (target_type='COMPONENT' AND model_variant_id IS NULL AND component_id IS NOT NULL)
    )
);
CREATE INDEX idx_workspace_notes_member ON workspace_notes(created_by, created_at DESC);

ALTER TABLE repair_outcome_reports
    ADD COLUMN workspace_shop_id INTEGER REFERENCES repair_shop_accounts(id) ON DELETE SET NULL;
ALTER TABLE repair_outcome_reports
    ADD COLUMN workspace_user_id TEXT REFERENCES repair_shop_members(user_id) ON DELETE SET NULL;
