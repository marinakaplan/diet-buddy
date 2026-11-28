-- רכיבים לכל ארוחה (גם ארוחה שנרשמה בכתב) והערכת קלוריות בטווח — החלטת המייסדת (28.11.2026).
-- הערכה בלבד, לכל ארוחה בנפרד: בלי סכום יומי ובלי יעד. מוצג רק למי שהפעילה בעצמה (show_calories), ונעול בייצור.
ALTER TABLE meal_logs ADD COLUMN kcal_low INTEGER;
ALTER TABLE meal_logs ADD COLUMN kcal_high INTEGER;
ALTER TABLE meal_logs ADD COLUMN breakdown_at TEXT;
ALTER TABLE meal_logs ADD COLUMN breakdown_sure TEXT;
ALTER TABLE coach_profiles ADD COLUMN show_calories INTEGER NOT NULL DEFAULT 0;
