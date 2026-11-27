-- מאמנת, שלב 2: פרופיל עמוק, אסטרטגיה, חוזה אישי, אירועים מתוכננים, מנוע יוזמה, תזונה, מעגל חברות, איכות AI, הסכמות.
-- הכול מאחורי דגלים. יכולות רגישות (מדדי גוף, תכנון תזונה, תמונות) נעולות בקוד עד בדיקה מקצועית.

-- זיכרון/פרופיל: קטגוריות נוספות (שגרה, עבודה, שינה, משפחה, אוכל, בישול וקניות, תנועה, ניסיון קודם, תמיכה, תקשורת).
-- SQLite לא משנה CHECK קיים, אז הטבלה נבנית מחדש. הבדיקה של הקטגוריה עוברת לקוד (src/coach/profile.js).
CREATE TABLE coach_memory_v2 (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category          TEXT NOT NULL CHECK (length(category) BETWEEN 2 AND 30),
  content           TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 300),
  source            TEXT NOT NULL CHECK (source IN ('user_said','onboarding','coach_inferred','user_edited')),
  certainty         TEXT NOT NULL DEFAULT 'likely' CHECK (certainty IN ('confirmed','likely','uncertain')),
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  source_message_id TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO coach_memory_v2 SELECT id, user_id, category, content, source, certainty, status, source_message_id, created_at, updated_at FROM coach_memory;
DROP TABLE coach_memory;
ALTER TABLE coach_memory_v2 RENAME TO coach_memory;
CREATE INDEX IF NOT EXISTS idx_coach_memory_user ON coach_memory(user_id, status);

-- העדפות יוזמה לכל סוג פנייה, מעקב פעילות, וחסימה מקצועית למדדי גוף
ALTER TABLE coach_profiles ADD COLUMN proactive TEXT NOT NULL DEFAULT '{}';
ALTER TABLE coach_profiles ADD COLUMN evening_time TEXT NOT NULL DEFAULT '21:00';
ALTER TABLE coach_profiles ADD COLUMN weekly_day INTEGER NOT NULL DEFAULT 5 CHECK (weekly_day BETWEEN 0 AND 6);   -- 5 = שישי
ALTER TABLE coach_profiles ADD COLUMN last_active_date TEXT;
ALTER TABLE coach_profiles ADD COLUMN ignored_streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE coach_profiles ADD COLUMN metrics_cleared_by TEXT;   -- מי אישרה מקצועית מעקב מדדים למשתמשת הזו (שם/תפקיד), ומתי
ALTER TABLE coach_profiles ADD COLUMN metrics_cleared_at TEXT;
ALTER TABLE coach_proactive_log ADD COLUMN responded INTEGER NOT NULL DEFAULT 0;

