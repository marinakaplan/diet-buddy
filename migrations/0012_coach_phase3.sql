-- מאמנת, שלב 3: הבנה אישית לאורך זמן, אסטרטגיה עם החלטות מנומקות, נושאים פתוחים, מנוע החלטות יזום,
-- מעגל חברות חי (טקס יומי, כוונה שבועית, יעד משותף), קול, הערכת איכות עיוורת, והיסטוריית הגדרות לשחזור.

-- השערות של המאמנת: מתי שאלה אם הן נכונות
ALTER TABLE coach_memory ADD COLUMN asked_at TEXT;

-- כל שינוי מהותי באסטרטגיה: למה, על סמך מה, מה כבר ניסינו, ואיך נדע שזה עוזר
CREATE TABLE IF NOT EXISTS strategy_decisions (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('focus','add','end','ease','shift_time','new_approach','keep')),
  what         TEXT NOT NULL CHECK (length(what) <= 200),
  why          TEXT NOT NULL CHECK (length(why) <= 300),
  evidence     TEXT NOT NULL DEFAULT '[]',
  tried        TEXT NOT NULL DEFAULT '[]',
  measure      TEXT NOT NULL CHECK (length(measure) <= 200),
  ref          TEXT,                                -- התחייבות / הגדרה שההחלטה נוגעת בה
  baseline     TEXT,                                -- המדד לפני ההחלטה (JSON)
  review_on    TEXT,                                -- מתי לבדוק אם זה עוזר
  outcome      TEXT NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending','helped','not_helped','unclear','cancelled')),
  outcome_note TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  reviewed_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_strategy_decisions_user ON strategy_decisions(user_id, created_at);

-- נושאים פתוחים: שאלה שלא נענתה, השערה לאמת, החלטה לבדוק, בירור פתוח
CREATE TABLE IF NOT EXISTS open_threads (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('question','hypothesis','decision_review','review','commitment_check')),
  ref            TEXT,
  text           TEXT NOT NULL CHECK (length(text) <= 300),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_raised_at TEXT,
  raised_count   INTEGER NOT NULL DEFAULT 0,
  resolved_at    TEXT,
  resolution     TEXT
);
CREATE INDEX IF NOT EXISTS idx_open_threads_user ON open_threads(user_id, resolved_at);

-- מנוע הפניות: כל החלטה (לשלוח / לא לשלוח), עם מטרה, סיבה וראיות. בלי תוכן אישי מעבר למה שנחוץ להסבר.
CREATE TABLE IF NOT EXISTS proactive_decisions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date TEXT NOT NULL,
  category   TEXT NOT NULL,
  decision   TEXT NOT NULL CHECK (decision IN ('send','skip')),
  reason     TEXT NOT NULL,
  purpose    TEXT,
  evidence   TEXT NOT NULL DEFAULT '[]',
  message_id TEXT,
  pushed     INTEGER NOT NULL DEFAULT 0,
  outcome    TEXT,                                  -- replied | acted | ignored
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_proactive_decisions ON proactive_decisions(user_id, local_date);
CREATE INDEX IF NOT EXISTS idx_proactive_decisions_day ON proactive_decisions(local_date, decision);

-- מעגל חי: "אני כאן היום" (טקס יומי), כוונה שבועית, יעד משותף לקבוצה (בלי דירוג אישי)
CREATE TABLE IF NOT EXISTS circle_rituals (
  circle_id  TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date TEXT NOT NULL,
  word       TEXT CHECK (length(word) <= 40),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (circle_id, user_id, local_date)
);
CREATE TABLE IF NOT EXISTS circle_intentions (
  circle_id  TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_start TEXT NOT NULL,
  text       TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 120),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (circle_id, user_id, week_start)
);
CREATE TABLE IF NOT EXISTS circle_goals (
  id         TEXT PRIMARY KEY,
  circle_id  TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  week_start TEXT NOT NULL,
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  target     INTEGER NOT NULL CHECK (target BETWEEN 1 AND 500),
  def_id     TEXT,                                  -- אתגר משותף שנספר; NULL = כל ההצלחות בקבוצה
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_circle_goal_week ON circle_goals(circle_id, week_start);

-- קול: העדפות (קול, קצב, הקשבה אוטומטית)
ALTER TABLE coach_profiles ADD COLUMN voice TEXT NOT NULL DEFAULT '{}';

-- איכות AI: מזהה משתמשת מגובב (לעלות למשתמשת פעילה בלי לזהות אותה)
ALTER TABLE ai_calls ADD COLUMN user_hash TEXT;

-- הערכות: ריצות בדיקה (סיכום בלבד) ודירוגים עיוורים של בני אדם
CREATE TABLE IF NOT EXISTS eval_runs (
  id         TEXT PRIMARY KEY,
  label      TEXT NOT NULL,
  data       TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS eval_items (
  id         TEXT PRIMARY KEY,
  run_id     TEXT NOT NULL REFERENCES eval_runs(id) ON DELETE CASCADE,
  context    TEXT NOT NULL,                         -- ההקשר והודעת המשתמשת (פרסונה סינתטית)
  answers    TEXT NOT NULL,                         -- [{key, text}] בסדר אקראי; המודל לא נחשף למדרגת
  key_map    TEXT NOT NULL,                         -- key → route (נחשף רק אחרי הדירוג, בדוח)
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS eval_ratings (
  id         TEXT PRIMARY KEY,
  item_id    TEXT NOT NULL REFERENCES eval_items(id) ON DELETE CASCADE,
  rater      TEXT NOT NULL,
  best       TEXT,
  scores     TEXT NOT NULL DEFAULT '{}',
  note       TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (item_id, rater)
);

-- היסטוריית הגדרות (ניתוב מודלים וכו׳) לשחזור בטוח
CREATE TABLE IF NOT EXISTS config_history (
  id         TEXT PRIMARY KEY,
  key        TEXT NOT NULL,
  value      TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_config_history ON config_history(key, created_at);
