CREATE TABLE planning_voorkeuren (
  user_id TEXT PRIMARY KEY REFERENCES gebruikers(id),
  push_moves INTEGER NOT NULL CHECK (push_moves IN (0,1)),
  push_days INTEGER NOT NULL CHECK (push_days BETWEEN 0 AND 365)
);
--> statement-breakpoint
ALTER TABLE planning_meldingen ADD COLUMN moved INTEGER NOT NULL DEFAULT 0 CHECK (moved IN (0,1));
--> statement-breakpoint
ALTER TABLE planning_meldingen ADD COLUMN push_eligible INTEGER NOT NULL DEFAULT 0 CHECK (push_eligible IN (0,1));
--> statement-breakpoint
CREATE INDEX planning_meldingen_push ON planning_meldingen(created) WHERE push_eligible=1;
