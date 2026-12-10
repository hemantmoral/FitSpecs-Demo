ALTER TABLE components ADD COLUMN name TEXT NOT NULL DEFAULT 'Unspecified component';
ALTER TABLE components ADD COLUMN connector_type TEXT;
ALTER TABLE components ADD COLUMN connector_pin_count INTEGER CHECK (connector_pin_count IS NULL OR connector_pin_count >= 0);
ALTER TABLE components ADD COLUMN voltage TEXT;
ALTER TABLE components ADD COLUMN capacity TEXT;
ALTER TABLE components ADD COLUMN revision TEXT;
ALTER TABLE components ADD COLUMN physical_specifications_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE components ADD COLUMN published INTEGER NOT NULL DEFAULT 0;

ALTER TABLE evidence_claims ADD COLUMN component_id INTEGER REFERENCES components(id) ON DELETE SET NULL;
ALTER TABLE evidence_claims ADD COLUMN evidence_type TEXT NOT NULL DEFAULT 'MANUFACTURER_DOCUMENTATION'
    CHECK (evidence_type IN (
        'MANUFACTURER_DOCUMENTATION',
        'MANUFACTURER_PARTS_CATALOGUE',
        'VERIFIED_TECHNICIAN_INSTALLATION',
        'MULTIPLE_INDEPENDENT_REPAIR_REPORTS',
        'SECONDARY_TECHNICAL_SOURCE'
    ));

ALTER TABLE compatibility_rules ADD COLUMN evidence_type TEXT NOT NULL DEFAULT 'MANUFACTURER_DOCUMENTATION'
    CHECK (evidence_type IN (
        'MANUFACTURER_DOCUMENTATION',
        'MANUFACTURER_PARTS_CATALOGUE',
        'VERIFIED_TECHNICIAN_INSTALLATION',
        'MULTIPLE_INDEPENDENT_REPAIR_REPORTS',
        'SECONDARY_TECHNICAL_SOURCE'
    ));
ALTER TABLE compatibility_rules ADD COLUMN reviewed_at TEXT;

CREATE TABLE component_part_numbers (
    id INTEGER PRIMARY KEY,
    component_id INTEGER NOT NULL REFERENCES components(id) ON DELETE CASCADE,
    part_number TEXT NOT NULL,
    identifier_type TEXT NOT NULL DEFAULT 'MPN'
        CHECK (identifier_type IN ('OEM', 'FRU', 'MPN', 'ALIAS', 'OTHER')),
    UNIQUE (component_id, part_number, identifier_type)
);

CREATE TABLE component_comparisons (
    id INTEGER PRIMARY KEY,
    created_by_user_id TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE component_comparison_items (
    comparison_id INTEGER NOT NULL REFERENCES component_comparisons(id) ON DELETE CASCADE,
    component_id INTEGER NOT NULL REFERENCES components(id) ON DELETE RESTRICT,
    position INTEGER NOT NULL CHECK (position > 0),
    component_snapshot_json TEXT NOT NULL DEFAULT '{}',
    PRIMARY KEY (comparison_id, position),
    UNIQUE (comparison_id, component_id)
);

CREATE INDEX idx_component_part_numbers_lookup
    ON component_part_numbers(part_number COLLATE NOCASE);
CREATE INDEX idx_component_category_published
    ON components(category, published);
CREATE INDEX idx_evidence_component_field
    ON evidence_claims(component_id, field_name, review_status);
CREATE INDEX idx_compatibility_component
    ON compatibility_rules(component_id, published, verification_status);
