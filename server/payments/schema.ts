// One reservation per agreement. A provider timeout can never create a second payable reference.
export const paymentSchema = `
CREATE TABLE IF NOT EXISTS payout_accounts (
  person TEXT PRIMARY KEY REFERENCES people(id),
  mode TEXT NOT NULL CHECK (mode IN ('test','live')),
  account TEXT NOT NULL,
  product TEXT NOT NULL,
  linked_at TEXT NOT NULL,
  UNIQUE(mode,account)
) STRICT;

CREATE TABLE IF NOT EXISTS payments (
  reference TEXT PRIMARY KEY,
  collab TEXT NOT NULL UNIQUE REFERENCES collabs(id),
  payer TEXT NOT NULL REFERENCES people(id),
  maker TEXT NOT NULL REFERENCES people(id),
  version INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('test','live')),
  account TEXT NOT NULL,
  product TEXT,
  amount INTEGER NOT NULL CHECK(amount >= 100),
  refunded INTEGER NOT NULL DEFAULT 0 CHECK(refunded BETWEEN 0 AND amount),
  link_id TEXT,
  order_id TEXT,
  payment_id TEXT,
  transfer_id TEXT,
  status TEXT NOT NULL CHECK (status IN (
    'creating','open','processing','captured','transferred','settled','expired',
    'cancelled','refunded','partially_refunded','disputed','review'
  )),
  revision INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (payer <> maker),
  UNIQUE(mode,link_id),
  UNIQUE(mode,payment_id),
  UNIQUE(mode,order_id),
  UNIQUE(mode,transfer_id)
) STRICT;
CREATE INDEX IF NOT EXISTS payments_payer ON payments(payer);
CREATE INDEX IF NOT EXISTS payments_maker ON payments(maker);
CREATE INDEX IF NOT EXISTS payments_status ON payments(mode,status,updated_at);

CREATE TABLE IF NOT EXISTS payment_events (
  mode TEXT NOT NULL,
  event_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  reference TEXT NOT NULL REFERENCES payments(reference),
  kind TEXT NOT NULL,
  received_at TEXT NOT NULL,
  PRIMARY KEY(mode,event_id),
  UNIQUE(mode,digest)
) STRICT;
CREATE INDEX IF NOT EXISTS payment_history ON payment_events(reference,received_at);

CREATE TABLE IF NOT EXISTS payment_disputes (
  reference TEXT NOT NULL REFERENCES payments(reference),
  dispute_id TEXT NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0 CHECK (resolved IN (0,1)),
  PRIMARY KEY(reference,dispute_id)
) STRICT;

CREATE TABLE IF NOT EXISTS payment_resolutions (
  reference TEXT PRIMARY KEY REFERENCES payments(reference),
  revision INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK(reason IN ('unissued','partial','loss')),
  confirmed_at TEXT NOT NULL
) STRICT;
`
