-- מאגר מזון (מסד D1 נפרד: mila-foods, רק בסביבת הבדיקות).
-- נתוני ייחוס בלבד, בלי שום מידע על משתמשות. קריאה דרך השרת; כתיבה רק מסקריפטי הייבוא ומשמירת מוצר שנסרק.
-- כל הערכים ל־100 גרם (במוצרי Open Food Facts נוזליים ייתכן 100 מ"ל: ראו per). NULL = אין נתון במקור. לא משלימים ולא מנחשים.

CREATE TABLE IF NOT EXISTS foods (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('tzameret', 'off', 'usda')),
  source_id TEXT NOT NULL,
  source_rank INTEGER NOT NULL,            -- 0 צמרת, 1 Open Food Facts, 2 USDA
  name_he TEXT,
  name_en TEXT,
  brand TEXT,
  name_norm TEXT NOT NULL,                 -- לחיפוש: src/foods/norm.js
  barcode TEXT,
  per TEXT NOT NULL DEFAULT '100g' CHECK (per IN ('100g', '100ml')),
  kcal REAL, protein_g REAL, fat_g REAL, sat_fat_g REAL,
  carbs_g REAL, sugar_g REAL, fiber_g REAL, sodium_mg REAL,
  extra_nutrients TEXT,                    -- JSON: שאר הרכיבים, בשמות ובמידות של המקור
  src_hash TEXT NOT NULL,                  -- טביעת אצבע של השורה במקור: ייבוא חוזר לא כותב שורות שלא השתנו
  updated_at TEXT NOT NULL,
  UNIQUE (source, source_id)
);
CREATE INDEX IF NOT EXISTS foods_barcode ON foods(barcode) WHERE barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS foods_norm ON foods(name_norm);   -- חיפוש של שתי אותיות (לפי תחילת השם)

-- יחידות מידה: כמה גרם ביחידה. "גרם" זמין תמיד בקוד ולא נשמר כאן.
CREATE TABLE IF NOT EXISTS food_units (
  food_id INTEGER NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
  unit_name TEXT NOT NULL,
  grams REAL NOT NULL CHECK (grams > 0),
  PRIMARY KEY (food_id, unit_name)
);

-- חיפוש: FTS5 עם trigram (מחרוזות של 3 תווים ומעלה, בתוך מילים)
CREATE VIRTUAL TABLE IF NOT EXISTS foods_fts USING fts5(name_norm, content='foods', content_rowid='id', tokenize='trigram');
CREATE TRIGGER IF NOT EXISTS foods_ai AFTER INSERT ON foods BEGIN
  INSERT INTO foods_fts(rowid, name_norm) VALUES (new.id, new.name_norm);
END;
CREATE TRIGGER IF NOT EXISTS foods_ad AFTER DELETE ON foods BEGIN
  INSERT INTO foods_fts(foods_fts, rowid, name_norm) VALUES ('delete', old.id, old.name_norm);
END;
CREATE TRIGGER IF NOT EXISTS foods_au AFTER UPDATE OF name_norm ON foods BEGIN
  INSERT INTO foods_fts(foods_fts, rowid, name_norm) VALUES ('delete', old.id, old.name_norm);
  INSERT INTO foods_fts(rowid, name_norm) VALUES (new.id, new.name_norm);
END;

-- ברקוד שלא נמצא ב־Open Food Facts: לא פונים שוב במשך שבוע
CREATE TABLE IF NOT EXISTS barcode_misses (
  barcode TEXT PRIMARY KEY,
  checked_at TEXT NOT NULL
);

-- יומן ייבוא: כמה נוספו, עודכנו, לא השתנו, ודוגמה לשורות שדולגו
CREATE TABLE IF NOT EXISTS food_import_runs (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  release TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  inserted INTEGER, updated INTEGER, unchanged INTEGER, skipped INTEGER,
  units INTEGER,
  skipped_sample TEXT
);
