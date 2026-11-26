# Learning Systems

One repository for the TypeScript, React, Next.js, GraphQL, JSON, HTTP, API, content design, information architecture, Atomic Design and Clean Code courses, with a shared Swiss-style learning studio.

**Live studio:** https://learning-systems-swiss.codefolio-work.chatgpt.site (owner-private)

## Run locally

Requires Python 3.10+ and Node.js 22+ for development checks.

```sh
npm ci
npm run build
npm run dev
```

Open http://localhost:4173. The hosted application is static and has no runtime dependencies on Node, Python, GitHub or an API server. Marked is bundled with its license. Progress in that mode stays in the browser.

## Local SQLite studio

Use this when you want the same studio on your Mac with course content and learner records in a database you can open. It uses Python’s standard-library `sqlite3` module and does not add an ORM or a hosted database. The static site above is unchanged: `web/index.html` does not select database mode, and `npm run dev` still serves `dist/` with browser storage.

From the repository root:

```sh
python3 -m server setup
python3 -m server serve
```

`setup` creates the schema, applies `server/migrations/`, and imports `content/catalog.json` plus every course file. The two empty sources, Learning design and Interaction design, are recorded with no lessons. Run `setup` once. After that, start the studio with `python3 -m server serve`.

Open http://127.0.0.1:4174. The server listens on `127.0.0.1` only. The database file is:

`data/learning-systems.sqlite`

SQLite may also create `data/learning-systems.sqlite-wal` and `data/learning-systems.sqlite-shm` while the server is running. Those files, the database, its journal, and `data/backups/` are gitignored. They are not copied into `dist/`. Do not commit the database; it can contain personal notes.

The page talks to `/api/catalog`, `/api/courses/<slug>`, and `/api/progress` on the same origin. Those routes read and write SQLite. If a save fails, the studio shows the error. It does not quietly switch to browser storage. The hosted site’s browser storage cannot be read from this app. Move progress with a backup file instead.

Other commands:

```sh
python3 -m server init                 # schema only
python3 -m server import-content       # import or refresh course content
python3 -m server verify               # compare SQLite with the course files
python3 -m server backup-export        # write data/backups/learning-systems-backup.json
python3 -m server backup-import path/to/learning-systems-backup.json
```

`import-content` can be repeated. It replaces course rows and keeps notes, viewed slides, completion, and quiz attempts. `backup-import` replaces records for courses in the file and keeps other courses. The same merge is available from Workspace → Import backup while the local server is running. `npm run db:setup`, `npm run start:local`, `npm run db:verify`, `npm run db:backup`, and `npm run db:import-backup -- path/to/backup.json` call these commands.

### Inspect the database

With the server stopped, or while it is running (WAL mode allows a reader):

```sh
sqlite3 data/learning-systems.sqlite
```

You can also open that file in DB Browser for SQLite, TablePlus, or another SQLite viewer. Useful queries:

```sql
SELECT migration, slug, title, status, course_id
FROM collections
ORDER BY migration;

SELECT s.position, s.slide_id, s.title
FROM slides AS s
JOIN courses AS c ON c.course_id = s.course_id
WHERE c.slug = 'json' AND s.node_id = 'start'
ORDER BY s.position;

SELECT course_id, node_id, completed, notes
FROM learner_records
WHERE notes <> ''
ORDER BY course_id, node_id;

SELECT course_id, node_id, position, score, passed, attempted_at
FROM quiz_attempts
ORDER BY course_id, node_id, position;
```

`PRAGMA user_version;` reports the schema version. Content imports are recorded in `content_imports`. Schema files live in `server/migrations/` and are separate from the course migrations in `migrations/`.

## What moved

The 13 ordered migration definitions are in `migrations/`. Eleven contain pinned course imports; two explicitly record empty repositories. `lms-demo` is the **TypeScript** course, not a generic demo.

| Source repository            |   Lessons |     Slides | Quizzes, including final | Status            |
| ---------------------------- | --------: | ---------: | -----------------------: | ----------------- |
| lms-demo                     |        40 |        200 |                       21 | Imported          |
| react-lms                    |        35 |        175 |                       36 | Imported          |
| nextjs-lms                   |       503 |      3,906 |                        6 | Imported          |
| graphql-lms                  |        38 |        442 |                        7 | Imported          |
| json-lms                     |        20 |        195 |                        7 | Imported          |
| http-lms                     |       415 |      3,519 |                        9 | Imported          |
| api-lms                      |       195 |      1,084 |                        9 | Imported          |
| content-design-lms           |        26 |        139 |                        4 | Imported          |
| learning-design-lms          |         0 |          0 |                        0 | Empty source      |
| interaction-design-lms       |         0 |          0 |                        0 | Empty source      |
| information-architecture-lms |        59 |        429 |                       11 | Imported          |
| atomic-design-lms            |        36 |        110 |                        1 | Imported          |
| clean-code-lms               |       330 |      1,038 |                       16 | Imported          |
| **Total**                    | **1,697** | **11,237** |                  **127** | **647 questions** |

