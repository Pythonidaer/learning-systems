-- Local studio schema, version 1.
-- These migrations are separate from the repository content migrations in /migrations.

CREATE TABLE IF NOT EXISTS collections (
  slug TEXT PRIMARY KEY,
  migration INTEGER NOT NULL UNIQUE,
  repository TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ready', 'empty')),
  commit_sha TEXT,
  course_path TEXT,
  schema_version INTEGER,
  course_id TEXT,
  course_title TEXT,
  description TEXT,
  course_file TEXT,
  course_sha256 TEXT,
  snapshot_path TEXT,
  snapshot_sha256 TEXT,
  asset_paths_json TEXT NOT NULL DEFAULT '[]',
  notices_json TEXT NOT NULL DEFAULT '[]',
  counts_json TEXT NOT NULL DEFAULT '{}',
  catalog_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS courses (
  course_id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE REFERENCES collections (slug),
  schema_version INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  document_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS course_settings (
  course_id TEXT NOT NULL REFERENCES courses (course_id) ON DELETE CASCADE,
  setting_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  PRIMARY KEY (course_id, setting_key)
);

CREATE TABLE IF NOT EXISTS content_nodes (
  course_id TEXT NOT NULL REFERENCES courses (course_id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  parent_id TEXT,
  position INTEGER NOT NULL CHECK (position >= 0),
  kind TEXT NOT NULL CHECK (kind IN ('section', 'slides', 'quiz')),
  placement TEXT NOT NULL CHECK (placement IN ('tree', 'final')),
  title TEXT NOT NULL,
  optional_flag INTEGER CHECK (optional_flag IS NULL OR optional_flag IN (0, 1)),
  collapsed_flag INTEGER CHECK (collapsed_flag IS NULL OR collapsed_flag IN (0, 1)),
  skill TEXT,
  minutes INTEGER,
  guide_order INTEGER,
  source_ids_json TEXT,
  objectives_json TEXT,
  study_guide_json TEXT,
  node_json TEXT NOT NULL,
  PRIMARY KEY (course_id, node_id),
  FOREIGN KEY (course_id, parent_id) REFERENCES content_nodes (course_id, node_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE UNIQUE INDEX IF NOT EXISTS content_nodes_root_order
  ON content_nodes (course_id, placement, position)
  WHERE parent_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS content_nodes_child_order
  ON content_nodes (course_id, parent_id, position)
  WHERE parent_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS content_nodes_parent
  ON content_nodes (course_id, parent_id, position);

CREATE TABLE IF NOT EXISTS slides (
  course_id TEXT NOT NULL,
  slide_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  slide_json TEXT NOT NULL,
  PRIMARY KEY (course_id, slide_id),
  UNIQUE (course_id, node_id, position),
  FOREIGN KEY (course_id, node_id) REFERENCES content_nodes (course_id, node_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS questions (
  course_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  prompt TEXT NOT NULL,
  answer_index INTEGER NOT NULL CHECK (answer_index >= 0),
  explanation TEXT NOT NULL,
  question_json TEXT NOT NULL,
  PRIMARY KEY (course_id, question_id),
  UNIQUE (course_id, node_id, position),
  FOREIGN KEY (course_id, node_id) REFERENCES content_nodes (course_id, node_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS choices (
  course_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  choice_text TEXT NOT NULL,
  PRIMARY KEY (course_id, question_id, position),
  FOREIGN KEY (course_id, question_id) REFERENCES questions (course_id, question_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sources (
  course_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  PRIMARY KEY (course_id, node_id, position),
  FOREIGN KEY (course_id, node_id) REFERENCES content_nodes (course_id, node_id) ON DELETE CASCADE
);

-- Learner rows are namespaced by course id and lesson or quiz id.
-- They intentionally have no foreign key to course content, so importing
-- content again cannot erase notes, completion, or attempts.

CREATE TABLE IF NOT EXISTS learner_courses (
  course_id TEXT PRIMARY KEY,
  last_node_id TEXT NOT NULL DEFAULT '',
  slide INTEGER NOT NULL DEFAULT 0 CHECK (slide >= 0),
  outline_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS learner_records (
  course_id TEXT NOT NULL REFERENCES learner_courses (course_id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 20000),
  PRIMARY KEY (course_id, node_id)
);

CREATE TABLE IF NOT EXISTS learner_seen_slides (
  course_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  slide_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  PRIMARY KEY (course_id, node_id, slide_id),
  FOREIGN KEY (course_id, node_id) REFERENCES learner_records (course_id, node_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS quiz_attempts (
  course_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  score REAL NOT NULL CHECK (score >= 0 AND score <= 100),
  passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
  attempted_at TEXT NOT NULL CHECK (length(attempted_at) <= 100),
  PRIMARY KEY (course_id, node_id, position),
  FOREIGN KEY (course_id, node_id) REFERENCES learner_records (course_id, node_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS content_imports (
  id INTEGER PRIMARY KEY,
  imported_at TEXT NOT NULL,
  ready_courses INTEGER NOT NULL,
  empty_courses INTEGER NOT NULL
);

PRAGMA user_version = 1;
