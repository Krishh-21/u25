/** Campaigns, draft feedback, results and email alerts, added together in version 7. */
export const toolSchema = `
CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES people(id),
  name TEXT NOT NULL,
  currency TEXT NOT NULL,
  minor INTEGER NOT NULL CHECK(minor >= 0),
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS campaign_owner ON campaigns(owner);
CREATE TABLE IF NOT EXISTS campaign_items (
  target TEXT PRIMARY KEY,
  campaign TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('brief','collab'))
) STRICT;
CREATE INDEX IF NOT EXISTS campaign_contents ON campaign_items(campaign);

CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY,
  collab TEXT NOT NULL REFERENCES collabs(id),
  author TEXT NOT NULL REFERENCES people(id),
  title TEXT NOT NULL,
  image TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK((image='') != (url=''))
) STRICT;
CREATE INDEX IF NOT EXISTS collab_drafts ON drafts(collab,created_at);
CREATE INDEX IF NOT EXISTS draft_images ON drafts(image);
CREATE TABLE IF NOT EXISTS draft_notes (
  id TEXT PRIMARY KEY,
  draft TEXT NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
  author TEXT NOT NULL REFERENCES people(id),
  at TEXT NOT NULL,
  text TEXT NOT NULL,
  x REAL CHECK(x BETWEEN 0 AND 100),
  y REAL CHECK(y BETWEEN 0 AND 100),
  seconds INTEGER CHECK(seconds >= 0),
  done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0,1)),
  CHECK((x IS NULL)=(y IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS notes_on_draft ON draft_notes(draft,at);

CREATE TABLE IF NOT EXISTS post_results (
  id TEXT PRIMARY KEY,
  collab TEXT NOT NULL REFERENCES collabs(id),
  url TEXT NOT NULL,
  views INTEGER CHECK(views >= 0),
  likes INTEGER CHECK(likes >= 0),
  comments INTEGER CHECK(comments >= 0),
  saved_at TEXT NOT NULL,
  checked_at INTEGER,
  UNIQUE(collab,url)
) STRICT;

CREATE TABLE IF NOT EXISTS alerts (
  person TEXT PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
  mailed_to TEXT NOT NULL,
  next_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS alerts_due ON alerts(next_at);
`
