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

Open http://localhost:4173. The hosted application is static and has no runtime dependencies on Node, Python, GitHub or an API server. Marked is bundled with its license.

## What moved

The 13 ordered migration definitions are in `migrations/`. Eleven contain pinned course imports; two explicitly record empty repositories. `lms-demo` is the **TypeScript** course, not a generic demo.

| Source repository | Lessons | Slides | Quizzes, including final | Status |
| --- | ---: | ---: | ---: | --- |
| lms-demo | 40 | 200 | 21 | Imported |
| react-lms | 35 | 175 | 36 | Imported |
| nextjs-lms | 503 | 3,906 | 6 | Imported |
| graphql-lms | 38 | 442 | 7 | Imported |
| json-lms | 20 | 195 | 7 | Imported |
| http-lms | 415 | 3,519 | 9 | Imported |
| api-lms | 195 | 1,084 | 9 | Imported |
| content-design-lms | 26 | 139 | 4 | Imported |
| learning-design-lms | 0 | 0 | 0 | Empty source |
| interaction-design-lms | 0 | 0 | 0 | Empty source |
| information-architecture-lms | 59 | 429 | 11 | Imported |
| atomic-design-lms | 36 | 110 | 1 | Imported |
| clean-code-lms | 330 | 1,038 | 16 | Imported |
| **Total** | **1,697** | **11,237** | **127** | **647 questions** |

Course JSON is byte-for-byte identical to the pinned source, with Next.js's original gzip decoded. Node IDs, hierarchy, ordering, source links, optional flags, settings, slides, examples, questions, answers and explanations remain intact. The studio uses a shared visual theme while respecting assessment thresholds, retake settings and unlock settings. Course data is fetched only when its collection is selected.

All **747 original tracked files** are also retained in `source-snapshots/<repository>.tar.gz`, with per-file SHA-256 inventories. The snapshots contain the original interfaces, builders, curriculum files, source documentation, notices, tests, examples and optional server/voice implementations. Extract one with `tar -xzf source-snapshots/clean-code-lms.tar.gz -C <empty-directory>`. No original repository was edited, deleted or archived, and Git history remains in the originals.

## Repository layout

- `web/`: shared HTML, CSS, Markdown renderer, progress storage and learner runtime.
- `content/courses/`: original course JSON; edit here for future curriculum changes.
- `content/assets/`: preserved media with repository-specific paths.
- `content/notices/`: original attribution and license files.
- `content/catalog.json`: import ledger, course metadata, counts, source commits and checksums.
- `migrations/`: one pinned migration definition for each of the 13 source repositories.
- `source-snapshots/`: original tracked files and SHA-256 inventories.
- `scripts/migrate.py`: reproducible migration runner; reads sources without executing them.
- `scripts/verify.py`: offline byte-level migration verification.
- `scripts/build.py`: builds `dist/` using only `web/` and `content/`.
- `tests/`: course integrity, storage and DOM integration checks.

## Verify or rerun migrations

```sh
npm run verify:migrations
npm test
npm run build

# Recreate every import from its pinned GitHub commit (requires Git and network access).
python3 scripts/migrate.py

# Recreate just one course, retaining the other catalog entries.
python3 scripts/migrate.py --only clean-code-lms

# Use existing read-only source checkouts instead of cloning.
python3 scripts/migrate.py --source-root /path/to/source-checkouts

# Verify exact reproducibility without writing files.
python3 scripts/migrate.py --check --source-root /path/to/source-checkouts
```

Rerunning a migration intentionally replaces its imported course with the pinned original. Save later curriculum edits in Git before rerunning. `verify.py` compares against the migration baseline, so deliberate course edits require updating the baseline or treating a mismatch as expected. Empty-source definitions stay empty until a real source commit and course path are supplied; no curriculum is invented.

## Learning studio

Select a collection from the library or sidebar. Expand nested chapters, search lesson titles, move through slides, complete lessons after viewing their slides, and take the original quizzes with feedback. The URL stores the collection, lesson and slide so a lesson can be bookmarked. On mobile, **Contents** opens the outline. **Course library → Your workspace** opens backups, reports and course text export on any screen size.

Notes, viewed slides, completion and quiz attempts are stored in this browser under course and lesson IDs. **Workspace → Download backup** exports these records, and **Import backup** moves them between browsers. Import replaces matching course records and retains unrelated courses. Backups contain personal notes; they are not committed to this repository. CSV reports exclude notes and escape spreadsheet formulas. Completion is a browsing/assessment record, not proof of mastery.

The old sites have separate browser origins, so their local progress and notes cannot be read automatically. The repository migration transfers source data, not personal browser storage. The previous dummy prototype remains in the Site version history; its sample progress does not count as real course progress.

## Scope and attribution

Voice, server login and practice API servers are preserved in the source snapshots but are **not activated** in the static studio. Local practice instructions remain in the course material; server exercises may require the original practice server from the snapshot. No API keys are required and no billable calls occur. The hosted artifact excludes the source snapshots, original server implementations and development files.

Imported material retains its original notices and rights. This repository does not apply a new blanket license to third-party documentation or book content. See `content/notices/` and the original notices inside each snapshot. Course references are pinned source material, not a claim that all technical documentation is current.

Automated DOM checks do not establish full accessibility, physical-device behavior or real voice playback. Responsive review should include desktop, tablet, mobile and keyboard navigation.
