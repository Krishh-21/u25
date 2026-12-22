/** Link rows are deliberately separate from member-editable fields and excluded from backups. */
export const socialSchema = `
CREATE TABLE IF NOT EXISTS social_deletions (
  receipt TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS social_receipt_expiry ON social_deletions(expires);
CREATE TABLE IF NOT EXISTS social_grants (
  id TEXT PRIMARY KEY,
  sealed TEXT NOT NULL,
  due INTEGER NOT NULL,
  discard INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS social_due ON social_grants(due);
CREATE TABLE IF NOT EXISTS social_claims (
  channel TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL REFERENCES social_grants(id) ON DELETE CASCADE
) STRICT;
CREATE INDEX IF NOT EXISTS social_claim_owner ON social_claims(grant_id);
CREATE TABLE IF NOT EXISTS social_links (
  id TEXT PRIMARY KEY,
  person TEXT NOT NULL REFERENCES people(id),
  provider TEXT NOT NULL CHECK(provider IN ('instagram','youtube')),
  method TEXT NOT NULL CHECK(method IN ('instagram','dm','youtube')),
  subject TEXT NOT NULL,
  account_id TEXT,
  label TEXT NOT NULL,
  url TEXT,
  audience INTEGER CHECK(audience>=0),
  visible INTEGER NOT NULL CHECK(visible IN (0,1)),
  visibility_version INTEGER NOT NULL DEFAULT 0,
  practice INTEGER NOT NULL CHECK(practice IN (0,1)),
  authorized_at INTEGER NOT NULL,
  checked_at INTEGER NOT NULL,
  expires INTEGER NOT NULL CHECK(expires>checked_at),
  grant_id TEXT UNIQUE REFERENCES social_grants(id),
  UNIQUE(person,provider),
  UNIQUE(method,subject),
  CHECK((method='youtube')=(provider='youtube')),
  CHECK((practice=1)=(url IS NULL)),
  CHECK((practice=0 AND method='youtube')=(grant_id IS NOT NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS social_expiry ON social_links(expires);
CREATE UNIQUE INDEX IF NOT EXISTS social_ig_handle ON social_links(label COLLATE NOCASE)
  WHERE provider='instagram';
CREATE UNIQUE INDEX IF NOT EXISTS social_ig_account ON social_links(account_id)
  WHERE account_id IS NOT NULL AND provider='instagram';
`
