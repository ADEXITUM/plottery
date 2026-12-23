PRAGMA application_id=0x504c5459;
PRAGMA user_version=1;
CREATE TABLE accounts (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, createdAt INTEGER NOT NULL
) STRICT;
CREATE TABLE challenges (
  email TEXT PRIMARY KEY, digest TEXT NOT NULL, expiresAt INTEGER NOT NULL, attempts INTEGER NOT NULL
) STRICT;
CREATE TABLE rates (
  key TEXT PRIMARY KEY, expiresAt INTEGER NOT NULL, hits INTEGER NOT NULL
) STRICT;
CREATE TABLE sessions (
  digest TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES accounts,
  expiresAt INTEGER NOT NULL, admin INTEGER NOT NULL
) STRICT;
CREATE TABLE orders (
  id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES accounts, days INTEGER NOT NULL,
  amount INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL
    CHECK(status IN ('pending','paid','refunded','cancelled')),
  createdAt INTEGER NOT NULL, paidAt INTEGER, refundedAt INTEGER, reference TEXT UNIQUE
) STRICT;
CREATE UNIQUE INDEX pending ON orders(userId,days) WHERE status='pending';
CREATE INDEX userOrders ON orders(userId,createdAt);
CREATE TABLE batches (
  id TEXT PRIMARY KEY, label TEXT NOT NULL, days INTEGER NOT NULL,
  createdAt INTEGER NOT NULL, count INTEGER NOT NULL
) STRICT;
CREATE TABLE codes (
  id TEXT PRIMARY KEY, batchId TEXT NOT NULL REFERENCES batches,
  digest TEXT NOT NULL UNIQUE, hint TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('available','redeemed','revoked')),
  userId TEXT REFERENCES accounts, redeemedAt INTEGER
) STRICT;
CREATE INDEX batchCodes ON codes(batchId);
CREATE TABLE grants (
  id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES accounts,
  source TEXT NOT NULL CHECK(source IN ('payment','activation','manual')),
  days INTEGER NOT NULL, startsAt INTEGER NOT NULL, endsAt INTEGER NOT NULL, revokedAt INTEGER
) STRICT;
CREATE INDEX userGrants ON grants(userId,endsAt);
CREATE TABLE events (
  id TEXT PRIMARY KEY, at INTEGER NOT NULL, action TEXT NOT NULL,
  actorId TEXT, targetId TEXT, reason TEXT
) STRICT;
CREATE INDEX recentEvents ON events(at);
