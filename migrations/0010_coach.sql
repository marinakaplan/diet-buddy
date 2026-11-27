-- מאמנת אישית ומסע: דגלים, מסלולים, מאמנת, זיכרון, כלים, בדיקות יומיות, תזונה, בטיחות ושימוש ב-AI.
-- כל היכולות החדשות מאחורי דגלים. ברירת המחדל: כבוי (שורה חסרה = off).

CREATE TABLE IF NOT EXISTS feature_flags (
  key        TEXT PRIMARY KEY,
  mode       TEXT NOT NULL DEFAULT 'off' CHECK (mode IN ('off','admins','beta','all')),
  note       TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_by TEXT
);

-- מסלולים (בלי תשלומים). בטא = coach_plus לזמן מוגבל.
CREATE TABLE IF NOT EXISTS entitlements (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  plan       TEXT NOT NULL CHECK (plan IN ('free','coach','coach_plus','together')),
  source     TEXT NOT NULL DEFAULT 'beta' CHECK (source IN ('beta','admin','gift')),
  starts_at  TEXT NOT NULL,
  expires_at TEXT,
  granted_by TEXT
);

CREATE TABLE IF NOT EXISTS coach_profiles (
  user_id          TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  personality      TEXT NOT NULL DEFAULT 'adaptive' CHECK (personality IN ('boss','expert','friend','strategist','adaptive')),
  status           TEXT NOT NULL DEFAULT 'onboarding' CHECK (status IN ('onboarding','active','paused')),
  onboarding_step  INTEGER NOT NULL DEFAULT 0,
  checkin_time     TEXT NOT NULL DEFAULT '09:00',
  quiet_start      TEXT NOT NULL DEFAULT '22:00',
  quiet_end        TEXT NOT NULL DEFAULT '08:00',
  max_per_day      INTEGER NOT NULL DEFAULT 1 CHECK (max_per_day BETWEEN 0 AND 3),
  paused_until     TEXT,
  adult_confirmed_at TEXT,
  consent_at       TEXT,
  consent_version  TEXT,
  care             TEXT NOT NULL DEFAULT '{}',      -- דגלי זהירות (למשל no_numbers) שנקבעו לפי מה שסיפרה
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS coach_messages (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role           TEXT NOT NULL CHECK (role IN ('user','coach')),
  content        TEXT NOT NULL CHECK (length(content) <= 4000),
  source         TEXT NOT NULL DEFAULT 'rules' CHECK (source IN ('user','rules','ai','safety','proactive')),
  meta           TEXT NOT NULL DEFAULT '{}',
  prompt_version TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_coach_messages_user ON coach_messages(user_id, created_at);

CREATE TABLE IF NOT EXISTS coach_memory (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category          TEXT NOT NULL CHECK (category IN ('goal','motivation','barrier','routine','preference','constraint','health_note','context')),
  content           TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 300),
  source            TEXT NOT NULL CHECK (source IN ('user_said','onboarding','coach_inferred','user_edited')),
  certainty         TEXT NOT NULL DEFAULT 'likely' CHECK (certainty IN ('confirmed','likely','uncertain')),
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  source_message_id TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_coach_memory_user ON coach_memory(user_id, status);

-- כל פעולה שהמאמנת מציעה: הצעה → אישור/דחייה → ביצוע. idempotency לפי המזהה.
CREATE TABLE IF NOT EXISTS coach_actions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tool        TEXT NOT NULL,
  args        TEXT NOT NULL DEFAULT '{}',
  status      TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','executed','rejected','failed','expired')),
  result      TEXT,
  message_id  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  decided_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_coach_actions_user ON coach_actions(user_id, status);

CREATE TABLE IF NOT EXISTS journeys (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  journey_key TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','left')),
  focus       TEXT,
  started_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_journey_active ON journeys(user_id, journey_key) WHERE status <> 'left';

CREATE TABLE IF NOT EXISTS coach_checkins (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date TEXT NOT NULL,
  mood       INTEGER CHECK (mood BETWEEN 1 AND 5),
  energy     INTEGER CHECK (energy BETWEEN 1 AND 5),
  note       TEXT CHECK (length(note) <= 300),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, local_date)
);

CREATE TABLE IF NOT EXISTS meal_logs (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date  TEXT NOT NULL,
  meal        TEXT NOT NULL CHECK (meal IN ('breakfast','lunch','dinner','snack','other')),
  description TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 300),
  input       TEXT NOT NULL DEFAULT 'text' CHECK (input IN ('text','voice','photo')),
  hunger      INTEGER CHECK (hunger BETWEEN 1 AND 5),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_meal_logs_user ON meal_logs(user_id, local_date);

CREATE TABLE IF NOT EXISTS weekly_reviews (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_start TEXT NOT NULL,
  data       TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, week_start)
);

-- אירועי בטיחות: רק איזה כלל הופעל ומה נעשה. בלי הטקסט שנכתב.
CREATE TABLE IF NOT EXISTS safety_events (
  id         TEXT PRIMARY KEY,
  user_id    TEXT REFERENCES users(id) ON DELETE CASCADE,
  rule       TEXT NOT NULL,
  severity   TEXT NOT NULL CHECK (severity IN ('info','warn','critical')),
  stage      TEXT NOT NULL CHECK (stage IN ('input','output','sos')),
  action     TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_safety_created ON safety_events(created_at);

-- שימוש במודל: ספירה ליום ולמודל (עלות ותקרה), ולכל משתמשת ביום (תקרה אישית)
CREATE TABLE IF NOT EXISTS ai_usage (
  day        TEXT NOT NULL,
  model      TEXT NOT NULL,
  calls      INTEGER NOT NULL DEFAULT 0,
  in_tokens  INTEGER NOT NULL DEFAULT 0,
  out_tokens INTEGER NOT NULL DEFAULT 0,
  errors     INTEGER NOT NULL DEFAULT 0,
  blocked    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, model)
);
CREATE TABLE IF NOT EXISTS ai_user_usage (
  day     TEXT NOT NULL,
  user_id TEXT NOT NULL,
  calls   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id)
);

-- יוזמה: הודעה אחת מכל סוג ביום לכל משתמשת (מונע כפילויות ושומר על תקרה)
CREATE TABLE IF NOT EXISTS coach_proactive_log (
  user_id    TEXT NOT NULL,
  local_date TEXT NOT NULL,
  kind       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, local_date, kind)
);
