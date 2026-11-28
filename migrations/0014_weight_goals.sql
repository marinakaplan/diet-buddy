-- יעד משקל אישי: יעד, קצב ושקילה שבועית. פרטי לגמרי: לא מוצג בקבוצה ולא בפיד.
-- כל המספרים מחושבים בקוד דטרמיניסטי (src/coach/weight.js), לא בידי מודל.
CREATE TABLE IF NOT EXISTS weight_goals (
  user_id      TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  height_cm    REAL,
  start_weight REAL,
  start_date   TEXT,
  goal_weight  REAL,
  asked_goal   REAL,                -- מה שביקשה במקור, אם תוקן לטווח הבריא
  pace         REAL,                -- ק"ג לשבוע
  weigh_day    INTEGER,             -- 0=ראשון ... 6=שבת
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused','done')),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
