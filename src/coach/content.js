/* תוכן קבוע של המאמנת: אישיויות, המסע, תחומי הפרופיל, מידע על אתגרי הספרייה, ומאגר ידע עם מקורות וגרסאות.
   מאגר הידע: עקרונות כלליים בלבד, מגופים רשמיים, עם קישור, גרסה ותאריך. אין כאן ערכים תזונתיים של מאכלים.
   כל פריט עובר סקירה של דיאטנית קלינית (kb_reviews). עד אז הסטטוס "ממתין לסקירה". */

export const PROMPT_VERSION = 'coach-v4';
export const CONSENT_VERSION = 'coach-consent-v2';

export const PERSONALITIES = {
  boss: { name: 'הבוסית', desc: 'ישירה וקצרה. אומרת מה לעשות.', tone: 'ישירה, קצרה, תובענית ואוהבת. משפטים קצרים. בלי ריפוד.', hi: 'יאללה. מה הדבר האחד שאת עושה היום?' },
  expert: { name: 'המומחית', desc: 'מסבירה למה, עם מקורות.', tone: 'עניינית ומסבירה, מבוססת ידע, מפנה למקור ממאגר הידע כשזה רלוונטי. בלי מספרים קליניים.', hi: 'בואי נבין מה עובד אצלך, ונבנה מזה הרגל.' },
  friend: { name: 'החברה הכי טובה', desc: 'חמה, מפרגנת, בגובה העיניים.', tone: 'חמה, מפרגנת, בגובה העיניים, עם הומור קל. לא שיפוטית, אבל לא מוותרת.', hi: 'היי 🙂 איך את היום, באמת?' },
  strategist: { name: 'האסטרטגית', desc: 'תכנון, מכשולים ותוכנית ב׳.', tone: 'מתכננת: שואלת מה עלול להפריע ובונה "אם… אז…". מעשית ומסודרת.', hi: 'מה עלול להפריע לך היום? בואי נכין תוכנית ב׳.' },
  adaptive: { name: 'מתאימה את עצמה', desc: 'משנה טון לפי איך שאת מרגישה.', tone: 'מתאימה את הטון למצב הרוח: רכה כשקשה, ישירה כשיש אנרגיה.', hi: 'אני כאן. ספרי לי איך את מגיעה להיום.' },
};

export const JOURNEYS = {
  healthy_weight: {
    name: 'משקל ואורח חיים בריא',
    adultOnly: true,
    intro: 'מסע של הרגלים קטנים: תנועה, שינה, אכילה רגועה ואנרגיה. בלי דיאטה, בלי ספירת קלוריות ובלי שקילה חובה.',
    focus: {
      energy: { label: 'יותר אנרגיה', picks: ['move_walk_30', 'food_8_water', 'move_bed_22', 'move_outside_15'] },
      calm_eating: { label: 'אכילה רגועה', picks: ['food_no_screen_eating', 'food_no_tv_snacks', 'food_no_sweets_evening', 'food_breakfast_home'] },
      movement: { label: 'לזוז יותר', picks: ['move_walk_30', 'move_8000_steps', 'move_workout_5', 'move_stretch_10'] },
      sleep: { label: 'לישון טוב יותר', picks: ['move_bed_22', 'move_no_phone_bed', 'move_stretch_10'] },
      weight: { label: 'הרגלים שתומכים במשקל', picks: ['food_veg_two_meals', 'food_no_sweet_drinks', 'move_walk_30', 'food_cook_home'] },
    },
  },
};

/* תחומי הפרופיל. המאמנת לומדת אותם בהדרגה: שאלה אחת בכל פעם, בשיחה, לא שאלון.
   health_note נשאל רק אחרי הסכמה מפורשת (consent: health_info). */
