-- רישום חיים מחובר: שינה, מים, תנועה וניצחונות שלא קשורים למשקל, ברשומה אחת לכל אירוע.
-- לא משכפלות מידע שכבר קיים: אנרגיה ומצב רוח נשמרים ב-coach_checkins, ארוחות ב-meal_logs, משקל ב-body_metrics.
-- כל רשומה שומרת מאיפה הגיעה (source), כמה היא ודאית (confidence) ומה רמת הפרטיות שלה (privacy).
CREATE TABLE IF NOT EXISTS life_events (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('water','sleep','movement','victory')),
  local_date  TEXT NOT NULL,
  at          TEXT NOT NULL,                     -- מתי זה קרה (ISO), לא מתי נרשם
  value_num   REAL,                              -- כוסות / שעות / דקות
  data        TEXT NOT NULL DEFAULT '{}',        -- פרטים מובנים: קטגוריה, סוג תנועה, איכות שינה
  note        TEXT CHECK (note IS NULL OR length(note) <= 300),
  source      TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('one_tap','text','voice','photo','manual','coach','import')),
  confidence  TEXT NOT NULL DEFAULT 'stated' CHECK (confidence IN ('stated','extracted','imported')),
  privacy     TEXT NOT NULL DEFAULT 'private' CHECK (privacy IN ('private','shared')),
  shared_post_id TEXT,
  dedupe_key  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_life_events_user ON life_events(user_id, local_date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_life_events_dedupe ON life_events(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- רעב ושובע: אופציונלי לגמרי, בשפה פשוטה. ההקשר הוא רשימת סיבות שבחרה (לא ציון).
ALTER TABLE meal_logs ADD COLUMN fullness INTEGER CHECK (fullness BETWEEN 1 AND 5);
ALTER TABLE meal_logs ADD COLUMN context TEXT;

-- העדפות: מה מופיע במסך הבית, והסתרה מלאה של כל מידע על משקל
ALTER TABLE coach_profiles ADD COLUMN home_prefs TEXT;
ALTER TABLE coach_profiles ADD COLUMN hide_weight INTEGER NOT NULL DEFAULT 0;

-- החלקת המגמה (ימים). ברירת מחדל 14
ALTER TABLE weight_goals ADD COLUMN smoothing INTEGER;

-- תובנות שכבר הוצגו: לא חוזרות על אותה תובנה שוב ושוב
CREATE TABLE IF NOT EXISTS insight_seen (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key        TEXT NOT NULL,
  strength   TEXT,
  shown_at   TEXT NOT NULL,
  times      INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, key)
);
