/* מיקרו-למידה לפי מצב — לא פיד. שיעור אחד, רק כשהמצב שלה מתאים, ולא אותו שיעור שוב בתוך 21 יום.
   לכל שיעור: מקור, גרסה, תאריך עדכון וסטטוס סקירה. הניסוח נכתב בידי צוות המוצר ועוד לא נסקר מקצועית.
   שיעור קליני (שינה ותיאבון, אכילה גמישה) לא מוצג בכלל עד שאושר במרכז הסקירה. הדגל lessons נעול: בסביבת הבדיקות "רק אני", בייצור כבוי.
   המקורות כאן הם מחקרים וספרים אמיתיים שהניסוח נשען עליהם באופן כללי. הם לא אומתו מול הטקסט בידי אשת מקצוע. */
export const LESSONS_VERSION = 'lessons-v1.0';
export const LESSONS = [
  { id: 'all_or_nothing', version: 1, updated: '2026-11-28', review: 'pending', clinical: false, topic: 'הכול או כלום',
    title: 'גם חצי נחשב', body: 'המחשבה "אם לא עשיתי הכול, אז לא עשיתי כלום" היא אחת מדפוסי החשיבה הכי נפוצים. היא גורמת לוותר אחרי יום אחד לא מושלם. מה שעובד בפועל: גרסה קטנה של ההרגל בימים קשים, וממשיכות מחר בלי "להתחיל מחדש".',
    sources: [{ name: 'David D. Burns, Feeling Good: The New Mood Therapy (1980) — "all-or-nothing thinking"' }], situations: ['all_or_nothing_text', 'miss_after_streak'] },
  { id: 'sustainable_routines', version: 1, updated: '2026-11-28', review: 'pending', clinical: false, topic: 'הרגלים שמחזיקים',
    title: 'הרגל נבנה לאט, וזה בסדר', body: 'במחקר על היווצרות הרגלים, לקח למשתתפים בממוצע כ-66 יום עד שפעולה הפכה לאוטומטית, עם שונות גדולה בין אנשים. פעולה קטנה, באותו זמן ובאותו מקום, נבנית מהר יותר מפעולה גדולה.',
    sources: [{ name: 'Lally P. et al., How are habits formed, European Journal of Social Psychology (2010)' }], situations: ['new_habit'] },
  { id: 'busy_days', version: 1, updated: '2026-11-28', review: 'pending', clinical: false, topic: 'ימים עמוסים',
    title: 'תוכנית "אם... אז..." ליום עמוס', body: 'החלטה מראש בצורה "אם יהיה יום עמוס, אז אעשה את הגרסה של 5 דקות" מעלה את הסיכוי לבצע. ההחלטה כבר קיימת, ולא צריך כוח רצון ברגע עצמו.',
    sources: [{ name: 'Gollwitzer P.M. & Sheeran P., Implementation intentions and goal achievement: a meta-analysis, Advances in Experimental Social Psychology (2006)' }], situations: ['busy_today', 'busy_insight'] },
  { id: 'sleep_appetite', version: 1, updated: '2026-11-28', review: 'pending', clinical: true, topic: 'שינה ותיאבון',
    title: 'שינה ותיאבון', body: 'במחקרים קצרים, הגבלת שינה נקשרה לשינויים בהורמונים של רעב ושובע ולתיאבון גדול יותר. לכן אחרי לילה קצר, רעב גדול יותר הוא צפוי ולא כישלון.',
    sources: [{ name: 'Spiegel K. et al., Brief communication: sleep curtailment in healthy young men..., Annals of Internal Medicine (2004)' }], situations: ['short_sleep', 'sleep_insight'] },
  { id: 'flexible_eating', version: 1, updated: '2026-11-28', review: 'pending', clinical: true, topic: 'אכילה גמישה',
    title: 'גמישות במקום חוקים נוקשים', body: 'כללים נוקשים ("אסור לי לעולם") נקשרו במחקר לקושי גדול יותר לשמור על שינוי, וכללים גמישים לתוצאות טובות יותר. ארוחה אחת לא "הורסת" כלום.',
    sources: [{ name: 'Westenhoefer J. et al., Cognitive and weight-related correlates of flexible and rigid restrained eating behaviour, Eating Behaviors (1999)' }], situations: ['rigid_text'] },
  { id: 'social_support', version: 1, updated: '2026-11-28', review: 'pending', clinical: false, topic: 'תמיכה חברתית',
    title: 'יחד זה קל יותר', body: 'במחקר שבו משתתפות הצטרפו לתוכנית עם חברות, יותר מהן השלימו אותה ושמרו על השינוי. לא צריך קבוצה גדולה: חברה אחת שיודעת מה את מנסה לעשות כבר עוזרת.',
    sources: [{ name: 'Wing R.R. & Jeffery R.W., Benefits of recruiting participants with friends and increasing social support..., Journal of Consulting and Clinical Psychology (1999)' }], situations: ['no_circle', 'social_insight'] },
  { id: 'returning', version: 1, updated: '2026-11-28', review: 'pending', clinical: false, topic: 'חזרה אחרי הפסקה',
    title: 'חוזרות, לא מתחילות מאפס', body: 'באותו מחקר על הרגלים, פספוס של הזדמנות אחת לא פגע באופן ממשי בבניית ההרגל. הפסקה היא חלק מהדרך. ממשיכות מהגרסה הכי קטנה שאפשר היום.',
    sources: [{ name: 'Lally P. et al., How are habits formed, European Journal of Social Psychology (2010)' }], situations: ['returning'] },
  { id: 'progress', version: 1, updated: '2026-11-28', review: 'pending', clinical: false, topic: 'לראות התקדמות',
    title: 'לראות את ההתקדמות הקטנה', body: 'במחקר על מוטיבציה, הדבר שהכי השפיע על התחושה ביום היה התקדמות קטנה בדבר שחשוב. לכן שווה לרשום ניצחונות קטנים: הם תזכורת שמשהו זז, גם כשהמשקל או המספרים לא זזים.',
    sources: [{ name: 'Amabile T. & Kramer S., The Progress Principle (Harvard Business Review Press, 2011)' }], situations: ['victories', 'plateau'] },
];
const byId = Object.fromEntries(LESSONS.map(l => [l.id, l]));
/* האם מותר להציג: לא קליני, או קליני שאושר במרכז הסקירה */
export function servable(l, approvals = {}) { return !!l && (!l.clinical || approvals[`lesson:${l.id}`] === 'approved'); }
/* בחירה לפי מצב: מחזירה שיעור אחד או null. situations = רשימת מצבים שחושבו בקוד (לא מודל) */
export function select(situations, { approvals = {}, seen = new Set() } = {}) {
  for (const s of situations) for (const l of LESSONS) if (l.situations.includes(s) && servable(l, approvals) && !seen.has(l.id)) return { ...l, why: s };
  return null;
}
export const lessonOf = (id) => byId[id] || null;
/* זיהוי מצבים מטקסט שלה (דטרמיניסטי) */
export function textSituations(text) {
  const t = String(text || ''); const out = [];
  if (/(הרסתי הכול|הכול הלך|אין טעם|כבר נפלתי|מתחילה מחדש ביום ראשון|מחר מתחילה מחדש|או הכול או כלום)/.test(t)) out.push('all_or_nothing_text');
  if (/(אסור לי|לעולם לא אוכל|אף פעם לא אוכל|מחקתי את|בלי פחמימות בכלל)/.test(t)) out.push('rigid_text');
  if (/(חזרתי|נעלמתי|לא הייתי פה|אחרי הפסקה)/.test(t)) out.push('returning');
  return out;
}
