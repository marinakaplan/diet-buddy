-- מרכז סקירה מקצועית: סוקרות מוסמכות, תמונת מצב של כל גרסה שנסקרה, והחלטות שקשורות לגרסה מדויקת (hash).
-- שינוי בתוכן משנה את ה-hash, ולכן מבטל אוטומטית אישור קודם ומחייב סקירה חדשה.

CREATE TABLE IF NOT EXISTS reviewers (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('dietitian','clinician','mental_health','legal','security')),
  name        TEXT NOT NULL,
  credentials TEXT,                 -- למשל מספר רישיון; מוזן בידי המייסדת, לא מאומת אוטומטית
  added_by    TEXT,
  added_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  active      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS review_snapshots (
  item_key   TEXT NOT NULL,
  hash       TEXT NOT NULL,
  content    TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (item_key, hash)
);

CREATE TABLE IF NOT EXISTS review_decisions (
  id            TEXT PRIMARY KEY,
  item_key      TEXT NOT NULL,
  hash          TEXT NOT NULL,
  reviewer_id   TEXT,               -- נשאר גם אם הסוקרת עזבה (שם ותפקיד נשמרים כאן לתיעוד)
  reviewer_name TEXT NOT NULL,
  reviewer_role TEXT NOT NULL,
  decision      TEXT NOT NULL CHECK (decision IN ('approve','reject','changes')),
  notes         TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_review_item ON review_decisions(item_key, created_at);
