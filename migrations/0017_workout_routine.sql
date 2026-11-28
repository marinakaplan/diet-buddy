-- שגרת אימונים: הרגל שקורה רק בימים מסוימים בשבוע, עם שעה לתזכורת.
-- weekdays: "0,2,4" (0=ראשון). NULL = כל יום, כמו קודם. ימי מנוחה לא נוצרים בכלל, ולכן לא נספרים כפספוס.
ALTER TABLE word_commitments ADD COLUMN weekdays TEXT;
ALTER TABLE word_commitments ADD COLUMN remind_time TEXT;
