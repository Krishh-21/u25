export const securitySchema = `
CREATE TABLE IF NOT EXISTS secure_instance (
  id INTEGER PRIMARY KEY CHECK(id=1),
  origin TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS member_security (
  person TEXT PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
  email_verified_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS consents (
  person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  accepted_at TEXT NOT NULL,
  PRIMARY KEY(person, version)
) STRICT;

CREATE TABLE IF NOT EXISTS migration_proofs (
  person TEXT PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
  digest TEXT NOT NULL UNIQUE,
  expires INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS email_challenges (
  id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK(purpose IN ('signup','reset')),
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('brand','creator')),
  person TEXT REFERENCES people(id) ON DELETE CASCADE,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires INTEGER NOT NULL,
  UNIQUE(email, purpose)
) STRICT;
CREATE INDEX IF NOT EXISTS email_expiry ON email_challenges(expires);

CREATE TABLE IF NOT EXISTS mail_outbox (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('signup','reset','password','recovery','closed')),
  challenge TEXT UNIQUE REFERENCES email_challenges(id) ON DELETE CASCADE,
  attempts INTEGER NOT NULL DEFAULT 0,
  run_at INTEGER NOT NULL,
  failed INTEGER NOT NULL DEFAULT 0,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS mail_ready ON mail_outbox(failed,run_at);
CREATE INDEX IF NOT EXISTS mail_expiry ON mail_outbox(expires);

CREATE TABLE IF NOT EXISTS auth_limits (
  bucket TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  recent INTEGER NOT NULL,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS limit_expiry ON auth_limits(expires);
`
