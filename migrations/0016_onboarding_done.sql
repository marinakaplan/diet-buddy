-- מי שסיימה את שיחת ההיכרות לפני שנוסף שלב "עד 3 הרגלים" נשארה על שלב 8. מעבירות ל-10 (הסתיים),
-- כדי שאישור של אתגר רגיל מהמאמנת לא יפתח אצלה שוב את סוף ההיכרות.
UPDATE coach_profiles SET onboarding_step = 10 WHERE status = 'active' AND onboarding_step = 8;
-- שעת שקילה שנפלה בתוך השעות השקטות (ברירת המחדל 07:30 מול שקט עד 08:00): מזיזות לסוף השעות השקטות
UPDATE weight_goals SET weigh_time = (SELECT p.quiet_end FROM coach_profiles p WHERE p.user_id = weight_goals.user_id)
 WHERE weigh_time = '07:30' AND EXISTS (SELECT 1 FROM coach_profiles p WHERE p.user_id = weight_goals.user_id AND p.quiet_start > p.quiet_end AND ('07:30' >= p.quiet_start OR '07:30' < p.quiet_end));
