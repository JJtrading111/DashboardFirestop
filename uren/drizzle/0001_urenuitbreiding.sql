CREATE TABLE huisadressen (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES gebruikers(id), address TEXT NOT NULL,
  lat REAL NOT NULL, lng REAL NOT NULL, valid_from INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX huisadressen_geldig ON huisadressen(user_id,valid_from DESC);
--> statement-breakpoint
CREATE TABLE reistijden (
  home_id TEXT NOT NULL REFERENCES huisadressen(id) ON DELETE CASCADE, project_id TEXT NOT NULL REFERENCES projecten(id),
  project_lat REAL NOT NULL, project_lng REAL NOT NULL, meters REAL NOT NULL, seconds REAL NOT NULL,
  PRIMARY KEY(home_id,project_id,project_lat,project_lng)
);
--> statement-breakpoint
CREATE TABLE vergoedingsregels (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, target TEXT NOT NULL, from_day TEXT NOT NULL, rule TEXT NOT NULL,
  UNIQUE(scope,target,from_day)
);
--> statement-breakpoint
CREATE TABLE reisvergoedingen (
  user_id TEXT NOT NULL REFERENCES gebruikers(id), work_day TEXT NOT NULL, registration_id TEXT NOT NULL REFERENCES registraties(id) ON DELETE CASCADE,
  home_id TEXT REFERENCES huisadressen(id) ON DELETE SET NULL, minutes INTEGER NOT NULL, meters REAL, simulated INTEGER NOT NULL,
  PRIMARY KEY(user_id,work_day)
);
--> statement-breakpoint
CREATE TABLE rapportontvangers (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, agency_id TEXT REFERENCES bemiddelaars(id)
);
--> statement-breakpoint
CREATE TABLE gefactureerde_uren (
  agency_id TEXT NOT NULL REFERENCES bemiddelaars(id), user_id TEXT NOT NULL REFERENCES gebruikers(id), week TEXT NOT NULL,
  minutes INTEGER NOT NULL, PRIMARY KEY(agency_id,user_id,week)
);
--> statement-breakpoint
CREATE TABLE weekaftekeningen (
  agency_id TEXT NOT NULL REFERENCES bemiddelaars(id), week TEXT NOT NULL, signed_by TEXT REFERENCES gebruikers(id),
  signed_at INTEGER NOT NULL, approved_by TEXT REFERENCES gebruikers(id), approved_at INTEGER, PRIMARY KEY(agency_id,week)
);
--> statement-breakpoint
CREATE TABLE correcties (
  id TEXT PRIMARY KEY, registration_id TEXT NOT NULL REFERENCES registraties(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES gebruikers(id), actor TEXT REFERENCES gebruikers(id),
  reason TEXT NOT NULL, start_at INTEGER NOT NULL, stop_at INTEGER NOT NULL, minutes INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open','approved','rejected')), created INTEGER NOT NULL, decided INTEGER
);
--> statement-breakpoint
CREATE UNIQUE INDEX correcties_open ON correcties(registration_id) WHERE status='open';
--> statement-breakpoint
ALTER TABLE registraties ADD COLUMN auto_closed INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE registraties ADD COLUMN auto_confirmed INTEGER;
--> statement-breakpoint
CREATE TABLE pushregels (id TEXT PRIMARY KEY, rule TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE pushabonnementen (
  user_id TEXT NOT NULL REFERENCES gebruikers(id), endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL, auth TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE bezorgingen (
  id TEXT PRIMARY KEY, user_id TEXT, kind TEXT NOT NULL, subject TEXT NOT NULL, claimed INTEGER NOT NULL,
  sent INTEGER, status TEXT NOT NULL
);
