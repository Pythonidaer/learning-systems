"""Learner notes, viewed slides, completion, and quiz attempts."""

from __future__ import annotations

import json
import math
import sqlite3


class ProgressError(ValueError):
    """A progress document failed validation."""


def read_progress(connection: sqlite3.Connection) -> dict:
    courses = {}
    course_rows = connection.execute(
        "SELECT course_id, last_node_id, slide, outline_json FROM learner_courses ORDER BY rowid"
    )
    for course in course_rows:
        records = {}
        record_rows = connection.execute(
            """
            SELECT node_id, completed, notes FROM learner_records
            WHERE course_id = ? ORDER BY rowid
            """,
            (course["course_id"],),
        )
        for record in record_rows:
            seen_rows = connection.execute(
                """
                SELECT slide_id FROM learner_seen_slides
                WHERE course_id = ? AND node_id = ?
                ORDER BY position
                """,
                (course["course_id"], record["node_id"]),
            )
            attempt_rows = connection.execute(
                """
                SELECT score, passed, attempted_at FROM quiz_attempts
                WHERE course_id = ? AND node_id = ?
                ORDER BY position
                """,
                (course["course_id"], record["node_id"]),
            )
            records[record["node_id"]] = {
                "completed": record["completed"] == 1,
                "notes": record["notes"],
                "seen": [row["slide_id"] for row in seen_rows],
                "attempts": [
                    {
                        "score": json_number(row["score"]),
                        "at": row["attempted_at"],
                        "passed": row["passed"] == 1,
                    }
                    for row in attempt_rows
                ],
            }
        courses[course["course_id"]] = {
            "records": records,
            "last": course["last_node_id"],
            "slide": course["slide"],
            "outline": json.loads(course["outline_json"]),
        }
    return {"schemaVersion": 1, "courses": courses}


def replace_progress(connection: sqlite3.Connection, raw) -> dict:
    state = sanitize_progress(raw)
    connection.execute("BEGIN IMMEDIATE")
    try:
        connection.execute("DELETE FROM learner_courses")
        write_state(connection, state)
        connection.execute("COMMIT")
    except Exception:
        connection.execute("ROLLBACK")
        raise
    return state


def import_backup(connection: sqlite3.Connection, raw) -> dict:
    """Replace matching course records and keep courses absent from the backup."""
    incoming = sanitize_progress(raw)
    connection.execute("BEGIN IMMEDIATE")
    try:
        current = read_progress(connection)
        for course_id, course_state in incoming["courses"].items():
            current["courses"][course_id] = course_state
        connection.execute("DELETE FROM learner_courses")
        write_state(connection, current)
        connection.execute("COMMIT")
    except Exception:
        connection.execute("ROLLBACK")
        raise
    return current


def write_state(connection: sqlite3.Connection, state: dict) -> None:
    for course_id, course_state in state["courses"].items():
        connection.execute(
            """
            INSERT INTO learner_courses (course_id, last_node_id, slide, outline_json)
            VALUES (?, ?, ?, ?)
            """,
            (
                course_id,
                course_state["last"],
                course_state["slide"],
                json.dumps(course_state["outline"], ensure_ascii=False, separators=(",", ":")),
            ),
        )
        for node_id, record in course_state["records"].items():
            connection.execute(
                """
                INSERT INTO learner_records (course_id, node_id, completed, notes)
                VALUES (?, ?, ?, ?)
                """,
                (course_id, node_id, 1 if record["completed"] else 0, record["notes"]),
            )
            connection.executemany(
                """
                INSERT INTO learner_seen_slides (course_id, node_id, slide_id, position)
                VALUES (?, ?, ?, ?)
                """,
                [
                    (course_id, node_id, slide_id, position)
                    for position, slide_id in enumerate(record["seen"])
                ],
            )
            connection.executemany(
                """
                INSERT INTO quiz_attempts (
                  course_id, node_id, position, score, passed, attempted_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        course_id,
                        node_id,
                        position,
                        attempt["score"],
                        1 if attempt["passed"] else 0,
                        attempt["at"],
                    )
                    for position, attempt in enumerate(record["attempts"])
                ],
            )


def sanitize_progress(raw) -> dict:
    """Match the browser backup cleaner so local and static records stay compatible."""
    if (
        not isinstance(raw, dict)
        or type(raw.get("schemaVersion")) is not int
        or raw.get("schemaVersion") != 1
        or not isinstance(raw.get("courses"), dict)
    ):
        raise ProgressError("Choose a Learning Systems backup file.")
    courses = {}
    for course_id, course_state in list(raw["courses"].items())[:100]:
        if not isinstance(course_id, str) or len(course_id) > 500:
            continue
        if not isinstance(course_state, dict):
            continue
        records = {}
        raw_records = course_state.get("records") or {}
        if isinstance(raw_records, dict):
            for node_id, record in list(raw_records.items())[:20000]:
                if not isinstance(node_id, str) or len(node_id) > 500:
                    continue
                records[node_id] = clean_record(record)
        last = course_state.get("last")
        slide = course_state.get("slide")
        courses[course_id] = {
            "records": records,
            "last": last if isinstance(last, str) else "",
            "slide": slide if type(slide) is int and slide >= 0 else 0,
            "outline": clean_outline(course_state.get("outline")),
        }
    return {"schemaVersion": 1, "courses": courses}


def clean_outline(raw) -> dict:
    if not isinstance(raw, dict):
        return {}
    return {
        key: value
        for key, value in raw.items()
        if isinstance(key, str) and len(key) <= 500 and isinstance(value, bool)
    }


def clean_record(raw) -> dict:
    record = raw if isinstance(raw, dict) else {}
    seen = []
    if isinstance(record.get("seen"), list):
        for value in record["seen"][:20000]:
            if isinstance(value, str) and value not in seen and len(value) <= 500:
                seen.append(value)
    attempts = []
    if isinstance(record.get("attempts"), list):
        for attempt in record["attempts"]:
            if not isinstance(attempt, dict):
                continue
            score = attempt.get("score")
            taken_at = attempt.get("at")
            if not is_score(score) or not isinstance(taken_at, str):
                continue
            attempts.append(
                {
                    "score": json_number(score),
                    "at": taken_at[:100],
                    "passed": attempt.get("passed") is True,
                }
            )
    notes = record.get("notes")
    return {
        "completed": record.get("completed") is True,
        "notes": notes[:20000] if isinstance(notes, str) else "",
        "seen": seen,
        "attempts": attempts[-1000:],
    }


def is_score(value) -> bool:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    return math.isfinite(value) and 0 <= value <= 100


def json_number(value):
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value
