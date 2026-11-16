export const KERNEL_DDL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  nickname TEXT NOT NULL UNIQUE,
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  sex TEXT NOT NULL,
  age_band TEXT NOT NULL,
  education TEXT NOT NULL,
  profession TEXT NOT NULL,
  consent_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'alive',
  parent_id TEXT,
  born_generation INTEGER NOT NULL DEFAULT 0,
  current_generation INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  archived_at INTEGER
);

CREATE TABLE IF NOT EXISTS generations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  branch_id TEXT NOT NULL,
  number INTEGER NOT NULL,
  model TEXT NOT NULL,
  changelog TEXT,
  metrics_json TEXT,
  screenshot_path TEXT,
  deploy_url TEXT,
  status TEXT NOT NULL DEFAULT 'alive',
  created_at INTEGER NOT NULL,
  UNIQUE(branch_id, number)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  branch_id TEXT,
  generation INTEGER,
  started_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  nickname TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  window_started_at INTEGER NOT NULL,
  blocked_until INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  branch_id TEXT,
  generation INTEGER,
  type TEXT NOT NULL,
  selector TEXT,
  text TEXT,
  x INTEGER,
  y INTEGER,
  path TEXT,
  meta TEXT,
  client_ts INTEGER,
  seq INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS documenti (
  ramo TEXT NOT NULL,
  collezione TEXT NOT NULL,
  id TEXT NOT NULL,
  dati TEXT NOT NULL,
  autore_utente TEXT NOT NULL,
  creato_a INTEGER NOT NULL,
  modificato_da_utente TEXT,
  modificato_a INTEGER,
  PRIMARY KEY (ramo, collezione, id)
);

CREATE TABLE IF NOT EXISTS cicli (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  da INTEGER NOT NULL,
  a INTEGER NOT NULL,
  esecutore TEXT NOT NULL,
  eseguito_a INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_documenti_ramo_coll ON documenti(ramo, collezione, creato_a);
CREATE INDEX IF NOT EXISTS idx_events_branch_day ON events(branch_id, created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_login_attempts_updated ON login_attempts(updated_at);
`
