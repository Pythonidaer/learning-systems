"""SQLite connections and versioned schema migrations for the local studio."""

from __future__ import annotations

from datetime import datetime, timezone
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DATABASE = ROOT / "data" / "learning-systems.sqlite"
MIGRATIONS = Path(__file__).resolve().parent / "migrations"


def connect(path: Path | None = None) -> sqlite3.Connection:
    """Open the local database, creating its directory when needed."""
    database = Path(path) if path is not None else DEFAULT_DATABASE
    database.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(database, timeout=5, isolation_level=None)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA busy_timeout = 5000")
    connection.execute("PRAGMA journal_mode = WAL")
    return connection


def migration_files() -> list[tuple[int, str, Path]]:
    found = []
    for path in sorted(MIGRATIONS.glob("*.sql")):
        version_text, _, _name = path.name.partition("_")
        if not version_text.isdigit():
            raise RuntimeError(f"Schema migration {path.name} needs a numeric version prefix.")
        found.append((int(version_text), path.name, path))
    if not found:
        raise RuntimeError(f"No schema migrations found in {MIGRATIONS}.")
    versions = [version for version, _name, _path in found]
    if versions != list(range(1, len(versions) + 1)):
        raise RuntimeError(f"Schema migrations must be numbered 1..n without gaps: {versions}")
    return found


def apply_migrations(connection: sqlite3.Connection) -> list[str]:
    """Apply schema files that are not yet recorded. Returns newly applied names."""
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          applied_at TEXT NOT NULL
        )
        """
    )
    applied = {
        row["version"]
        for row in connection.execute("SELECT version FROM schema_migrations")
    }
    fresh = []
    for version, name, path in migration_files():
        if version in applied:
            continue
        # executescript commits before running. Schema files use IF NOT EXISTS
        # so a retry after a partial failure is safe, and the version row is
        # recorded only after the script finishes.
        connection.executescript(path.read_text(encoding="utf-8"))
        connection.execute(
            """
            INSERT INTO schema_migrations (version, name, applied_at)
            VALUES (?, ?, ?)
            """,
            (version, name, datetime.now(timezone.utc).isoformat()),
        )
        fresh.append(name)
    return fresh


def database_ready(path: Path | None = None) -> bool:
    database = Path(path) if path is not None else DEFAULT_DATABASE
    if not database.exists():
        return False
    connection = connect(database)
    try:
        row = connection.execute(
            """
            SELECT 1 FROM sqlite_master
            WHERE type = 'table' AND name = 'schema_migrations'
            """
        ).fetchone()
        if row is None:
            return False
        version = connection.execute("PRAGMA user_version").fetchone()[0]
        return version >= 1
    finally:
        connection.close()