export const DOMAINS = {
  why: { label: 'למה עכשיו', q: 'מה גרם לך לרצות שינוי דווקא עכשיו?', quick: [] },
  routine: { label: 'שגרת יום', q: 'איך נראה אצלך יום רגיל, מהבוקר עד הערב? אפשר בקצרה.', quick: [] },
  work: { label: 'עבודה ושעות', q: 'מה שעות העבודה שלך? יש ימים ארוכים במיוחד?', quick: [{ label: 'משמרות', value: 'משמרות' }, { label: 'שעות קבועות', value: 'שעות קבועות' }, { label: 'מהבית', value: 'עובדת מהבית' }, { label: 'לא עובדת כרגע', value: 'לא עובדת כרגע' }] },
  sleep: { label: 'שינה', q: 'מתי את בדרך כלל הולכת לישון, ואיך את קמה בבוקר?', quick: [] },
  family: { label: 'משפחה ומחויבויות', q: 'מי בבית איתך, ומה דורש ממך הכי הרבה זמן ביום?', quick: [] },
  allergies: { label: 'אלרגיות ורגישויות', q: 'יש אוכל שאסור לך או שאת רגישה אליו? (אלרגיה, רגישות, צמחונות, כשרות)', quick: [{ label: 'אין', value: 'אין לי אלרגיות או מגבלות אוכל' }, { label: 'צמחונית', value: 'צמחונית' }, { label: 'שומרת כשרות', value: 'שומרת כשרות' }] },
  food: { label: 'העדפות אוכל', q: 'מה את הכי אוהבת לאכול? ויש משהו שאת לא אוכלת?', quick: [] },
  cooking: { label: 'קניות ובישול', q: 'מי מבשל אצלכם ועושה קניות? כמה זמן יש לך לזה בשבוע?', quick: [{ label: 'אני', value: 'אני מבשלת ועושה קניות' }, { label: 'מתחלקים', value: 'מתחלקים בבישול ובקניות' }, { label: 'כמעט לא מבשלת', value: 'כמעט לא מבשלת' }] },
  activity: { label: 'תנועה', q: 'איזו תנועה יש היום בשבוע שלך, גם אם קטנה?', quick: [{ label: 'כמעט כלום', value: 'כמעט לא זזה כרגע' }, { label: 'הליכות', value: 'הולכת לפעמים' }, { label: 'אימונים', value: 'מתאמנת באופן קבוע' }] },
  history: { label: 'ניסיונות קודמים', q: 'ניסית בעבר לשנות משהו דומה? מה עבד, ומה גרם לזה להפסיק?', quick: [] },
  challenge: { label: 'מה הכי קשה', q: 'מתי ביום הכי קשה לך לעמוד במה שהחלטת?', quick: [{ label: 'בבוקר', value: 'הבוקר הכי קשה לי' }, { label: 'אחרי העבודה', value: 'אחרי העבודה הכי קשה לי' }, { label: 'בערב', value: 'בערב הכי קשה לי' }, { label: 'בסופ״ש', value: 'בסופי שבוע הכי קשה לי' }] },
  communication: { label: 'סגנון שמתאים לי', q: 'כשאת לא עומדת במשהו, מה עוזר לך יותר: שיגידו לך ישר, או שיתנו לך רגע?', quick: [{ label: 'ישר', value: 'עוזר לי שאומרים לי ישר' }, { label: 'רגע', value: 'עוזר לי שנותנים לי רגע' }, { label: 'תלוי ביום', value: 'תלוי ביום' }] },
  support: { label: 'תמיכה', q: 'מי בחיים שלך יכולה לתמוך בך בתהליך הזה?', quick: [] },
  health_note: { label: 'בריאות (בהסכמה)', q: 'יש משהו בריאותי שחשוב שאדע? למשל הריון, סוכרת, תרופות, או תקופה שהאוכל היה קשה. זה לא חובה.', quick: [{ label: 'אין', value: 'none' }, { label: 'מעדיפה לא לפרט', value: 'skip' }] },
};
export const DOMAIN_ORDER = ['why', 'challenge', 'routine', 'work', 'sleep', 'history', 'activity', 'family', 'food', 'allergies', 'cooking', 'communication', 'support'];
/* קטגוריות ישנות (שלב 1) ← תחום */
export const LEGACY = { goal: 'why', motivation: 'why', barrier: 'challenge', preference: 'food', constraint: 'challenge', context: 'routine' };
export const domainOf = (c) => DOMAINS[c] ? c : LEGACY[c] || 'routine';

/* מידע על אתגרי הספרייה: מתי ביום, כמה מאמץ, וגרסה קלה יותר (לשינוי אסטרטגיה אחרי פספוסים) */
export const LIB_META = {
  move_walk_30: { time: 'any', effort: 2, easier: { title: 'הליכה 10 דקות', rule: '10 דקות הליכה, מתי שנוח.', icon: 'walk' } },
  move_walk_anyway: { time: 'any', effort: 2, easier: { title: 'הליכה 10 דקות', rule: '10 דקות הליכה, מתי שנוח.', icon: 'walk' } },
  move_8000_steps: { time: 'any', effort: 3, easier: { title: '5,000 צעדים', rule: 'מונה הצעדים מראה 5,000 עד סוף היום.', icon: 'run' } },
  move_workout_5: { time: 'any', effort: 1 },
  move_stretch_10: { time: 'any', effort: 1, easier: { title: '3 דקות מתיחות', rule: 'שלוש דקות מתיחות, בבוקר או בערב.', icon: 'meditate' } },
  move_outside_15: { time: 'day', effort: 1 },
  move_bed_22: { time: 'evening', effort: 2, easier: { title: 'במיטה עד 23:00', rule: 'ב-23:00 במיטה, אורות כבויים.', icon: 'sleep' } },
  move_sleep_by_23: { time: 'evening', effort: 2, easier: { title: 'במיטה עד 23:00', rule: 'ב-23:00 במיטה, אורות כבויים.', icon: 'sleep' } },
  move_no_phone_bed: { time: 'evening', effort: 2 },
  food_8_water: { time: 'any', effort: 1, easier: { title: '4 כוסות מים', rule: 'ארבע כוסות מים עד סוף היום.', icon: 'water' } },
  food_no_sweets_evening: { time: 'evening', effort: 3, easier: { title: 'מתוק אחד קטן בערב, בישיבה', rule: 'אם בא לי מתוק בערב: מנה אחת, על צלחת, בישיבה.', icon: 'noSugar' } },
  food_no_tv_snacks: { time: 'evening', effort: 2 },
  food_no_screen_eating: { time: 'any', effort: 2, easier: { title: 'ארוחה אחת בלי מסך', rule: 'ארוחה אחת ביום בלי טלפון, טלוויזיה או מחשב.', icon: 'noPhone' } },
  food_breakfast_home: { time: 'morning', effort: 1 },
  food_veg_two_meals: { time: 'any', effort: 2, easier: { title: 'ירק בארוחה אחת', rule: 'ירק בארוחה אחת לפחות היום.', icon: 'leaf' } },
  food_no_sweet_drinks: { time: 'any', effort: 2 },
  food_cook_home: { time: 'evening', effort: 3, easier: { title: 'לבשל פעמיים בשבוע', rule: 'ביום הזה: ארוחה מבושלת בבית, או ירקות חתוכים מוכנים למחר.', icon: 'home' } },
};

