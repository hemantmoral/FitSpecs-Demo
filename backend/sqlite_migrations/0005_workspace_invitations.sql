CREATE TABLE workspace_invitations (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES repair_shop_accounts(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'TECHNICIAN' CHECK(role='TECHNICIAN'),
    token_hash TEXT NOT NULL UNIQUE,
    created_by TEXT NOT NULL REFERENCES repair_shop_members(user_id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    accepted_at INTEGER,
    revoked_at INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_workspace_invitations_shop
    ON workspace_invitations(shop_id,expires_at);
CREATE UNIQUE INDEX uq_workspace_invitation_active_email
    ON workspace_invitations(shop_id,lower(email))
    WHERE accepted_at IS NULL AND revoked_at IS NULL;
