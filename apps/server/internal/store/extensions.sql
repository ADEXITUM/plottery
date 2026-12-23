CREATE TABLE IF NOT EXISTS observations (
bucket INTEGER NOT NULL, subject TEXT NOT NULL, stage TEXT NOT NULL,
firstAt INTEGER NOT NULL, lastAt INTEGER NOT NULL,
PRIMARY KEY(bucket,subject,stage)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS bySubject ON observations(subject);
CREATE TABLE IF NOT EXISTS support_requests (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL, model TEXT NOT NULL,
  message TEXT NOT NULL, createdAt INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS partner_requests (
  email TEXT NOT NULL, model TEXT NOT NULL, quantity INTEGER NOT NULL,
  language TEXT NOT NULL, createdAt INTEGER NOT NULL, PRIMARY KEY(email,model)
) STRICT;
