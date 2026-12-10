import os
import sqlite3
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")
DB_PATH = Path(os.environ.get("DATABASE_PATH", Path(__file__).resolve().parents[1] / "fitspecs.db"))


def get_connection() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


def init_db() -> None:
    with get_connection() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS brands (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                slug TEXT UNIQUE,
                website TEXT
            );
            CREATE TABLE IF NOT EXISTS laptop_families (
                id INTEGER PRIMARY KEY,
                brand_id INTEGER NOT NULL REFERENCES brands(id),
                family_name TEXT NOT NULL,
                slug TEXT NOT NULL,
                description TEXT
            );
            CREATE TABLE IF NOT EXISTS laptop_models (
                id INTEGER PRIMARY KEY,
                family_id INTEGER NOT NULL REFERENCES laptop_families(id),
                model_name TEXT NOT NULL,
                slug TEXT NOT NULL,
                description TEXT,
                UNIQUE(family_id, slug)
            );
            CREATE TABLE IF NOT EXISTS model_variants (
                id INTEGER PRIMARY KEY,
                family_id INTEGER NOT NULL REFERENCES laptop_families(id),
                model_id INTEGER REFERENCES laptop_models(id),
                model_name TEXT NOT NULL,
                machine_type TEXT,
                product_number TEXT,
                region TEXT,
                release_year INTEGER,
                configuration_label TEXT NOT NULL DEFAULT 'Unspecified configuration',
                configuration_notes TEXT,
                published INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS components (
                id INTEGER PRIMARY KEY,
                category TEXT NOT NULL,
                manufacturer TEXT,
                model_number TEXT,
                interface TEXT,
                dimensions TEXT,
                specifications_json TEXT
            );
            CREATE TABLE IF NOT EXISTS hardware_slots (
                id INTEGER PRIMARY KEY,
                model_variant_id INTEGER NOT NULL REFERENCES model_variants(id),
                component_category TEXT NOT NULL,
                slot_type TEXT,
                interface TEXT,
                physical_dimensions TEXT,
                capacity_limit TEXT,
                soldered INTEGER NOT NULL DEFAULT 0,
                replaceable INTEGER NOT NULL DEFAULT 1,
                notes TEXT,
                source_id INTEGER REFERENCES sources(id),
                page_number INTEGER,
                supporting_excerpt TEXT,
                verification_status TEXT NOT NULL DEFAULT 'UNREVIEWED',
                published INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS compatibility_rules (
                id INTEGER PRIMARY KEY,
                model_variant_id INTEGER NOT NULL REFERENCES model_variants(id),
                component_id INTEGER REFERENCES components(id),
                component_category TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('VERIFIED','CONDITIONAL','UNSUPPORTED','UNKNOWN')),
                conditions TEXT,
                explanation TEXT,
                verification_status TEXT NOT NULL DEFAULT 'PENDING',
                source_id INTEGER REFERENCES sources(id),
                document_name TEXT,
                page_number INTEGER,
                supporting_excerpt TEXT,
                published INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS sources (
                id INTEGER PRIMARY KEY,
                publisher TEXT NOT NULL,
                title TEXT NOT NULL,
                source_url TEXT NOT NULL,
                document_type TEXT,
                publication_date TEXT,
                retrieval_date TEXT,
                document_hash TEXT,
                reuse_permission_status TEXT,
                published INTEGER NOT NULL DEFAULT 0,
                UNIQUE(source_url)
            );
            CREATE TABLE IF NOT EXISTS evidence_claims (
                id INTEGER PRIMARY KEY,
                source_id INTEGER NOT NULL REFERENCES sources(id),
                model_variant_id INTEGER REFERENCES model_variants(id),
                component_category TEXT,
                field_name TEXT NOT NULL,
                extracted_value TEXT,
                page_number INTEGER,
                quoted_excerpt TEXT,
                confidence REAL,
                review_status TEXT NOT NULL DEFAULT 'PENDING',
                extraction_origin TEXT NOT NULL DEFAULT 'MANUAL'
            );
            CREATE TABLE IF NOT EXISTS verification_reviews (
                id INTEGER PRIMARY KEY,
                evidence_claim_id INTEGER NOT NULL REFERENCES evidence_claims(id),
                reviewer TEXT,
                decision TEXT,
                notes TEXT,
                reviewed_at TEXT
            );
            CREATE TABLE IF NOT EXISTS ingestion_jobs (
                id INTEGER PRIMARY KEY,
                source_id INTEGER REFERENCES sources(id),
                status TEXT,
                started_at TEXT,
                completed_at TEXT,
                error_message TEXT
            );
            CREATE TABLE IF NOT EXISTS admin_users (
                id INTEGER PRIMARY KEY,
                username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('admin','reviewer','editor')),
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS import_jobs (
                id INTEGER PRIMARY KEY,
                format TEXT NOT NULL,
                filename TEXT NOT NULL,
                status TEXT NOT NULL,
                records_processed INTEGER NOT NULL DEFAULT 0,
                error_message TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS hardware_specs (
                id INTEGER PRIMARY KEY,
                model_variant_id INTEGER NOT NULL REFERENCES model_variants(id) ON DELETE CASCADE,
                component_category TEXT NOT NULL,
                field_name TEXT NOT NULL,
                field_value TEXT,
                unit TEXT,
                scope TEXT NOT NULL DEFAULT 'PLATFORM',
                notes TEXT,
                source_id INTEGER REFERENCES sources(id),
                page_number INTEGER,
                supporting_excerpt TEXT,
                verification_status TEXT NOT NULL DEFAULT 'UNREVIEWED',
                published INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(model_variant_id,component_category,field_name,scope)
            );
            CREATE TABLE IF NOT EXISTS model_variant_sources (
                model_variant_id INTEGER NOT NULL REFERENCES model_variants(id) ON DELETE CASCADE,
                source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
                PRIMARY KEY(model_variant_id,source_id)
            );
            CREATE TABLE IF NOT EXISTS compatibility_evidence (
                compatibility_rule_id INTEGER NOT NULL REFERENCES compatibility_rules(id) ON DELETE CASCADE,
                evidence_claim_id INTEGER NOT NULL REFERENCES evidence_claims(id) ON DELETE RESTRICT,
                PRIMARY KEY(compatibility_rule_id,evidence_claim_id)
            );
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version TEXT PRIMARY KEY,
                applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_variant_model ON model_variants(model_name);
            CREATE INDEX IF NOT EXISTS idx_variant_family ON model_variants(family_id);
            CREATE INDEX IF NOT EXISTS idx_rules_variant ON compatibility_rules(model_variant_id);
            """
        )
        _ensure_column(conn, "model_variants", "model_id", "INTEGER REFERENCES laptop_models(id)")
        _ensure_column(
            conn,
            "model_variants",
            "configuration_label",
            "TEXT NOT NULL DEFAULT 'Unspecified configuration'",
        )
        _ensure_column(conn, "sources", "published", "INTEGER NOT NULL DEFAULT 0")
        _ensure_column(conn, "compatibility_rules", "source_id", "INTEGER REFERENCES sources(id)")
        _ensure_column(conn, "compatibility_rules", "document_name", "TEXT")
        _ensure_column(conn, "compatibility_rules", "page_number", "INTEGER")
        _ensure_column(conn, "compatibility_rules", "supporting_excerpt", "TEXT")
        _ensure_column(conn, "compatibility_rules", "published", "INTEGER NOT NULL DEFAULT 0")
        _ensure_column(conn, "evidence_claims", "extraction_origin", "TEXT NOT NULL DEFAULT 'MANUAL'")
        _ensure_column(conn, "hardware_slots", "source_id", "INTEGER REFERENCES sources(id)")
        _ensure_column(conn, "hardware_slots", "page_number", "INTEGER")
        _ensure_column(conn, "hardware_slots", "supporting_excerpt", "TEXT")
        _ensure_column(
            conn,
            "hardware_slots",
            "verification_status",
            "TEXT NOT NULL DEFAULT 'UNREVIEWED'",
        )
        _ensure_column(conn, "hardware_slots", "published", "INTEGER NOT NULL DEFAULT 0")
        conn.execute(
            "INSERT OR IGNORE INTO brands (id,name,slug,website) VALUES (1,'Lenovo','lenovo','https://www.lenovo.com')"
        )
        conn.executemany(
            "INSERT OR IGNORE INTO brands (name,slug,website) VALUES (?,?,?)",
            (
                ("Dell", "dell", "https://www.dell.com"),
                ("HP", "hp", "https://www.hp.com"),
                ("ASUS", "asus", "https://www.asus.com"),
                ("Acer", "acer", "https://www.acer.com"),
                ("Apple", "apple", "https://www.apple.com"),
                ("MSI", "msi", "https://www.msi.com"),
            ),
        )
        conn.execute(
            "INSERT OR IGNORE INTO laptop_families (id,brand_id,family_name,slug,description) "
            "VALUES (1,1,'ThinkPad T Series','thinkpad-t-series','Business-class ThinkPad laptops')"
        )
        conn.execute(
            "INSERT OR IGNORE INTO laptop_models (id,family_id,model_name,slug,description) "
            "VALUES (1,1,'ThinkPad T480','thinkpad-t480',NULL)"
        )
        conn.execute(
            "INSERT OR IGNORE INTO model_variants "
            "(id,family_id,model_id,model_name,machine_type,release_year,configuration_label,configuration_notes,published) "
            "VALUES (1,1,1,'ThinkPad T480',NULL,NULL,'Unspecified configuration',"
            "'No hardware configuration specifications have been verified yet.',1)"
        )
        conn.execute(
            """
            UPDATE model_variants
            SET model_id=1,machine_type=NULL,release_year=NULL,
                configuration_label='Unspecified configuration',
                configuration_notes='No hardware configuration specifications have been verified yet.'
            WHERE id=1
            """
        )
        for variant in conn.execute(
            "SELECT id,family_id,model_name FROM model_variants WHERE model_id IS NULL"
        ).fetchall():
            slug = variant["model_name"].strip().lower().replace(" ", "-")
            model = conn.execute(
                "SELECT id FROM laptop_models WHERE family_id=? AND slug=?",
                (variant["family_id"], slug),
            ).fetchone()
            if model is None:
                cursor = conn.execute(
                    "INSERT INTO laptop_models (family_id,model_name,slug) VALUES (?,?,?)",
                    (variant["family_id"], variant["model_name"], slug),
                )
                model_id = cursor.lastrowid
            else:
                model_id = model["id"]
            conn.execute("UPDATE model_variants SET model_id=? WHERE id=?", (model_id, variant["id"]))
        sources = [
            (1, "Lenovo", "ThinkPad T480 - PSREF", "https://psref.lenovo.com/Product/ThinkPad/ThinkPad_T480",
             "Manufacturer specification sheet", "2018"),
            (2, "Lenovo", "ThinkPad T480 Hardware Maintenance Manual",
             "https://download.lenovo.com/pccbbs/mobiles_pdf/t480_hmm_en.pdf",
             "Hardware maintenance manual", "2018"),
            (3, "Lenovo", "ThinkPad T480 User Guide",
             "https://download.lenovo.com/pccbbs/mobiles_pdf/t480_ug_en.pdf",
             "User guide", "2018"),
        ]
        conn.executemany(
            "INSERT OR IGNORE INTO sources "
            "(id,publisher,title,source_url,document_type,publication_date,reuse_permission_status,published) "
            "VALUES (?,?,?,?,?,?,?,1)",
            [row + ("Source terms not yet reviewed",) for row in sources],
        )
        conn.execute("UPDATE sources SET published=1 WHERE id IN (1,2,3)")
        conn.executemany(
            "INSERT OR IGNORE INTO model_variant_sources (model_variant_id,source_id) VALUES (1,?)",
            [(row[0],) for row in sources],
        )
        _apply_sqlite_migrations(conn)


def _ensure_column(
    connection: sqlite3.Connection,
    table: str,
    column: str,
    definition: str,
) -> None:
    existing = {row["name"] for row in connection.execute(f"PRAGMA table_info({table})")}
    if column not in existing:
        connection.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def _apply_sqlite_migrations(connection: sqlite3.Connection) -> None:
    migration_dir = Path(__file__).resolve().parents[1] / "sqlite_migrations"
    for migration_path in sorted(migration_dir.glob("*.sql")):
        version = migration_path.stem
        applied = connection.execute(
            "SELECT 1 FROM schema_migrations WHERE version=?",
            (version,),
        ).fetchone()
        if applied:
            continue
        sql = migration_path.read_text(encoding="utf-8")
        try:
            connection.executescript(
                "BEGIN IMMEDIATE;\n"
                + sql
                + "\nINSERT INTO schema_migrations(version) VALUES ('"
                + version.replace("'", "''")
                + "');\nCOMMIT;"
            )
        except Exception:
            connection.rollback()
            raise