-- אסטרטגיית ליווי אישית (גרסה נוכחית + היסטוריה)
CREATE TABLE IF NOT EXISTS coach_strategy (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL DEFAULT 1,
  data       TEXT NOT NULL DEFAULT '{}',
  source     TEXT NOT NULL DEFAULT 'rules' CHECK (source IN ('rules','ai','user')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS coach_strategy_log (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL,
  change     TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_strategy_log_user ON coach_strategy_log(user_id, created_at);

-- החוזה האישי: במילים שלה
CREATE TABLE IF NOT EXISTS personal_contracts (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  why        TEXT CHECK (length(why) <= 300),
  matters    TEXT CHECK (length(matters) <= 300),
  hard_day   TEXT CHECK (length(hard_day) <= 300),
  promise    TEXT CHECK (length(promise) <= 300),
  version    INTEGER NOT NULL DEFAULT 1,
  signed_at  TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- אירועים מתוכננים (ארוחה משפחתית, מסעדה, אירוע) — לפנייה של הכנה מראש
CREATE TABLE IF NOT EXISTS coach_plans (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date TEXT NOT NULL,
  time       TEXT,
  kind       TEXT NOT NULL CHECK (kind IN ('family_meal','restaurant','event','travel','hard_day','other')),
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  prep       TEXT CHECK (length(prep) <= 300),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_coach_plans_user ON coach_plans(user_id, local_date);

-- בחינה מחדש אחרי פספוסים חוזרים, ומה לא להציע שוב
CREATE TABLE IF NOT EXISTS commitment_reviews (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  commitment_id TEXT NOT NULL,
  misses        INTEGER NOT NULL,
  reason        TEXT,
  decision      TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  resolved_at   TEXT,
  UNIQUE (commitment_id)
);
CREATE TABLE IF NOT EXISTS coach_avoid (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item       TEXT NOT NULL,              -- מזהה ספרייה, או כותרת מנורמלת
  reason     TEXT NOT NULL,              -- rejected | failed_3 | user
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, item)
);

-- תזונה
ALTER TABLE meal_logs ADD COLUMN items TEXT;              -- רכיבים (JSON), אחרי תיקון של המשתמשת. בלי ערכים תזונתיים
ALTER TABLE meal_logs ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';   -- manual | saved | photo_ai
ALTER TABLE meal_logs ADD COLUMN saved_meal_id TEXT;
CREATE TABLE IF NOT EXISTS saved_meals (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  description TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 300),
  meal        TEXT,
  uses        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_saved_meals_user ON saved_meals(user_id);
CREATE TABLE IF NOT EXISTS meal_plans (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('week','shopping','pantry','event','recipe')),
  input      TEXT,
  data       TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_meal_plans_user ON meal_plans(user_id, created_at);
CREATE TABLE IF NOT EXISTS body_metrics (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('weight','waist')),
  value      REAL NOT NULL CHECK (value > 0 AND value < 500),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_body_metrics_user ON body_metrics(user_id, local_date);
-- סקירה מקצועית של פריטי מאגר הידע (דיאטנית קלינית)
CREATE TABLE IF NOT EXISTS kb_reviews (
  id         TEXT PRIMARY KEY,
  kb_id      TEXT NOT NULL,
  kb_version INTEGER NOT NULL,
  reviewer   TEXT NOT NULL,
  role       TEXT NOT NULL,
  decision   TEXT NOT NULL CHECK (decision IN ('approved','changes','rejected')),
  notes      TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- מעגל חברות: פיד של הצלחות, בקשות תמיכה, תיאום פעילות, שאלות למאמנת. רק חברות הקבוצה רואות.
CREATE TABLE IF NOT EXISTS circle_posts (
  id         TEXT PRIMARY KEY,
  circle_id  TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  author_id  TEXT REFERENCES users(id),        -- NULL = המאמנת של הקבוצה
  kind       TEXT NOT NULL CHECK (kind IN ('win','support','plan','question','coach')),
  text       TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 400),
  meta       TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_circle_posts ON circle_posts(circle_id, created_at);
CREATE TABLE IF NOT EXISTS circle_replies (
  id         TEXT PRIMARY KEY,
  post_id    TEXT NOT NULL REFERENCES circle_posts(id) ON DELETE CASCADE,
  author_id  TEXT REFERENCES users(id),        -- NULL = המאמנת
  text       TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 300),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_circle_replies ON circle_replies(post_id);
CREATE TABLE IF NOT EXISTS circle_rsvps (
  post_id    TEXT NOT NULL REFERENCES circle_posts(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     TEXT NOT NULL CHECK (status IN ('in','maybe','out')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (post_id, user_id)
);
-- שותפת מחויבות: רק בהסכמה הדדית
CREATE TABLE IF NOT EXISTS buddies (
  id           TEXT PRIMARY KEY,
  circle_id    TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  a_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- מי שביקשה
  b_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','declined','ended')),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  accepted_at  TEXT,
  ended_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_buddies_a ON buddies(a_id, status);
CREATE INDEX IF NOT EXISTS idx_buddies_b ON buddies(b_id, status);
-- התחייבות זוגית: שתיהן לוקחות את אותו אתגר, כל אחת בשלה
CREATE TABLE IF NOT EXISTS pair_challenges (
  id          TEXT PRIMARY KEY,
  buddy_id    TEXT NOT NULL REFERENCES buddies(id) ON DELETE CASCADE,
  proposer_id TEXT NOT NULL,
  library_id  TEXT,
  title       TEXT NOT NULL,
  rule        TEXT NOT NULL,
  icon        TEXT NOT NULL DEFAULT 'leaf',
  days        INTEGER NOT NULL DEFAULT 14,
  status      TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','active','declined','failed')),
  a_def_id    TEXT,
  b_def_id    TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  decided_at  TEXT
);

-- איכות ועלות AI: כל קריאה, בלי תוכן
CREATE TABLE IF NOT EXISTS ai_calls (
  id         TEXT PRIMARY KEY,
  day        TEXT NOT NULL,
  task       TEXT NOT NULL,
  provider   TEXT NOT NULL,
  model      TEXT NOT NULL,
  latency_ms INTEGER,
  ok         INTEGER NOT NULL,
  json_ok    INTEGER NOT NULL DEFAULT 0,
  fallback   INTEGER NOT NULL DEFAULT 0,
  safety     TEXT,
  in_tokens  INTEGER NOT NULL DEFAULT 0,
  out_tokens INTEGER NOT NULL DEFAULT 0,
  error      TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_ai_calls_day ON ai_calls(day, task);
-- הגדרות מערכת (ניתוב מודלים לכל משימה וכו׳)
CREATE TABLE IF NOT EXISTS app_config (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_by TEXT
);
-- הסכמות מפורטות (גרסה 2). שורה לכל סוג הסכמה; ביטול = granted 0 עם תאריך
CREATE TABLE IF NOT EXISTS consents (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  version    TEXT NOT NULL,
  granted    INTEGER NOT NULL,
  at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, kind)
);