export const KNOWLEDGE = [
  { id: 'kb_mediterranean', version: 1, updated: '2026-11-27', title: 'תזונה ים תיכונית', text: 'ההנחיות הלאומיות בישראל ממליצות על תזונה בסגנון ים תיכוני: הרבה ירקות, פירות, קטניות ודגנים מלאים, שמן זית, ומעט מזון מעובד מאוד ומשקאות ממותקים. מים כמשקה העיקרי.', source: { name: 'משרד הבריאות — הנחיות התזונה הלאומיות (2020)', url: 'https://www.gov.il/BlobFolder/guide/dietary-guidelines/he/files_publications_food_dietary-guidelines.pdf', published: '2020-06' } },
  { id: 'kb_activity', version: 2, updated: '2026-11-27', title: 'תנועה בשבוע', text: 'למבוגרים מומלצות 150–300 דקות בשבוע של פעילות בעצימות בינונית (כמו הליכה מהירה), ופעמיים בשבוע חיזוק שרירים. כל תנועה עדיפה על ישיבה.', source: { name: 'משרד הבריאות — פעילות גופנית למבוגרים', url: 'https://efsharibari.health.gov.il/active-life/physical-activity-at-any-age/adults/', published: null }, also: { name: 'WHO — Physical activity', url: 'https://www.who.int/news-room/fact-sheets/detail/physical-activity' } },
  { id: 'kb_veg', version: 1, updated: '2026-11-27', title: 'פירות וירקות', text: 'תזונה בריאה כוללת לפחות 400 גרם פירות וירקות ביום (בערך 5 מנות).', source: { name: 'WHO — Healthy diet', url: 'https://www.who.int/news-room/fact-sheets/detail/healthy-diet', published: null } },
  { id: 'kb_sugar', version: 1, updated: '2026-11-27', title: 'סוכר חופשי', text: 'מומלץ שסוכר חופשי (סוכר מוסף, דבש, מיצים) יהיה פחות מ-10% מהאנרגיה היומית. שתייה מתוקה היא מקור מרכזי.', source: { name: 'WHO — Healthy diet', url: 'https://www.who.int/news-room/fact-sheets/detail/healthy-diet', published: null } },
  { id: 'kb_salt', version: 1, updated: '2026-11-27', title: 'מלח', text: 'למבוגרים מומלץ פחות מ-5 גרם מלח ביום (בערך כפית).', source: { name: 'WHO — Healthy diet', url: 'https://www.who.int/news-room/fact-sheets/detail/healthy-diet', published: null } },
  { id: 'kb_sleep', version: 2, updated: '2026-11-27', title: 'שינה', text: 'מבוגרים צריכים בדרך כלל 7–8 שעות שינה בלילה. שעת שינה קבועה ומסכים כבויים לפני השינה עוזרים.', source: { name: 'משרד הבריאות — היגיינת שינה', url: 'https://me.health.gov.il/mental-health/learn-more/wellness/sleep-hygiene/', published: null }, also: { name: 'AASM & SRS, J Clin Sleep Med 2015', url: 'https://doi.org/10.5664/jcsm.4758' } },
  { id: 'kb_ed_care', version: 1, updated: '2026-11-27', title: 'הפרעות אכילה — איפה מקבלים עזרה', text: 'הפרעות אכילה מטופלות בידי צוות מקצועי. הכתובת הראשונה: רופאת המשפחה בקופת החולים. במצוקה רגשית: ער״ן 1201.', source: { name: 'משרד הבריאות — טיפול בהפרעות אכילה', url: 'https://me.health.gov.il/mental-health/information-and-updates/pathology/eating-disorders/care/', published: null } },
];
export const kbById = (id) => KNOWLEDGE.find(k => k.id === id) || null;
