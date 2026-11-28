/* יעד משקל, קצב ושקילה שבועית — הכול מחושב כאן, בקוד דטרמיניסטי. מודל לא קובע מספרים.
   החלטת המייסדת (28.11.2026): המאמנת מדברת על משקל בגלוי, קובעת יעד וקצב, ומלווה בשקילה שבועית.
   סטטוס מקצועי: עוד לא נסקר בידי דיאטנית או רופא/ה. נעול בייצור (flags.js: LOCKED).
   גבולות קבועים:
     • יעד לא נמוך מ-BMI 18.5 לגובה שלה. בקשה נמוכה יותר מתוקנת לגבול, בלי ויכוח ובלי שיפוט.
     • קצב: ברירת מחדל חצי ק"ג לשבוע. מקסימום הנמוך מבין 1 ק"ג ו-1% ממשקל הגוף לשבוע. מינימום רבע ק"ג.
     • שקילה: פעם בשבוע לכל היותר. מסתכלות על מגמה, לא על יום בודד.
     • לא זמין למי שסיפרה על קושי סביב אכילה (עכשיו או בעבר), בהריון, או עם יעד בקצב קיצוני — ואז מסע בלי מספרים. */
export const BMI_FLOOR = 18.5;
export const PACES = [0.25, 0.5, 0.75, 1];
const r1 = (x) => Math.round(x * 10) / 10;
const ceilHalf = (x) => Math.ceil(x * 2) / 2;
export const WEEKDAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

/* מספר מתוך טקסט חופשי ("בערך 84", "84.5 קילו", "1.65 מ'") */
export function parseNumber(text) {
  const m = String(text || '').replace(',', '.').match(/\d+(?:\.\d+)?/); return m ? Number(m[0]) : null;   // המספר כולו (1000 לא נקרא כ-100)
}
export function parseWeight(text) { const n = parseNumber(text); return n && n >= 35 && n <= 300 ? r1(n) : null; }
export function parseHeight(text) {
  let n = parseNumber(text); if (!n) return null;
  if (n > 1.2 && n < 2.3) n = n * 100;   // כתבה במטרים
  return n >= 130 && n <= 220 ? Math.round(n) : null;
}
export const healthyFloor = (heightCm) => ceilHalf(BMI_FLOOR * (heightCm / 100) ** 2);
export const maxPace = (weight) => Math.max(0.25, Math.min(1, Math.floor(weight * 0.01 * 4) / 4));

/* התוכנית: יעד בטווח הבריא, קצב מותר, משך משוער ואבן דרך ראשונה (5%) */
export function plan({ height, weight, goal, pace = 0.5 }) {
  const floor = healthyFloor(height);
  let g = r1(goal); let adjusted = false;
  if (g < floor) { g = floor; adjusted = true; }
  const bmi = r1(weight / (height / 100) ** 2);
  const lean = bmi < 20;   // בצד הנמוך של הטווח הבריא, או מתחתיו: שמירה, לא ירידה
  const under = bmi < BMI_FLOOR;
  const maintain = g >= weight || lean;
  const top = maxPace(weight);
  const p = maintain ? 0 : Math.min(top, Math.max(0.25, PACES.reduce((a, b) => Math.abs(b - pace) < Math.abs(a - pace) ? b : a)));
  const toLose = maintain ? 0 : r1(weight - g);
  const weeks = maintain ? 0 : Math.ceil(toLose / p);
  const milestone = maintain ? null : Math.max(g, r1(weight * 0.95));
  if (lean) g = r1(weight);
  return { height, weight, goal: g, lean, under, askedGoal: adjusted ? r1(goal) : null, adjusted, floor, maintain, pace: p, maxPace: top, toLose, weeks, milestone, bmiNow: r1(weight / (height / 100) ** 2) };
}
export const slower = (pace) => PACES[Math.max(0, PACES.indexOf(pace) - 1)] || 0.25;
export const faster = (pace, weight) => Math.min(maxPace(weight), PACES[Math.min(PACES.length - 1, PACES.indexOf(pace) + 1)] || 1);

