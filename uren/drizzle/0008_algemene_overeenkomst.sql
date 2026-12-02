ALTER TABLE gebruikers ADD COLUMN business TEXT;
--> statement-breakpoint
CREATE TABLE overeenkomst_sjablonen (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  uploaded_at INTEGER NOT NULL,
  active INTEGER NOT NULL CHECK (active IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX overeenkomst_sjabloon_actief ON overeenkomst_sjablonen(active) WHERE active=1;
--> statement-breakpoint
CREATE TABLE overeenkomst_handtekeningen (
  registration_id TEXT PRIMARY KEY REFERENCES registraties(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projecten(id),
  user_id TEXT NOT NULL REFERENCES gebruikers(id),
  template_id TEXT NOT NULL REFERENCES overeenkomst_sjablonen(id),
  signed_at INTEGER NOT NULL,
  profile TEXT NOT NULL,
  strokes TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX overeenkomst_handtekeningen_per_project ON overeenkomst_handtekeningen(project_id,signed_at DESC);
--> statement-breakpoint
CREATE INDEX overeenkomst_handtekeningen_per_gebruiker ON overeenkomst_handtekeningen(user_id);
