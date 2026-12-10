CREATE TABLE repair_outcome_reports (
    id INTEGER PRIMARY KEY,
    brand TEXT NOT NULL CHECK (length(trim(brand)) > 0),
    family TEXT NOT NULL CHECK (length(trim(family)) > 0),
    exact_model TEXT NOT NULL CHECK (length(trim(exact_model)) > 0),
    machine_type TEXT,
    product_number TEXT,
    original_part_number TEXT NOT NULL CHECK (length(trim(original_part_number)) > 0),
    replacement_part_number TEXT NOT NULL CHECK (length(trim(replacement_part_number)) > 0),
    component_category TEXT NOT NULL CHECK (length(trim(component_category)) > 0),
    installation_outcome TEXT NOT NULL CHECK (installation_outcome IN (
        'SUCCESSFUL_INSTALLATION',
        'FITTED_DID_NOT_FUNCTION',
        'DID_NOT_FIT',
        'REQUIRED_MODIFICATION',
        'NOT_YET_TESTED'
    )),
    physically_fitted INTEGER CHECK (physically_fitted IS NULL OR physically_fitted IN (0, 1)),
    functioned_correctly INTEGER CHECK (functioned_correctly IS NULL OR functioned_correctly IN (0, 1)),
    modifications_required TEXT,
    notes TEXT,
    review_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (review_status IN (
        'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'NEEDS_EVIDENCE'
    )),
    review_notes TEXT,
    reviewer TEXT,
    reviewed_at TEXT,
    submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (
        installation_outcome <> 'SUCCESSFUL_INSTALLATION'
        OR (physically_fitted = 1 AND functioned_correctly = 1)
    ),
    CHECK (
        installation_outcome <> 'FITTED_DID_NOT_FUNCTION'
        OR (physically_fitted = 1 AND functioned_correctly = 0)
    ),
    CHECK (
        installation_outcome <> 'DID_NOT_FIT'
        OR physically_fitted = 0
    ),
    CHECK (
        installation_outcome <> 'REQUIRED_MODIFICATION'
        OR length(trim(coalesce(modifications_required, ''))) > 0
    ),
    CHECK (
        installation_outcome <> 'NOT_YET_TESTED'
        OR functioned_correctly IS NULL
    )
);

CREATE TABLE repair_report_photos (
    id INTEGER PRIMARY KEY,
    report_id INTEGER NOT NULL REFERENCES repair_outcome_reports(id) ON DELETE CASCADE,
    storage_path TEXT NOT NULL UNIQUE,
    content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
    byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 5242880),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE repair_report_audit_logs (
    id INTEGER PRIMARY KEY,
    report_id INTEGER NOT NULL REFERENCES repair_outcome_reports(id) ON DELETE CASCADE,
    actor TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('EDITED', 'APPROVED', 'REJECTED', 'NEEDS_EVIDENCE')),
    note TEXT,
    before_json TEXT,
    after_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_repair_reports_public_match
    ON repair_outcome_reports(review_status, brand, family, exact_model, machine_type, product_number, component_category);
CREATE INDEX idx_repair_reports_part_numbers
    ON repair_outcome_reports(original_part_number, replacement_part_number);
CREATE INDEX idx_repair_report_photos_report
    ON repair_report_photos(report_id);
CREATE INDEX idx_repair_report_audit_report
    ON repair_report_audit_logs(report_id, created_at);
