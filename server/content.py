"""Import course JSON into SQLite and reconstruct it from the normalized tables."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import sqlite3
from pathlib import Path

from server.db import ROOT


def first_difference(left, right, path="$"):
    if left == right:
        return ""
    if type(left) is not type(right):
        return f"{path} types differ ({type(left).__name__} vs {type(right).__name__})"
    if isinstance(left, dict):
        missing = set(left) - set(right)
        extra = set(right) - set(left)
        if missing or extra:
            return f"{path} keys differ (missing {sorted(missing)}, extra {sorted(extra)})"
        for key in left:
            found = first_difference(left[key], right[key], f"{path}.{key}")
            if found:
                return found
    if isinstance(left, list):
        if len(left) != len(right):
            return f"{path} length {len(left)} != {len(right)}"
        for index, (item, other) in enumerate(zip(left, right)):
            found = first_difference(item, other, f"{path}[{index}]")
            if found:
                return found
    preview_left = repr(left)
    preview_right = repr(right)
    return f"{path} {preview_left[:120]} != {preview_right[:120]}"


def dumps(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def load_catalog(root: Path | None = None) -> dict:
    base = root or ROOT
    return json.loads((base / "content" / "catalog.json").read_text(encoding="utf-8"))


def import_content(connection: sqlite3.Connection, root: Path | None = None) -> dict:
    """Replace imported course content, leaving learner tables untouched."""
    base = root or ROOT
    catalog = load_catalog(base)
    collections = catalog.get("collections")
    if not isinstance(collections, list) or not collections:
        raise ValueError("content/catalog.json has no collections.")
    slugs = [entry["slug"] for entry in collections]
    if len(slugs) != len(set(slugs)):
        raise ValueError("Catalog slugs must be unique.")
    ready = 0
    empty = 0
    connection.execute("BEGIN IMMEDIATE")
    try:
        connection.execute("PRAGMA defer_foreign_keys = ON")
        for entry in collections:
            upsert_collection(connection, entry)
            if entry["status"] == "empty":
                connection.execute("DELETE FROM courses WHERE slug = ?", (entry["slug"],))
                empty += 1
                continue
            if entry["status"] != "ready":
                raise ValueError(f"Unknown catalog status for {entry['slug']}.")
            course_path = base / entry["course"]
            document = course_path.read_text(encoding="utf-8")
            course = json.loads(document)
            if course.get("id") != entry["courseId"]:
                raise ValueError(f"{entry['slug']} course id does not match the catalog.")
            replace_course(connection, entry["slug"], course, document)
            ready += 1
        placeholders = ",".join("?" for _ in slugs)
        connection.execute(
            f"DELETE FROM courses WHERE slug NOT IN ({placeholders})",
            slugs,
        )
        connection.execute(
            f"DELETE FROM collections WHERE slug NOT IN ({placeholders})",
            slugs,
        )
        connection.execute(
            """
            INSERT INTO content_imports (imported_at, ready_courses, empty_courses)
            VALUES (?, ?, ?)
            """,
            (datetime.now(timezone.utc).isoformat(), ready, empty),
        )
        connection.execute("COMMIT")
    except Exception:
        connection.execute("ROLLBACK")
        raise
    return {"ready": ready, "empty": empty}


def upsert_collection(connection: sqlite3.Connection, entry: dict) -> None:
    status = entry["status"]
    counts = entry.get("counts") or {}
    connection.execute(
        """
        INSERT INTO collections (
          slug, migration, repository, title, category, status, commit_sha,
          course_path, schema_version, course_id, course_title, description,
          course_file, course_sha256, snapshot_path, snapshot_sha256,
          asset_paths_json, notices_json, counts_json, catalog_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(slug) DO UPDATE SET
          migration = excluded.migration,
          repository = excluded.repository,
          title = excluded.title,
          category = excluded.category,
          status = excluded.status,
          commit_sha = excluded.commit_sha,
          course_path = excluded.course_path,
          schema_version = excluded.schema_version,
          course_id = excluded.course_id,
          course_title = excluded.course_title,
          description = excluded.description,
          course_file = excluded.course_file,
          course_sha256 = excluded.course_sha256,
          snapshot_path = excluded.snapshot_path,
          snapshot_sha256 = excluded.snapshot_sha256,
          asset_paths_json = excluded.asset_paths_json,
          notices_json = excluded.notices_json,
          counts_json = excluded.counts_json,
          catalog_json = excluded.catalog_json
        """,
        (
            entry["slug"],
            entry["migration"],
            entry["repository"],
            entry["title"],
            entry["category"],
            status,
            entry.get("commit"),
            entry.get("coursePath"),
            entry.get("schemaVersion"),
            entry.get("courseId"),
            entry.get("courseTitle"),
            entry.get("description"),
            entry.get("course"),
            entry.get("courseSha256"),
            entry.get("snapshot"),
            entry.get("snapshotSha256"),
            dumps(entry.get("assetPaths") or []),
            dumps(entry.get("notices") or []),
            dumps(counts),
            dumps(entry),
        ),
    )


def replace_course(
    connection: sqlite3.Connection,
    slug: str,
    course: dict,
    document: str,
) -> None:
    course_id = course["id"]
    previous = connection.execute(
        "SELECT course_id FROM courses WHERE slug = ?",
        (slug,),
    ).fetchone()
    if previous is not None and previous["course_id"] != course_id:
        connection.execute("DELETE FROM courses WHERE slug = ?", (slug,))
    connection.execute(
        """
        INSERT INTO courses (course_id, slug, schema_version, title, description, document_json)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(course_id) DO UPDATE SET
          slug = excluded.slug,
          schema_version = excluded.schema_version,
          title = excluded.title,
          description = excluded.description,
          document_json = excluded.document_json
        """,
        (
            course_id,
            slug,
            course["schemaVersion"],
            course["title"],
            course["description"],
            document,
        ),
    )
    connection.execute("DELETE FROM course_settings WHERE course_id = ?", (course_id,))
    connection.execute("DELETE FROM slides WHERE course_id = ?", (course_id,))
    connection.execute("DELETE FROM choices WHERE course_id = ?", (course_id,))
    connection.execute("DELETE FROM questions WHERE course_id = ?", (course_id,))
    connection.execute("DELETE FROM sources WHERE course_id = ?", (course_id,))
    connection.execute("DELETE FROM content_nodes WHERE course_id = ?", (course_id,))
    settings = course.get("settings")
    if not isinstance(settings, dict):
        raise ValueError(f"{slug} is missing settings.")
    connection.executemany(
        """
        INSERT INTO course_settings (course_id, setting_key, value_json)
        VALUES (?, ?, ?)
        """,
        [(course_id, key, dumps(value)) for key, value in settings.items()],
    )
    nodes = []
    slides = []
    questions = []
    choices = []
    sources = []
    walk_nodes(
        course["sections"],
        course_id,
        None,
        "tree",
        nodes,
        slides,
        questions,
        choices,
        sources,
    )
    final_quiz = course.get("finalQuiz")
    if not isinstance(final_quiz, dict):
        raise ValueError(f"{slug} is missing a final quiz.")
    collect_node(
        final_quiz,
        course_id,
        None,
        0,
        "final",
        nodes,
        slides,
        questions,
        choices,
        sources,
    )
    connection.executemany(
        """
        INSERT INTO content_nodes (
          course_id, node_id, parent_id, position, kind, placement, title,
          optional_flag, collapsed_flag, skill, minutes, guide_order,
          source_ids_json, objectives_json, study_guide_json, node_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        nodes,
    )
    connection.executemany(
        """
        INSERT INTO slides (
          course_id, slide_id, node_id, position, title, body, slide_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        slides,
    )
    connection.executemany(
        """
        INSERT INTO questions (
          course_id, question_id, node_id, position, prompt, answer_index,
          explanation, question_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        questions,
    )
    connection.executemany(
        """
        INSERT INTO choices (course_id, question_id, position, choice_text)
        VALUES (?, ?, ?, ?)
        """,
        choices,
    )
    connection.executemany(
        """
        INSERT INTO sources (course_id, node_id, position, title, url)
        VALUES (?, ?, ?, ?, ?)
        """,
        sources,
    )


def walk_nodes(
    items,
    course_id,
    parent_id,
    placement,
    nodes,
    slides,
    questions,
    choices,
    sources,
) -> None:
    if not isinstance(items, list):
        raise ValueError(f"{course_id} has a section without children.")
    for position, node in enumerate(items):
        collect_node(
            node,
            course_id,
            parent_id,
            position,
            placement,
            nodes,
            slides,
            questions,
            choices,
            sources,
        )


def collect_node(
    node,
    course_id,
    parent_id,
    position,
    placement,
    nodes,
    slides,
    questions,
    choices,
    sources,
) -> None:
    if not isinstance(node, dict) or "id" not in node or "type" not in node:
        raise ValueError(f"{course_id} contains a content node without an id.")
    kind = node["type"]
    if kind not in {"section", "slides", "quiz"}:
        raise ValueError(f"{course_id} node {node['id']} has unknown type {kind}.")
    node_id = node["id"]
    stored = {
        key: value
        for key, value in node.items()
        if key not in {"children", "slides", "questions", "sources"}
    }
    nodes.append(
        (
            course_id,
            node_id,
            parent_id,
            position,
            kind,
            placement,
            node["title"],
            flag(node, "optional"),
            flag(node, "collapsed"),
            node["skill"] if "skill" in node else None,
            node["minutes"] if "minutes" in node else None,
            node["guideOrder"] if "guideOrder" in node else None,
            dumps(node["sourceIds"]) if "sourceIds" in node else None,
            dumps(node["objectives"]) if "objectives" in node else None,
            dumps(node["studyGuide"]) if "studyGuide" in node else None,
            dumps(stored),
        )
    )
    for index, source in enumerate(node.get("sources") or []):
        sources.append((course_id, node_id, index, source["title"], source["url"]))
    if kind == "section":
        walk_nodes(
            node.get("children"),
            course_id,
            node_id,
            "tree",
            nodes,
            slides,
            questions,
            choices,
            sources,
        )
        return
    if kind == "slides":
        for index, slide in enumerate(node.get("slides") or []):
            slides.append(
                (
                    course_id,
                    slide["id"],
                    node_id,
                    index,
                    slide["title"],
                    slide["body"],
                    dumps(slide),
                )
            )
        return
    for index, question in enumerate(node.get("questions") or []):
        options = question["options"]
        answer = question["answer"]
        if not isinstance(options, list) or not isinstance(answer, int) or isinstance(answer, bool):
            raise ValueError(f"{course_id} question {question.get('id')} has an invalid answer.")
        if answer < 0 or answer >= len(options):
            raise ValueError(f"{course_id} question {question.get('id')} answer is out of range.")
        questions.append(
            (
                course_id,
                question["id"],
                node_id,
                index,
                question["prompt"],
                answer,
                question.get("explanation") or "",
                dumps(question),
            )
        )
        for choice_index, choice in enumerate(options):
            choices.append((course_id, question["id"], choice_index, choice))


def flag(node: dict, key: str):
    if key not in node:
        return None
    return 1 if node[key] else 0


def catalog_document(connection: sqlite3.Connection) -> dict:
    entries = [
        catalog_entry_from_row(row)
        for row in connection.execute(
            "SELECT * FROM collections ORDER BY migration, rowid"
        )
    ]
    return {"schemaVersion": 1, "collections": entries}


def catalog_entry_from_row(row: sqlite3.Row) -> dict:
    counts = json.loads(row["counts_json"])
    if row["status"] == "empty":
        return {
            "migration": row["migration"],
            "repository": row["repository"],
            "slug": row["slug"],
            "title": row["title"],
            "category": row["category"],
            "commit": None,
            "status": "empty",
            "coursePath": None,
            "schemaVersion": row["schema_version"],
            "counts": counts,
        }
    return {
        "migration": row["migration"],
        "repository": row["repository"],
        "slug": row["slug"],
        "title": row["title"],
        "category": row["category"],
        "commit": row["commit_sha"],
        "status": "ready",
        "coursePath": row["course_path"],
        "schemaVersion": row["schema_version"],
        "courseId": row["course_id"],
        "courseTitle": row["course_title"],
        "description": row["description"],
        "course": row["course_file"],
        "courseSha256": row["course_sha256"],
        "counts": counts,
        "snapshot": row["snapshot_path"],
        "snapshotSha256": row["snapshot_sha256"],
        "assetPaths": json.loads(row["asset_paths_json"]),
        "notices": json.loads(row["notices_json"]),
    }


def course_slug(connection: sqlite3.Connection, slug: str) -> dict | None:
    row = connection.execute(
        "SELECT course_id, status FROM collections WHERE slug = ?",
        (slug,),
    ).fetchone()
    if row is None or row["status"] != "ready" or row["course_id"] is None:
        return None
    return reconstruct_course(connection, row["course_id"])


def reconstruct_course(connection: sqlite3.Connection, course_id: str) -> dict:
    course = connection.execute(
        "SELECT * FROM courses WHERE course_id = ?",
        (course_id,),
    ).fetchone()
    if course is None:
        raise KeyError(course_id)
    settings = {}
    for row in connection.execute(
        """
        SELECT setting_key, value_json FROM course_settings
        WHERE course_id = ? ORDER BY rowid
        """,
        (course_id,),
    ):
        settings[row["setting_key"]] = json.loads(row["value_json"])
    node_rows = list(
        connection.execute(
            """
            SELECT * FROM content_nodes
            WHERE course_id = ?
            ORDER BY placement, position, rowid
            """,
            (course_id,),
        )
    )
    slides = group_rows(
        connection.execute(
            """
            SELECT * FROM slides WHERE course_id = ?
            ORDER BY node_id, position
            """,
            (course_id,),
        ),
        "node_id",
    )
    question_rows = list(
        connection.execute(
            """
            SELECT * FROM questions WHERE course_id = ?
            ORDER BY node_id, position
            """,
            (course_id,),
        )
    )
    choice_rows = group_rows(
        connection.execute(
            """
            SELECT * FROM choices WHERE course_id = ?
            ORDER BY question_id, position
            """,
            (course_id,),
        ),
        "question_id",
    )
    questions = {}
    for row in question_rows:
        question = json.loads(row["question_json"])
        question["id"] = row["question_id"]
        question["prompt"] = row["prompt"]
        question["answer"] = row["answer_index"]
        question["explanation"] = row["explanation"]
        question["options"] = [
            choice["choice_text"] for choice in choice_rows.get(row["question_id"], [])
        ]
        questions.setdefault(row["node_id"], []).append(question)
    source_rows = group_rows(
        connection.execute(
            """
            SELECT * FROM sources WHERE course_id = ?
            ORDER BY node_id, position
            """,
            (course_id,),
        ),
        "node_id",
    )
    shells = {}
    for row in node_rows:
        shells[row["node_id"]] = shell_node(
            row,
            slides.get(row["node_id"], []),
            questions.get(row["node_id"], []),
            source_rows.get(row["node_id"], []),
        )
    children_by_parent = {}
    for row in node_rows:
        children_by_parent.setdefault(row["parent_id"], []).append(row)
    for siblings in children_by_parent.values():
        siblings.sort(key=lambda item: item["position"])

    def attach(parent_id, placement=None):
        built = []
        for row in children_by_parent.get(parent_id, []):
            if placement is not None and row["placement"] != placement:
                continue
            node = shells[row["node_id"]]
            if row["kind"] == "section":
                node["children"] = attach(row["node_id"])
            built.append(node)
        return built

    sections = attach(None, "tree")
    finals = attach(None, "final")
    if len(finals) != 1:
        raise ValueError(f"{course_id} has no final quiz in the database.")
    final_quiz = finals[0]
    return {
        "schemaVersion": course["schema_version"],
        "id": course["course_id"],
        "title": course["title"],
        "description": course["description"],
        "sections": sections,
        "settings": settings,
        "finalQuiz": final_quiz,
    }


def group_rows(rows, key: str) -> dict:
    grouped = {}
    for row in rows:
        grouped.setdefault(row[key], []).append(row)
    return grouped


def shell_node(row, slide_rows, question_list, source_list) -> dict:
    node = json.loads(row["node_json"])
    node["id"] = row["node_id"]
    node["type"] = row["kind"]
    node["title"] = row["title"]
    assign_optional(node, "optional", row["optional_flag"])
    assign_optional(node, "collapsed", row["collapsed_flag"])
    assign_value(node, "skill", row["skill"])
    assign_value(node, "minutes", row["minutes"])
    assign_value(node, "guideOrder", row["guide_order"])
    assign_json(node, "sourceIds", row["source_ids_json"])
    assign_json(node, "objectives", row["objectives_json"])
    assign_json(node, "studyGuide", row["study_guide_json"])
    if source_list:
        node["sources"] = [
            {"title": source["title"], "url": source["url"]} for source in source_list
        ]
    else:
        node.pop("sources", None)
    if row["kind"] == "section":
        node["children"] = []
        node.pop("slides", None)
        node.pop("questions", None)
    elif row["kind"] == "slides":
        node.pop("children", None)
        node.pop("questions", None)
        node["slides"] = [slide_from_row(slide) for slide in slide_rows]
    else:
        node.pop("children", None)
        node.pop("slides", None)
        node["questions"] = question_list
    return node


def slide_from_row(row) -> dict:
    slide = json.loads(row["slide_json"])
    slide["id"] = row["slide_id"]
    slide["title"] = row["title"]
    slide["body"] = row["body"]
    return slide


def assign_optional(node: dict, key: str, flag_value) -> None:
    if flag_value is None:
        node.pop(key, None)
        return
    node[key] = bool(flag_value)


def assign_value(node: dict, key: str, value) -> None:
    if value is None:
        node.pop(key, None)
        return
    node[key] = value


def assign_json(node: dict, key: str, raw) -> None:
    if raw is None:
        node.pop(key, None)
        return
    node[key] = json.loads(raw)


def verify_content(connection: sqlite3.Connection, root: Path | None = None) -> list[str]:
    """Return human-readable mismatches. An empty list means the import matches the files."""
    base = root or ROOT
    errors = []
    catalog = load_catalog(base)
    stored = catalog_document(connection)
    if stored["collections"] != catalog["collections"]:
        errors.append(
            "Catalog rows do not match content/catalog.json: "
            + first_difference(catalog["collections"], stored["collections"])
        )
    ready = [entry for entry in catalog["collections"] if entry["status"] == "ready"]
    empty = [entry for entry in catalog["collections"] if entry["status"] == "empty"]
    if len(empty) != 2:
        errors.append(f"Expected 2 empty source repositories, found {len(empty)}.")
    for entry in empty:
        course_count = connection.execute(
            "SELECT COUNT(*) AS n FROM courses WHERE slug = ?",
            (entry["slug"],),
        ).fetchone()["n"]
        if course_count:
            errors.append(f"{entry['slug']} is an empty source but has course rows.")
        if entry["counts"]["lessons"] != 0:
            errors.append(f"{entry['slug']} should not invent lessons.")
    for entry in ready:
        path = base / entry["course"]
        document = path.read_text(encoding="utf-8")
        original = json.loads(document)
        row = connection.execute(
            "SELECT document_json FROM courses WHERE course_id = ?",
            (entry["courseId"],),
        ).fetchone()
        if row is None:
            errors.append(f"{entry['slug']} was not imported.")
            continue
        if row["document_json"] != document:
            errors.append(f"{entry['slug']} source snapshot in SQLite does not match the file.")
        rebuilt = reconstruct_course(connection, entry["courseId"])
        if rebuilt != original:
            errors.append(
                f"{entry['slug']} reconstructed content does not match its JSON file: "
                f"{first_difference(original, rebuilt)}"
            )
        counts = connection.execute(
            """
            SELECT
              (SELECT COUNT(*) FROM content_nodes
                WHERE course_id = ? AND kind = 'section') AS sections,
              (SELECT COUNT(*) FROM content_nodes
                WHERE course_id = ? AND kind = 'slides') AS lessons,
              (SELECT COUNT(*) FROM slides WHERE course_id = ?) AS slides,
              (SELECT COUNT(*) FROM content_nodes
                WHERE course_id = ? AND kind = 'quiz') AS quizzes,
              (SELECT COUNT(*) FROM questions WHERE course_id = ?) AS questions
            """,
            (entry["courseId"],) * 5,
        ).fetchone()
        expected = entry["counts"]
        actual = {
            "sections": counts["sections"],
            "lessons": counts["lessons"],
            "slides": counts["slides"],
            "quizzes": counts["quizzes"],
            "questions": counts["questions"],
        }
        if actual != expected:
            errors.append(f"{entry['slug']} counts {actual} != {expected}.")
    return errors
