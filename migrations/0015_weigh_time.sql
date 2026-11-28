-- שעת השקילה השבועית (HH:MM, לפי אזור הזמן שלה). התזכורת נשלחת ביום ובשעה שבחרה, ומכבדת שעות שקטות.
ALTER TABLE weight_goals ADD COLUMN weigh_time TEXT NOT NULL DEFAULT '07:30';