Course JSON is byte-for-byte identical to the pinned source, with Next.js's original gzip decoded. Node IDs, hierarchy, ordering, source links, optional flags, settings, slides, examples, questions, answers and explanations remain intact. The studio uses a shared visual theme while respecting assessment thresholds, retake settings and unlock settings. Course data is fetched only when its collection is selected.

All **747 original tracked files** are retained in `source-snapshots/<repository>.tar.gz`, with per-file SHA-256 inventories. The snapshots contain the original interfaces, builders, curriculum files, source documentation, notices, tests, examples and optional server/voice implementations. Extract one with `tar -xzf source-snapshots/clean-code-lms.tar.gz -C <empty-directory>`. Running the studio, importing SQLite, and building the static site use only files in this repository. The original GitHub repositories are not required and can be deleted.

## Repository layout

- `web/`: shared HTML, CSS, Markdown renderer, progress storage and learner runtime.
- `content/courses/`: original course JSON; edit here for future curriculum changes.
- `content/assets/`: preserved media with repository-specific paths.
- `content/notices/`: original attribution and license files.
- `content/catalog.json`: import ledger, course metadata, counts, source commits and checksums.
- `migrations/`: one definition for each of the 13 imported sources. These files record the original repository, commit, and course path. They do not contain the curriculum.
- `source-snapshots/`: original tracked files and SHA-256 inventories. This is the source used to restore a course.
- `scripts/migrate.py`: restores courses, assets, notices, and the catalog from `source-snapshots/`. It does not clone or contact GitHub.
- `scripts/verify.py`: offline byte-level migration verification.
- `scripts/build.py`: builds `dist/` using only `web/` and `content/`.
- `tests/`: course integrity, storage and DOM integration checks.

## Verify or rerun migrations

```sh
npm run lint
npm run format:check
npm run verify:migrations
npm test
npm run build

# Restore every course from the committed snapshots. No Git or network access is required.
python3 scripts/migrate.py

# Restore just one course, retaining the other catalog entries.
python3 scripts/migrate.py --only clean-code-lms

# Confirm the working tree matches the snapshots without writing files.
python3 scripts/migrate.py --check
```

`npm run lint` and `npm run format:check` use the JavaScript ESLint and Prettier base from [llm-instruction-toolkit](https://github.com/Pythonidaer/llm-instruction-toolkit/tree/4b204b81ca6140da1db90e4de8b9ad9767bbbd06/code-style-guide/eslint) commit `4b204b81ca6140da1db90e4de8b9ad9767bbbd06`. Those commands check browser scripts, CommonJS tests, configuration, HTML, CSS, and Markdown. They do not check Python. `scripts/migrate.py` and `scripts/verify.py` keep the repository's existing Python style.

Rerunning a migration replaces that course with the copy stored in its snapshot. Save later curriculum edits in Git before rerunning. `verify.py` compares against the migration baseline, so deliberate course edits require updating the baseline or treating a mismatch as expected. Learning design and Interaction design stay empty because this repository has no snapshot for them.

The local server and the production build do not run this migration. `python3 -m server setup` fills SQLite from `content/catalog.json` and `content/courses/`. `npm run build` publishes `web/` and `content/` to `dist/`. Either can be repeated on a new machine from this repository alone.

## Learning studio

Select a collection from the library or sidebar. Expand nested chapters, search lesson titles, move through slides, complete lessons after viewing their slides, and take the original quizzes with feedback. The URL stores the collection, lesson and slide so a lesson can be bookmarked. On mobile, **Contents** opens the outline. **Course library → Your workspace** opens backups, reports and course text export on any screen size.

Notes, viewed slides, completion and quiz attempts are stored in this browser under course and lesson IDs. **Workspace → Download backup** exports these records, and **Import backup** moves them between browsers. Import replaces matching course records and retains unrelated courses. Backups contain personal notes; they are not committed to this repository. CSV reports exclude notes and escape spreadsheet formulas. Completion is a browsing/assessment record, not proof of mastery.

The old sites have separate browser origins, so their local progress and notes cannot be read automatically. The repository migration transfers source data, not personal browser storage. The previous dummy prototype remains in the Site version history; its sample progress does not count as real course progress.

## Scope and attribution

Voice, server login and practice API servers are preserved in the source snapshots but are **not activated** in the static studio. Local practice instructions remain in the course material; server exercises may require the original practice server from the snapshot. No API keys are required and no billable calls occur. The hosted artifact excludes the source snapshots, original server implementations and development files.

Imported material retains its original notices and rights. This repository does not apply a new blanket license to third-party documentation or book content. See `content/notices/` and the original notices inside each snapshot. Course references are pinned source material, not a claim that all technical documentation is current.

Automated DOM checks do not establish full accessibility, physical-device behavior or real voice playback. Responsive review should include desktop, tablet, mobile and keyboard navigation.
