/* תוכן קבוע של המאמנת: אישיויות, המסע, ומאגר ידע עם מקורות.
   מאגר הידע: עקרונות כלליים בלבד, מגופים מוכרים, עם קישור למקור. אין כאן ערכים תזונתיים של מאכלים.
   סטטוס reviewed: false — עד שאשת מקצוע תעבור עליו. */

export const PROMPT_VERSION = 'coach-v2';
export const CONSENT_VERSION = 'coach-consent-v1';

export const PERSONALITIES = {
  boss: { name: 'הבוסית', desc: 'ישירה וקצרה. אומרת מה לעשות.', tone: 'ישירה, קצרה, תובענית ואוהבת. משפטים קצרים. בלי ריפוד.', hi: 'יאללה. מה הדבר האחד שאת עושה היום?' },
  expert: { name: 'המומחית', desc: 'מסבירה למה, עם מקורות.', tone: 'עניינית ומסבירה, מבוססת ידע, מפנה למקור ממאגר הידע כשזה רלוונטי. בלי מספרים קליניים.', hi: 'בואי נבין מה עובד אצלך, ונבנה מזה הרגל.' },
  friend: { name: 'החברה הכי טובה', desc: 'חמה, מפרגנת, בגובה העיניים.', tone: 'חמה, מפרגנת, בגובה העיניים, עם הומור קל. לא שיפוטית.', hi: 'היי 🙂 איך את היום, באמת?' },
  strategist: { name: 'האסטרטגית', desc: 'תכנון, מכשולים ותוכנית ב׳.', tone: 'מתכננת: שואלת מה עלול להפריע ובונה "אם… אז…". מעשית ומסודרת.', hi: 'מה עלול להפריע לך היום? בואי נכין תוכנית ב׳.' },
  adaptive: { name: 'מתאימה את עצמה', desc: 'משנה טון לפי איך שאת מרגישה.', tone: 'מתאימה את הטון למצב הרוח: רכה כשקשה, ישירה כשיש אנרגיה.', hi: 'אני כאן. ספרי לי איך את מגיעה להיום.' },
};

export const JOURNEYS = {
  healthy_weight: {
    name: 'משקל ואורח חיים בריא',
    adultOnly: true,
    intro: 'מסע של הרגלים קטנים: תנועה, שינה, אכילה רגועה ואנרגיה. בלי דיאטה, בלי ספירת קלוריות ובלי שקילה חובה.',
    focus: {
      energy: { label: 'יותר אנרגיה', picks: ['move_walk_30', 'food_8_water', 'move_bed_22'] },
      calm_eating: { label: 'אכילה רגועה', picks: ['food_no_screen_eating', 'food_no_tv_snacks', 'food_no_sweets_evening'] },
      movement: { label: 'לזוז יותר', picks: ['move_walk_30', 'move_8000_steps', 'move_workout_5'] },
      sleep: { label: 'לישון טוב יותר', picks: ['move_bed_22', 'move_no_phone_bed', 'move_stretch_10'] },
      weight: { label: 'הרגלים שתומכים במשקל', picks: ['food_veg_two_meals', 'food_no_sweet_drinks', 'move_walk_30'] },
    },
  },
};

export const KNOWLEDGE = [
  { id: 'kb_activity', title: 'תנועה בשבוע', text: 'למבוגרים מומלצות 150–300 דקות בשבוע של פעילות בעצימות בינונית (כמו הליכה מהירה), וכל תנועה עדיפה על ישיבה.', source: { name: 'WHO — Physical activity fact sheet', url: 'https://www.who.int/news-room/fact-sheets/detail/physical-activity' }, reviewed: false },
  { id: 'kb_veg', title: 'פירות וירקות', text: 'תזונה בריאה כוללת לפחות 400 גרם פירות וירקות ביום (בערך 5 מנות).', source: { name: 'WHO — Healthy diet fact sheet', url: 'https://www.who.int/news-room/fact-sheets/detail/healthy-diet' }, reviewed: false },
  { id: 'kb_sugar', title: 'סוכר חופשי', text: 'מומלץ שסוכר חופשי (סוכר מוסף, דבש, מיצים) יהיה פחות מ-10% מהאנרגיה היומית. שתייה מתוקה היא מקור מרכזי.', source: { name: 'WHO — Healthy diet fact sheet', url: 'https://www.who.int/news-room/fact-sheets/detail/healthy-diet' }, reviewed: false },
  { id: 'kb_salt', title: 'מלח', text: 'למבוגרים מומלץ פחות מ-5 גרם מלח ביום (בערך כפית).', source: { name: 'WHO — Healthy diet fact sheet', url: 'https://www.who.int/news-room/fact-sheets/detail/healthy-diet' }, reviewed: false },
  { id: 'kb_sleep', title: 'שינה', text: 'למבוגרים מומלצות 7 שעות שינה בלילה או יותר, באופן קבוע.', source: { name: 'AASM & SRS consensus, J Clin Sleep Med 2015', url: 'https://doi.org/10.5664/jcsm.4758' }, reviewed: false },
];
export const kbById = (id) => KNOWLEDGE.find(k => k.id === id) || null;
