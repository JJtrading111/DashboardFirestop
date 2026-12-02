CREATE TABLE planning_diensten (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES gebruikers(id),
  project_id TEXT NOT NULL REFERENCES projecten(id),
  day TEXT NOT NULL,
  starts TEXT,
  ends TEXT,
  published_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX planning_diensten_dag ON planning_diensten(day,user_id);
--> statement-breakpoint
CREATE INDEX planning_diensten_persoon ON planning_diensten(user_id,day);
--> statement-breakpoint
CREATE TABLE planning_concepten (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES gebruikers(id),
  project_id TEXT NOT NULL REFERENCES projecten(id),
  day TEXT NOT NULL,
  starts TEXT,
  ends TEXT,
  removed INTEGER NOT NULL CHECK (removed IN (0,1))
);
--> statement-breakpoint
CREATE INDEX planning_concepten_dag ON planning_concepten(day);
--> statement-breakpoint
CREATE TABLE planning_meldingen (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES gebruikers(id),
  day TEXT NOT NULL,
  changed INTEGER NOT NULL CHECK (changed IN (0,1)),
  created INTEGER NOT NULL,
  seen INTEGER
);
--> statement-breakpoint
CREATE INDEX planning_meldingen_persoon ON planning_meldingen(user_id,created DESC);
--> statement-breakpoint
ALTER TABLE registraties ADD COLUMN planning_reason TEXT;
--> statement-breakpoint
ALTER TABLE registraties ADD COLUMN planning_projects TEXT;
