export const schema = `
CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  email TEXT COLLATE NOCASE UNIQUE,
  password TEXT,
  handle TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK(role IN ('creator','brand')),
  demo INTEGER NOT NULL DEFAULT 0,
  fields TEXT NOT NULL CHECK (json_valid(fields)),
  created_at TEXT NOT NULL,
  CHECK ((demo = 1 AND email IS NULL AND password IS NULL)
      OR (demo = 0 AND email IS NOT NULL AND password IS NOT NULL))
) STRICT;

CREATE TABLE IF NOT EXISTS sessions (
  digest TEXT PRIMARY KEY,
  person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(person);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);

CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  image BLOB NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS media_owner ON media(owner);

CREATE TABLE IF NOT EXISTS briefs (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES people(id),
  body TEXT NOT NULL CHECK (json_valid(body)),
  created_at TEXT NOT NULL,
  closed INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX IF NOT EXISTS brief_owner ON briefs(owner);

CREATE TABLE IF NOT EXISTS collabs (
  id TEXT PRIMARY KEY,
  sender TEXT NOT NULL REFERENCES people(id),
  recipient TEXT NOT NULL REFERENCES people(id),
  brief TEXT REFERENCES briefs(id),
  title TEXT NOT NULL,
  version INTEGER NOT NULL CHECK(version > 0),
  updated_at TEXT NOT NULL,
  stage TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  CHECK(sender != recipient),
  UNIQUE(brief, sender)
) STRICT;
CREATE INDEX IF NOT EXISTS outbox ON collabs(sender, updated_at DESC);
CREATE INDEX IF NOT EXISTS inbox ON collabs(recipient, updated_at DESC);
CREATE INDEX IF NOT EXISTS completed ON collabs(stage);
CREATE UNIQUE INDEX IF NOT EXISTS single_pending_pitch ON collabs(sender,recipient,lower(title))
  WHERE brief IS NULL AND stage='pending';

CREATE TABLE IF NOT EXISTS events (
  collab TEXT NOT NULL REFERENCES collabs(id),
  version INTEGER NOT NULL,
  actor TEXT NOT NULL REFERENCES people(id),
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  PRIMARY KEY(collab,version)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS one_review ON events(collab,actor) WHERE action='review';
CREATE INDEX IF NOT EXISTS reviews ON events(action,at);

CREATE TABLE IF NOT EXISTS seen (
  person TEXT NOT NULL REFERENCES people(id),
  collab TEXT NOT NULL REFERENCES collabs(id),
  version INTEGER NOT NULL,
  PRIMARY KEY(person,collab)
) STRICT;
CREATE TABLE IF NOT EXISTS saved (
  person TEXT NOT NULL REFERENCES people(id),
  target TEXT NOT NULL,
  PRIMARY KEY(person,target)
) STRICT;
CREATE TABLE IF NOT EXISTS blocks (
  person TEXT NOT NULL REFERENCES people(id),
  target TEXT NOT NULL REFERENCES people(id),
  CHECK(person != target),
  PRIMARY KEY(person,target)
) STRICT;
CREATE INDEX IF NOT EXISTS blocked_by ON blocks(target);
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  author TEXT NOT NULL REFERENCES people(id),
  target TEXT NOT NULL REFERENCES people(id),
  reason TEXT NOT NULL,
  collab TEXT REFERENCES collabs(id),
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  CHECK(author != target)
) STRICT;
CREATE INDEX IF NOT EXISTS report_queue ON reports(resolved_at,created_at);
PRAGMA user_version = 1;
`

export const recoverySchema = `
CREATE TABLE IF NOT EXISTS recovery (
  person TEXT PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
  digest TEXT NOT NULL,
  issued_at TEXT NOT NULL
) STRICT;
PRAGMA user_version = 2;
`

export const moderationSchema = `
CREATE TABLE IF NOT EXISTS restrictions (
  report TEXT PRIMARY KEY REFERENCES reports(id),
  person TEXT NOT NULL REFERENCES people(id),
  restricted_at TEXT NOT NULL,
  reinstated_at TEXT
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS current_restriction ON restrictions(person) WHERE reinstated_at IS NULL;
PRAGMA user_version = 3;
`