const paceText = (p) => p === 0.25 ? 'רבע קילו בשבוע' : p === 0.5 ? 'חצי קילו בשבוע' : p === 0.75 ? '750 גרם בשבוע' : 'קילו בשבוע';
const durText = (w) => w <= 8 ? `${w} שבועות` : `${Math.round(w / 4.3)} חודשים (${w} שבועות)`;
/* הטקסט שהמאמנת מציגה. בלי שיפוט גוף, בלי "צריך", בלי מספרי BMI */
const toMin = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
const fromMin = (x) => `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
export function inQuietHours(t, qs, qe) { if (!qs || !qe) return false; const x = toMin(t), a = toMin(qs), b = toMin(qe); return a <= b ? x >= a && x < b : x >= a || x < b; }
/* שעה שלא נופלת בשעות השקטות: אם 07:30 בתוכן, השעה שבה הן נגמרות (ולכל המוקדם 07:30) */
export function weighTimeOutsideQuiet(t, qs, qe) { return inQuietHours(t, qs, qe) ? fromMin(Math.max(toMin(qe), toMin(t))) : t; }
export const validTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t || '')) ? String(t) : null;
export function planText(pl, weighDay, weighTime = '07:30') {
  if (pl.under) return [`המשקל שלך היום נמוך מהטווח הבריא לגובה שלך, אז אני לא אלווה ירידה. אם זה מדאיג אותך, או שהאוכל מרגיש קשה, כדאי לדבר עם רופאה.`, `אשמח ללוות אותך בהרגלים שנותנים כוח, אנרגיה ושקט סביב אוכל.`].join('\n');
  if (pl.lean) return [`המשקל שלך היום כבר בטווח הבריא לגובה שלך, אז אני לא אלווה ירידה נוספת. כן אשמח ללוות אותך בהרגלים שנותנים כוח, אנרגיה ושקט סביב אוכל.`, `אם תרצי, שקילה פעם בשבוע, ביום ${WEEKDAYS[weighDay]} ב-${weighTime}, רק כדי לראות שהמגמה יציבה.`].join('\n');
  if (pl.maintain) return [`היעד שביקשת (${pl.goal} ק״ג) לא נמוך מהמשקל שלך היום, אז נתמקד בשמירה: הרגלים שמחזיקים את המשקל יציב ונותנים לך כוח.`, `שקילה פעם בשבוע, ביום ${WEEKDAYS[weighDay]} ב-${weighTime}, רק כדי לראות שהמגמה יציבה.`].join('\n');
  return [
    pl.adjusted ? `${pl.askedGoal} ק״ג נמוך מהטווח הבריא לגובה שלך. אני לא אלווה יעד כזה, אבל אלווה אותך בשמחה עד ${pl.goal} ק״ג, ושם נראה איך את מרגישה.` : null,
    `התוכנית שלך:`,
    `• היום: ${pl.weight} ק״ג. היעד: ${pl.goal} ק״ג (${pl.toLose} ק״ג).`,
    `• קצב: ${paceText(pl.pace)}, בערך ${durText(pl.weeks)}. לפי ה-CDC, מי שיורדות בהדרגה, חצי קילו עד קילו בשבוע, נוטות יותר לשמור על התוצאה.`,
    pl.milestone && pl.milestone > pl.goal ? `• אבן דרך ראשונה: ${pl.milestone} ק״ג (5% מהמשקל שלך). נחגוג אותה כשנגיע.` : null,
    `• שקילה: פעם בשבוע, ביום ${WEEKDAYS[weighDay]} ב-${weighTime}, ואזכיר לך. המשקל זז מיום ליום ממים, מלח ומחזור, אז מסתכלות רק על המגמה. את היום והשעה אפשר לשנות ב"המסע".`,
    `• הקצב הוא כיוון, לא מבחן. שבוע בלי ירידה זה חלק מהדרך, ונבין יחד מה קרה.`,
  ].filter(Boolean).join('\n');
}
/* מצב נוכחי מול היעד: מגמה של שקילות שבועיות */
export function progress(goal, weighIns) {
  if (!goal) return null;
  const items = [...weighIns].sort((a, b) => a.local_date.localeCompare(b.local_date));
  const last = items[items.length - 1]; const now = last ? last.value : goal.start_weight;
  const lost = r1(goal.start_weight - now);
  const total = r1(goal.start_weight - goal.goal_weight);
  const pct = total > 0 ? Math.max(0, Math.min(100, Math.round(lost / total * 100))) : null;
  return { start: goal.start_weight, now, goal: goal.goal_weight, lost, toGo: r1(Math.max(0, now - goal.goal_weight)), pct, lastDate: last ? last.local_date : goal.start_date, weighDay: goal.weigh_day, pace: goal.pace, count: items.length };
}
