CREATE TABLE verwijderde_vergoedingsregels (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  target TEXT NOT NULL,
  from_day TEXT NOT NULL,
  rule TEXT NOT NULL,
  deleted_at INTEGER NOT NULL
);
