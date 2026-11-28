-- המלווה לאוכל: הבנה של המודל על איך היא אוכלת (נבנית מהארוחות שרשמה) והצעות קטנות עם מעקב "עזר / לא עזר".
-- כל טענה בפרופיל נשענת על ארוחות אמיתיות שלה (מזהים); השרת מוחק טענה בלי ארוחות.
CREATE TABLE IF NOT EXISTS food_profile (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data       TEXT NOT NULL DEFAULT '{}',
  meals_n    INTEGER NOT NULL DEFAULT 0,
  last_meal  TEXT,
  model      TEXT,
  version    TEXT,
  built_at   TEXT NOT NULL,
  builds_day TEXT,
  builds_n   INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS food_suggestions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text       TEXT NOT NULL CHECK (length(text) <= 300),
  why        TEXT CHECK (why IS NULL OR length(why) <= 300),
  slot       TEXT,
  kind       TEXT,
  based_on   INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','trying','helped','not_helped','declined','expired')),
  note       TEXT CHECK (note IS NULL OR length(note) <= 300),
  check_on   TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_food_suggestions_user ON food_suggestions(user_id, status);
