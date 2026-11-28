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
    pl.adjusted ? `${pl.askedGoal} ק״ג נמוך מהטווח הבריא לגובה שלך, ולכן היעד כאן הוא ${pl.goal} ק״ג.` : null,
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

/* ---------- מגמת משקל: מדידות גולמיות מול מגמה מחושבת ----------
   המגמה היא ממוצע נע מעריכי שמתחשב בזמן שעבר בין מדידות (EMA לפי זמן): ככל שעבר יותר זמן, המדידה החדשה מקבלת משקל גדול יותר.
   τ (ימים) ניתן להגדרה: 7 / 14 / 28. ברירת מחדל 14. אותן מדידות → תמיד אותה מגמה (דטרמיניסטי).
   כללי פרשנות:
     • פחות מ-3 מדידות, או פחות מ-14 יום בין הראשונה לאחרונה → לא מפרשות. מציגות רק את המדידות.
     • הערכה לזמן הגעה ליעד: רק עם 4 מדידות לפחות לאורך 21 יום, כשהמגמה בכיוון היעד ולא מהירה מדי. תמיד "הערכה", אף פעם לא מועד.
     • שינוי קצר טווח לא מתפרש כשומן שירד או עלה. מדברות על "המגמה", לא על הגוף. */
export const SMOOTHING = [7, 14, 28];
export const MIN_POINTS = 3, MIN_SPAN_DAYS = 14, PROJ_POINTS = 4, PROJ_SPAN_DAYS = 21, GAP_DAYS = 21;
const dayDiff = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
const r2 = (x) => Math.round(x * 100) / 100;
const weekStartOf = (d) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - t.getUTCDay()); return t.toISOString().slice(0, 10); };
export function trend(points, { tau = 14, goal = null, today = null } = {}) {
  const T = SMOOTHING.includes(Number(tau)) ? Number(tau) : 14;
  const pts = [...points].filter(p => p && p.local_date && Number(p.value) > 0).sort((a, b) => a.local_date.localeCompare(b.local_date) || String(a.id || '').localeCompare(String(b.id || '')));
  const series = []; let t = null, prev = null;
  for (const p of pts) {
    const v = Number(p.value);
    if (t == null) t = v; else { const dt = Math.max(1, dayDiff(prev, p.local_date)); t = t + (1 - Math.exp(-dt / T)) * (v - t); }
    series.push({ id: p.id || null, date: p.local_date, value: r1(v), trend: r1(t), gapBefore: prev ? dayDiff(prev, p.local_date) > GAP_DAYS : false, measured: true });
    prev = p.local_date;
  }
  const n = series.length; const span = n ? dayDiff(series[0].date, series[n - 1].date) : 0;
  const enough = n >= MIN_POINTS && span >= MIN_SPAN_DAYS;
  // שיפוע (ק"ג לשבוע) מרגרסיה לינארית על המגמה, ב-6 השבועות האחרונים
  let slope = null, rawSlope = null;
  if (enough) {
    const last = series[n - 1].date; const win = series.filter(s => dayDiff(s.date, last) <= 42);
    if (win.length >= 3) { const xs = win.map(s => dayDiff(win[0].date, s.date)), ys = win.map(s => s.trend); const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
      const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0); slope = den ? r2(xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / den * 7) : 0;
      // לבדיקת בטיחות: גם שיפוע המדידות הגולמיות (המגמה המוחלקת מאחרת אחרי ירידה מהירה)
      const rv = win.map(s => s.value); const mr = rv.reduce((a, b) => a + b, 0) / rv.length; rawSlope = den ? r2(xs.reduce((a, x, i) => a + (x - mx) * (rv[i] - mr), 0) / den * 7) : 0; }
  }
  const direction = slope == null ? null : Math.abs(slope) < 0.1 ? 'stable' : slope < 0 ? 'down' : 'up';
  const fast = slope != null && (slope < -1.5 || rawSlope < -1.5);
  const now = n ? series[n - 1].trend : null;
  let projection = null;
  if (goal && enough && n >= PROJ_POINTS && span >= PROJ_SPAN_DAYS && slope != null && slope <= -0.1 && !fast && now > goal) {
    const weeks = Math.ceil((now - goal) / -slope);
    if (weeks <= 104) projection = { weeks, label: 'estimate', basis: `${n} מדידות ב-${span} ימים` };
  }
  const stale = today && n ? dayDiff(series[n - 1].date, today) > GAP_DAYS : false;
  // תצוגה שבועית וחודשית: ממוצע המדידות הגולמיות בתקופה, והמגמה בסוף התקופה
  const group = (keyOf) => { const m = new Map(); for (const s of series) { const k = keyOf(s.date); const g = m.get(k) || { key: k, values: [], trend: null }; g.values.push(s.value); g.trend = s.trend; m.set(k, g); } return [...m.values()].map(g => ({ key: g.key, raw: r1(g.values.reduce((a, b) => a + b, 0) / g.values.length), n: g.values.length, trend: g.trend })); };
  return { tau: T, series, n, span, enough, slope, rawSlope, direction, fast, now, projection, stale, weekly: group(weekStartOf), monthly: group(d => d.slice(0, 7)),
    change: enough ? r1(series[n - 1].trend - series[0].trend) : null };
}
/* הסבר במילים — רק מה שהנתונים תומכים בו, בלי "שומן" ובלי תאריך יעד */
export function trendText(t, { goal = null } = {}) {
  if (!t || !t.n) return 'עוד אין מדידות.';
  if (!t.enough) return `יש ${t.n === 1 ? 'מדידה אחת' : `${t.n} מדידות`}. כדי לראות מגמה צריך לפחות ${MIN_POINTS} מדידות לאורך שבועיים, אז בינתיים אני לא מפרשת.`;
  const lines = [];
  if (t.direction === 'stable') lines.push(`המגמה יציבה בערך בשבועות האחרונים.`);
  else if (t.direction === 'down') lines.push(`המגמה יורדת, בערך ${Math.abs(t.slope)} ק״ג בשבוע בשבועות האחרונים.`);
  else lines.push(`המגמה עולה, בערך ${Math.abs(t.slope)} ק״ג בשבוע בשבועות האחרונים.`);
  if (t.fast) lines.push('זה מהר יותר מהקצב שקבענו. חשוב לי לשאול אם את אוכלת מספיק ומרגישה טוב.');
  if (t.projection && goal) lines.push(`אם המגמה תמשיך ככה, הערכה גסה: בעוד כ-${t.projection.weeks} שבועות. זו הערכה לפי ${t.projection.basis}, לא מועד ולא מבחן.`);
  if (t.stale) lines.push('המדידה האחרונה ישנה, אז המגמה מתארת את מה שהיה אז.');
  lines.push('כל מדידה בודדת זזה ממים, מלח, מחזור ושינה. המגמה מחליקה את זה, אבל גם היא לא אומרת כמה שומן ירד או עלה.');
  return lines.join('\n');
}
