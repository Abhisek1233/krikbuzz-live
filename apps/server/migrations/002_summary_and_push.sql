-- Innings summaries (G2) and Web Push subscriptions (Phase 11)
CREATE TABLE IF NOT EXISTS innings_summaries (
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle integer NOT NULL,
  innings integer NOT NULL,
  lines jsonb NOT NULL,
  source text NOT NULL DEFAULT 'template',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, cycle, innings)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_id integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS commentary_cache (
  cache_key text PRIMARY KEY,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
