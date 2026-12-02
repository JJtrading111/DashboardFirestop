CREATE TABLE uurtarieven (
  user_id TEXT NOT NULL REFERENCES gebruikers(id),
  agency_id TEXT NOT NULL REFERENCES bemiddelaars(id),
  from_day TEXT NOT NULL,
  cents INTEGER CHECK (cents BETWEEN 0 AND 10000000),
  PRIMARY KEY (user_id, agency_id, from_day)
);
