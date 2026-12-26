-- Krikbuzz Live core schema
CREATE TABLE IF NOT EXISTS users (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  name text NOT NULL,
  role text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matches (
  id text PRIMARY KEY,
  teams jsonb NOT NULL,
  squads jsonb NOT NULL,
  state jsonb NOT NULL,
  cycle integer NOT NULL DEFAULT 1,
  locked_innings integer,
  locked_over integer,
  locked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS balls (
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  cycle integer NOT NULL,
  innings integer NOT NULL,
  over_no integer NOT NULL,
  ball_no integer NOT NULL,
  is_legal boolean NOT NULL,
  batter text NOT NULL,
  bowler text NOT NULL,
  runs_bat integer NOT NULL,
  runs_extra integer NOT NULL,
  extra_type text,
  wicket jsonb,
  commentary text,
  ts timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_innings
  ON balls (match_id, cycle, innings, over_no);

CREATE TABLE IF NOT EXISTS predictions (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle integer NOT NULL,
  innings integer NOT NULL,
  over_no integer NOT NULL,
  bucket text NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled', 'void')),
  points integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, match_id, cycle, innings, over_no)
);

CREATE INDEX IF NOT EXISTS idx_predictions_match_lookup
  ON predictions (match_id, cycle, innings, over_no, status);

CREATE TABLE IF NOT EXISTS messages (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_match_created
  ON messages (match_id, id DESC);
