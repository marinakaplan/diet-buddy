-- מה יש בבית: נלמד מקבלות (צילום מסך או טקסט), מסימונים ברשימת הקניות ומ"יש בבית".
-- נשמר רק שם כללי של המוצר (למשל "עגבניות"), קטגוריה ותאריך קנייה. לא תמונה, לא מחירים, לא סניף ולא פרטי תשלום.
CREATE TABLE IF NOT EXISTS pantry_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  gkey TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'have' CHECK (status IN ('have', 'out')),
  staple INTEGER NOT NULL DEFAULT 0,
  buys INTEGER NOT NULL DEFAULT 0,
  last_bought TEXT,
  source TEXT,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS pantry_user_key ON pantry_items(user_id, gkey);
-- איפה היא קונה: ירקות ופירות באונליין או בסופר, ושם הרשת (לכותרת ברשימה)
ALTER TABLE coach_profiles ADD COLUMN shop_prefs TEXT;
