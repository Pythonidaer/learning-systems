"""Local SQLite import, learner records, and same-origin API."""

from hashlib import sha256
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from server.content import import_content, reconstruct_course, verify_content
from server.db import apply_migrations, connect
from server.learner import import_backup, read_progress, replace_progress
from server.local_server import make_server


def lesson_outline(course):
    outline = []

    def walk(nodes, parents):
        for index, node in enumerate(nodes):
            if node["type"] == "section":
                outline.append(("section", tuple(parents), index, node["id"]))
                walk(node["children"], parents + (node["id"],))
                continue
            slide_ids = [slide["id"] for slide in node.get("slides") or []]
            question_ids = [question["id"] for question in node.get("questions") or []]
            outline.append(
                (node["type"], tuple(parents), index, node["id"], tuple(slide_ids), tuple(question_ids))
            )

    walk(course["sections"], ())
    final_quiz = course["finalQuiz"]
    outline.append(
        (
            "final",
            (),
            0,
            final_quiz["id"],
            tuple(question["id"] for question in final_quiz["questions"]),
        )
    )
    return outline


class LocalDatabaseTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.database = Path(self.temporary.name) / "learning-systems.sqlite"
        self.connection = connect(self.database)
        apply_migrations(self.connection)
        import_content(self.connection, ROOT)

    def tearDown(self):
        self.connection.close()
        self.temporary.cleanup()

    def test_import_matches_files_and_preserves_hierarchy(self):
        errors = verify_content(self.connection, ROOT)
        self.assertEqual(errors, [])
        clean = json.loads((ROOT / "content/courses/clean-code.json").read_text(encoding="utf-8"))
        rebuilt = reconstruct_course(self.connection, clean["id"])
        self.assertEqual(lesson_outline(rebuilt), lesson_outline(clean))
        titles = [
            row["title"]
            for row in self.connection.execute(
                """
                SELECT title FROM slides
                WHERE course_id = ? AND node_id = 'ch02-overview'
                ORDER BY position
                """,
                (clean["id"],),
            )
        ]
        original = next(
            node["slides"][0]["title"]
            for section in clean["sections"]
            for node in section["children"]
            if node["id"] == "ch02-overview"
        )
        self.assertEqual(titles[0], original)
        empty = self.connection.execute(
            """
            SELECT slug FROM collections WHERE status = 'empty' ORDER BY migration
            """
        ).fetchall()
        self.assertEqual(
            [row["slug"] for row in empty],
            ["learning-design", "interaction-design"],
        )
        for slug in ("learning-design", "interaction-design"):
            count = self.connection.execute(
                "SELECT COUNT(*) AS n FROM courses WHERE slug = ?",
                (slug,),
            ).fetchone()["n"]
            self.assertEqual(count, 0)

    def test_repeat_import_keeps_learner_rows_and_source_bytes(self):
        json_course = json.loads((ROOT / "content/courses/json.json").read_text(encoding="utf-8"))
        http_course = json.loads((ROOT / "content/courses/http.json").read_text(encoding="utf-8"))
        before = {
            path.name: sha256(path.read_bytes()).hexdigest()
            for path in (ROOT / "content/courses").glob("*.json")
        }
        replace_progress(
            self.connection,
            {
                "schemaVersion": 1,
                "courses": {
                    json_course["id"]: {
                        "records": {
                            "start": {
                                "notes": "JSON note",
                                "completed": True,
                                "seen": ["start-s1"],
                                "attempts": [],
                            }
                        },
                        "last": "start",
                        "slide": 1,
                        "outline": {"m1": True},
                    },
                    http_course["id"]: {
                        "records": {
                            "start": {
                                "notes": "HTTP note",
                                "completed": False,
                                "seen": [],
                                "attempts": [
                                    {"score": 80, "at": "2026-01-01T00:00:00Z", "passed": True}
                                ],
                            }
                        }
                    },
                },
            },
        )
        slide_count = self.connection.execute("SELECT COUNT(*) AS n FROM slides").fetchone()["n"]
        self.connection.close()
        self.connection = connect(self.database)
        restored = read_progress(self.connection)
        self.assertEqual(restored["courses"][json_course["id"]]["records"]["start"]["notes"], "JSON note")
        self.assertEqual(restored["courses"][http_course["id"]]["records"]["start"]["notes"], "HTTP note")
        self.assertEqual(
            restored["courses"][http_course["id"]]["records"]["start"]["attempts"][0]["score"],
            80,
        )
        import_content(self.connection, ROOT)
        self.assertEqual(
            self.connection.execute("SELECT COUNT(*) AS n FROM slides").fetchone()["n"],
            slide_count,
        )
        self.assertEqual(verify_content(self.connection, ROOT), [])
        kept = read_progress(self.connection)
        self.assertEqual(kept["courses"][json_course["id"]]["records"]["start"]["notes"], "JSON note")
        self.assertEqual(kept["courses"][json_course["id"]]["records"]["start"]["seen"], ["start-s1"])
        self.assertEqual(kept["courses"][http_course["id"]]["records"]["start"]["notes"], "HTTP note")
        after = {
            path.name: sha256(path.read_bytes()).hexdigest()
            for path in (ROOT / "content/courses").glob("*.json")
        }
        self.assertEqual(before, after)

    def test_backup_import_merges_and_rejects_invalid_files(self):
        json_course = json.loads((ROOT / "content/courses/json.json").read_text(encoding="utf-8"))
        replace_progress(
            self.connection,
            {
                "schemaVersion": 1,
                "courses": {
                    json_course["id"]: {"records": {"start": {"notes": "Keep me"}}}
                },
            },
        )
        imported = import_backup(
            self.connection,
            {
                "schemaVersion": 1,
                "courses": {
                    "other-course": {"records": {"lesson": {"notes": "Imported", "completed": True}}}
                },
            },
        )
        self.assertEqual(imported["courses"][json_course["id"]]["records"]["start"]["notes"], "Keep me")
        self.assertEqual(imported["courses"]["other-course"]["records"]["lesson"]["notes"], "Imported")
        self.assertTrue(imported["courses"]["other-course"]["records"]["lesson"]["completed"])
        with self.assertRaises(ValueError):
            import_backup(self.connection, {"schemaVersion": 99, "courses": {}})
        self.assertEqual(
            read_progress(self.connection)["courses"][json_course["id"]]["records"]["start"]["notes"],
            "Keep me",
        )

    def test_api_reads_sqlite_and_rejects_cross_origin_writes(self):
        json_course = json.loads((ROOT / "content/courses/json.json").read_text(encoding="utf-8"))
        self.connection.execute(
            "UPDATE slides SET title = ? WHERE course_id = ? AND slide_id = ?",
            ("Stored in SQLite", json_course["id"], "start-s1"),
        )
        server = make_server(0, self.database)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        port = server.server_address[1]
        try:
            home = self.request(port, "GET", "/")
            self.assertIn(b'window.learningSystemsMode="sqlite"', home)
            catalog = json.loads(self.request(port, "GET", "/api/catalog"))
            self.assertEqual(len(catalog["collections"]), 13)
            course = json.loads(self.request(port, "GET", "/api/courses/json"))
            self.assertEqual(course["sections"][0]["children"][0]["slides"][0]["title"], "Stored in SQLite")
            self.assertNotIn(b"Stored in SQLite", (ROOT / "content/courses/json.json").read_bytes())
            saved = {
                "schemaVersion": 1,
                "courses": {
                    course["id"]: {
                        "records": {
                            "start": {
                                "notes": "API note",
                                "seen": ["start-s1"],
                                "completed": False,
                                "attempts": [
                                    {"score": 100, "passed": True, "at": "2026-02-02T00:00:00Z", "correct": 4}
                                ],
                            }
                        },
                        "last": "start",
                        "slide": 0,
                    }
                },
            }
            self.request(port, "PUT", "/api/progress", saved)
            self.stop_server(server, thread)
            reopened = connect(self.database)
            try:
                progress = read_progress(reopened)
            finally:
                reopened.close()
            record = progress["courses"][course["id"]]["records"]["start"]
            self.assertEqual(record["notes"], "API note")
            self.assertEqual(record["seen"], ["start-s1"])
            self.assertEqual(record["attempts"][0]["score"], 100)
            self.assertNotIn("correct", record["attempts"][0])
            server = make_server(0, self.database)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            port = server.server_address[1]
            merged = json.loads(
                self.request(
                    port,
                    "POST",
                    "/api/progress/import",
                    {
                        "schemaVersion": 1,
                        "courses": {
                            "second-course": {"records": {"lesson": {"notes": "Merged"}}}
                        },
                    },
                )
            )
            self.assertEqual(merged["courses"][course["id"]]["records"]["start"]["notes"], "API note")
            self.assertEqual(merged["courses"]["second-course"]["records"]["lesson"]["notes"], "Merged")
            with self.assertRaises(urllib.error.HTTPError) as rejected:
                self.request(
                    port,
                    "PUT",
                    "/api/progress",
                    {"schemaVersion": 2, "courses": {}},
                )
            self.assertEqual(rejected.exception.code, 400)
            still = json.loads(self.request(port, "GET", "/api/progress"))
            self.assertEqual(still["courses"][course["id"]]["records"]["start"]["notes"], "API note")
            with self.assertRaises(urllib.error.HTTPError) as forbidden:
                self.request(
                    port,
                    "PUT",
                    "/api/progress",
                    {"schemaVersion": 1, "courses": {}},
                    origin="https://evil.example",
                )
            self.assertEqual(forbidden.exception.code, 403)
            missing = self.request(port, "GET", "/api/courses/learning-design")
            self.assertIn(b"not found", missing.lower())
        finally:
            self.stop_server(server, thread)

    def stop_server(self, server, thread):
        server.shutdown()
        thread.join(timeout=5)
        server.server_close()

    def request(self, port, method, path, payload=None, origin=None):
        data = None
        headers = {"Host": f"127.0.0.1:{port}"}
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        headers["Origin"] = origin or f"http://127.0.0.1:{port}"
        request = urllib.request.Request(
            f"http://127.0.0.1:{port}{path}",
            data=data,
            headers=headers,
            method=method,
        )
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            body = error.read()
            error.close()
            if error.code == 404 and path.endswith("learning-design"):
                return body
            raise


if __name__ == "__main__":
    unittest.main()
