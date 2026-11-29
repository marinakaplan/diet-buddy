-- התוכנית של השבוע: ארוחות ערב לשבוע, מחוברות לליווי (הבית, השיחה, המלווה לאוכל) ולמשוב שלה.
CREATE TABLE IF NOT EXISTS week_plans (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,
  data       TEXT NOT NULL DEFAULT '{}',          -- הכנה מראש לכמה ימים, רשימת קניות, הערות
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  model      TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_week_plans_user ON week_plans(user_id, status);
CREATE TABLE IF NOT EXISTS plan_meals (
  id          TEXT PRIMARY KEY,
  plan_id     TEXT NOT NULL REFERENCES week_plans(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date  TEXT NOT NULL,
  title       TEXT NOT NULL CHECK (length(title) <= 120),
  note        TEXT CHECK (note IS NULL OR length(note) <= 240),
  prep        TEXT CHECK (prep IS NULL OR length(prep) <= 200),   -- מה להכין יום קודם (למשל להוציא מהמקפיא)
  flex        INTEGER NOT NULL DEFAULT 0,                          -- ערב גמיש: שאריות / בחוץ / מה שבא
  status      TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','eaten','swapped','skipped')),
  feedback    TEXT CHECK (feedback IS NULL OR feedback IN ('loved','ok','no')),
  meal_log_id TEXT,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_plan_meals_user ON plan_meals(user_id, local_date);
