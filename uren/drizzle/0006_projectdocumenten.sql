CREATE TABLE project_documenten (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projecten(id),
  filename TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  uploaded_at INTEGER NOT NULL,
  active INTEGER NOT NULL CHECK (active IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX project_documenten_actief ON project_documenten (project_id) WHERE active=1;
--> statement-breakpoint
CREATE TABLE project_handtekeningen (
  project_id TEXT NOT NULL REFERENCES projecten(id),
  user_id TEXT NOT NULL REFERENCES gebruikers(id),
  document_id TEXT NOT NULL REFERENCES project_documenten(id),
  registration_id TEXT REFERENCES registraties(id) ON DELETE SET NULL,
  signed_at INTEGER NOT NULL,
  strokes TEXT NOT NULL,
  PRIMARY KEY (project_id, user_id)
);
