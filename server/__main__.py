"""Commands for the local SQLite learning studio.

    python3 -m server setup
    python3 -m server serve
    python3 -m server verify
    python3 -m server backup-export
    python3 -m server backup-import data/backups/learning-systems-backup.json
"""

import argparse
import json
from pathlib import Path
import sys

from server.content import import_content, verify_content
from server.db import DEFAULT_DATABASE, ROOT, apply_migrations, connect
from server.learner import ProgressError, import_backup, read_progress
from server.local_server import DEFAULT_PORT, serve


def database_from(args) -> Path:
    if getattr(args, "database", None):
        return Path(args.database)
    return DEFAULT_DATABASE


def open_ready(path: Path):
    connection = connect(path)
    apply_migrations(connection)
    return connection


def command_init(args) -> int:
    connection = open_ready(database_from(args))
    connection.close()
    print(f"Initialized {database_from(args)}")
    return 0


def command_import(args) -> int:
    connection = open_ready(database_from(args))
    try:
        result = import_content(connection)
    finally:
        connection.close()
    print(
        f"Imported {result['ready']} courses and recorded {result['empty']} empty sources."
    )
    print("Learner notes and progress were left in place.")
    return 0


def command_setup(args) -> int:
    command_init(args)
    return command_import(args)


def command_verify(args) -> int:
    path = database_from(args)
    if not path.exists():
        print("The local database does not exist. Run: python3 -m server setup", file=sys.stderr)
        return 1
    connection = connect(path)
    try:
        errors = verify_content(connection)
    finally:
        connection.close()
    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1
    print("Local database matches the imported course files.")
    return 0


def command_serve(args) -> int:
    serve(port=args.port, database_path=database_from(args))
    return 0


def command_backup_export(args) -> int:
    path = database_from(args)
    destination = Path(args.path) if args.path else ROOT / "data" / "backups" / "learning-systems-backup.json"
    connection = connect(path)
    try:
        state = read_progress(connection)
    finally:
        connection.close()
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {destination}")
    print("This file can contain personal notes. Do not commit it.")
    return 0


def command_backup_import(args) -> int:
    source = Path(args.path)
    if not source.is_file():
        print(f"Backup file not found: {source}", file=sys.stderr)
        return 1
    try:
        payload = json.loads(source.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        print("That file is not valid JSON.", file=sys.stderr)
        return 1
    connection = open_ready(database_from(args))
    try:
        state = import_backup(connection, payload)
    except ProgressError as error:
        print(str(error), file=sys.stderr)
        return 1
    finally:
        connection.close()
    print(
        f"Imported {len(payload.get('courses', {}))} course records into {database_from(args)}."
    )
    print(f"The database now has progress for {len(state['courses'])} courses.")
    print("Records already stored for other courses were kept.")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python3 -m server",
        description="Local SQLite studio for Learning Systems. Binds to 127.0.0.1.",
    )
    parser.add_argument(
        "--database",
        help=f"SQLite file to use. Defaults to {DEFAULT_DATABASE}",
    )
    commands = parser.add_subparsers(dest="command", required=True)

    commands.add_parser("init", help="Create the database and apply schema migrations.")
    commands.add_parser("import-content", help="Import course JSON without touching learner data.")
    commands.add_parser("setup", help="Initialize the database and import course content.")
    commands.add_parser("verify", help="Check that SQLite content matches the course files.")

    serve_command = commands.add_parser("serve", help="Start the local studio.")
    serve_command.add_argument("--port", type=int, default=DEFAULT_PORT)

    export_command = commands.add_parser(
        "backup-export",
        help="Write learner progress to a JSON backup.",
    )
    export_command.add_argument("path", nargs="?")

    import_command = commands.add_parser(
        "backup-import",
        help="Merge a Learning Systems progress backup into SQLite.",
    )
    import_command.add_argument("path")
    return parser


def main(argv=None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    handlers = {
        "init": command_init,
        "import-content": command_import,
        "setup": command_setup,
        "verify": command_verify,
        "serve": command_serve,
        "backup-export": command_backup_export,
        "backup-import": command_backup_import,
    }
    return handlers[args.command](args)


if __name__ == "__main__":
    sys.exit(main())
