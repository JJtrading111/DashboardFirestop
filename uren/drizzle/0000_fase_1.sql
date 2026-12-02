CREATE TABLE bemiddelaars (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, kvk TEXT NOT NULL UNIQUE, contact TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE gebruikers (id TEXT PRIMARY KEY NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','agency','worker')), name TEXT NOT NULL, email TEXT UNIQUE, phone TEXT, agency TEXT REFERENCES bemiddelaars(id), active INTEGER NOT NULL DEFAULT 1, consent INTEGER, password TEXT, anonymized INTEGER);
--> statement-breakpoint
CREATE TABLE bemiddelaar_historie (user_id TEXT NOT NULL REFERENCES gebruikers(id), agency_id TEXT NOT NULL REFERENCES bemiddelaars(id), from_day TEXT NOT NULL, PRIMARY KEY (user_id,from_day));
--> statement-breakpoint
CREATE TABLE projecten (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, street TEXT NOT NULL, number TEXT NOT NULL, zip TEXT NOT NULL, city TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, radius INTEGER NOT NULL DEFAULT 500 CHECK (radius>0), from_day TEXT NOT NULL, to_day TEXT, active INTEGER NOT NULL DEFAULT 1);
--> statement-breakpoint
CREATE TABLE registraties (
  id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES gebruikers(id), project_id TEXT NOT NULL REFERENCES projecten(id),
  agency_id TEXT REFERENCES bemiddelaars(id), work_day TEXT NOT NULL, demo INTEGER NOT NULL DEFAULT 0,
  start_server INTEGER NOT NULL, start_device INTEGER NOT NULL, start_lat REAL, start_lng REAL, start_accuracy REAL,
  start_address TEXT, start_distance REAL NOT NULL, start_outside INTEGER NOT NULL, start_drift INTEGER NOT NULL,
  stop_server INTEGER, stop_device INTEGER, stop_lat REAL, stop_lng REAL, stop_accuracy REAL, stop_address TEXT,
  stop_distance REAL, stop_outside INTEGER NOT NULL DEFAULT 0, stop_drift INTEGER NOT NULL DEFAULT 0,
  break_since INTEGER, break_minutes REAL NOT NULL DEFAULT 0, break_used INTEGER NOT NULL DEFAULT 0,
  work_minutes INTEGER, fixed_after INTEGER NOT NULL DEFAULT 330, fixed_minutes INTEGER NOT NULL DEFAULT 0, last_event TEXT
);
--> statement-breakpoint
CREATE UNIQUE INDEX registratie_open_per_gebruiker ON registraties(user_id) WHERE stop_server IS NULL;
--> statement-breakpoint
CREATE INDEX registratie_week ON registraties(work_day,agency_id,user_id);
--> statement-breakpoint
CREATE TABLE klokacties (id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES gebruikers(id), registration_id TEXT NOT NULL REFERENCES registraties(id), accepted_at INTEGER NOT NULL, kind TEXT NOT NULL, effective_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE meldingen (id TEXT PRIMARY KEY NOT NULL, registration_id TEXT NOT NULL REFERENCES registraties(id), type TEXT NOT NULL, event_time INTEGER NOT NULL, project_name TEXT NOT NULL, project_address TEXT NOT NULL, project_lat REAL NOT NULL, project_lng REAL NOT NULL, distance REAL NOT NULL);
--> statement-breakpoint
CREATE TABLE meldingen_gelezen (notification_id TEXT NOT NULL REFERENCES meldingen(id), user_id TEXT NOT NULL REFERENCES gebruikers(id), at INTEGER NOT NULL, PRIMARY KEY (notification_id,user_id));
--> statement-breakpoint
CREATE TABLE auditlog (id TEXT PRIMARY KEY NOT NULL, actor TEXT, action TEXT NOT NULL, target TEXT NOT NULL, old TEXT, value TEXT, at INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX audit_target ON auditlog(target);
--> statement-breakpoint
CREATE TABLE instellingen (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE inloglinks (digest TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES gebruikers(id), expires INTEGER NOT NULL, purpose TEXT NOT NULL, claim TEXT);
--> statement-breakpoint
CREATE TABLE sessies (digest TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES gebruikers(id), expires INTEGER NOT NULL, pin TEXT, unlocked_until INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, retry_after INTEGER NOT NULL DEFAULT 0, demo INTEGER NOT NULL DEFAULT 0, owner TEXT);
--> statement-breakpoint
CREATE INDEX sessie_gebruiker ON sessies(user_id);
--> statement-breakpoint
CREATE TABLE verzoeklimieten (key TEXT PRIMARY KEY NOT NULL, count INTEGER NOT NULL, expires INTEGER NOT NULL);
