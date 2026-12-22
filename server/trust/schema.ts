export const trustSchema = `
CREATE TABLE IF NOT EXISTS profile_checks (
  id TEXT PRIMARY KEY,
  person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('pending','approved','declined','revoked','cancelled')),
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  proof TEXT UNIQUE,
  created_at TEXT NOT NULL,
  note TEXT,
  decided_at TEXT,
  CHECK((status='pending' AND proof IS NOT NULL AND decided_at IS NULL)
     OR (status!='pending' AND proof IS NULL AND decided_at IS NOT NULL))
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS current_profile_check ON profile_checks(person)
  WHERE status IN ('pending','approved');
CREATE INDEX IF NOT EXISTS member_profile_checks ON profile_checks(person,created_at DESC);
CREATE INDEX IF NOT EXISTS check_queue ON profile_checks(status,created_at);

CREATE TABLE IF NOT EXISTS support_cases (
  id TEXT PRIMARY KEY,
  person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  topic TEXT NOT NULL CHECK(topic IN ('privacy','safety','payment','account')),
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  answer TEXT,
  resolved_at TEXT,
  CHECK((answer IS NULL)=(resolved_at IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS member_support ON support_cases(person,created_at DESC);
CREATE INDEX IF NOT EXISTS support_queue ON support_cases(resolved_at,created_at);

CREATE TABLE IF NOT EXISTS closed_members (
  person TEXT PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
  closed_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS retired_handles (
  digest TEXT PRIMARY KEY CHECK(length(digest)=64)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS operator_closures (
  collab TEXT PRIMARY KEY REFERENCES collabs(id),
  report TEXT NOT NULL UNIQUE REFERENCES reports(id),
  prior_stage TEXT NOT NULL CHECK(prior_stage IN ('active','submitted')),
  version INTEGER NOT NULL CHECK(version>1),
  reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 10 AND 1000),
  closed_at TEXT NOT NULL
) STRICT;
`
