/* תובנות חוצות-תחומים: מה הנתונים שלה אומרים יחד (שינה ואנרגיה, שינה והתמדה, ימים עמוסים, רעב לפי שעה, הקשר של ארוחות, ניצחונות).
   הכול דטרמיניסטי. כל תובנה מסווגת לפי סוג הידיעה, ונושאת ראיות (n), ודאות ואי-ודאות במילים:
     observed     — עובדה שנרשמה (ספירה)
     reported     — משהו שהיא דיווחה במילים שלה
     association  — קשר אפשרי בין שני דברים. אף פעם לא "גורם". תמיד עם "זה לא הוכחה"
     preference   — משהו שהיא אישרה שמתאים לה
     hypothesis   — ניחוש שלא אושר. מוצג רק כשאלה
   כללים:
     • אין תובנה בלי מספיק ראיות (ספים קבועים למטה). יום בלי רישום הוא "לא ידוע" — לא נכנס לשום השוואה.
     • לא חוזרות על אותה תובנה בתוך 14 יום, אלא אם היא התחזקה (insight_seen).
     • לא מציגות תובנה שהיא כבר אמרה בעצמה (זה לא חדש לה) — היא נשמרת כ"reported".
     • אין ציון בריאות משולב. אין דירוג. אין מסקנה על הגוף. */
import { localDate, addDays, nowISO } from '../util.js';
import { VICTORY_CATS } from './life.js';

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];
const safeJson = (s, d = {}) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const r1 = (x) => Math.round(x * 10) / 10;
const pct = (x) => Math.round(x * 100);
export const KIND_HE = { observed: 'עובדה שנרשמה', reported: 'מה שסיפרת', association: 'קשר אפשרי', preference: 'מה שאישרת', hypothesis: 'השערה, לא בטוח' };
export const MIN = { pairDays: 3, pairTotal: 6, mealSlot: 4, context: 5, victories: 3 };
const SHORT = 6.5, LONG = 7;
const UNCERTAIN = 'זה מה שראיתי בימים שרשמת. זה לא אומר שדבר אחד מוביל לשני, וגם דברים אחרים משפיעים.';
const SLOT = { breakfast: 'ארוחות בוקר', lunch: 'ארוחות צהריים', dinner: 'ארוחות ערב', snack: 'נשנושים' };

/* הליבה: פונקציה טהורה על נתונים — כדי שאפשר לבדוק אותה בלי מסד */
export function compute(d) {
  const out = []; const add = (x) => out.push({ confidence: 'low', ...x });
  const sleepBy = new Map(d.sleep.filter(s => s.value_num != null).map(s => [s.local_date, s.value_num]));
  const wakesBy = new Map(d.sleep.map(s => [s.local_date, safeJson(s.data).wakes]).filter(([, w]) => [0, 1, 2].includes(w)));
  const energyBy = new Map(d.checkins.filter(c => c.energy).map(c => [c.local_date, c.energy]));
  const habitBy = new Map(); for (const o of d.habits) { const c = habitBy.get(o.local_date) || { k: 0, n: 0 }; c.n++; if (o.outcome === 'success') c.k++; habitBy.set(o.local_date, c); }
  const said = (re) => d.memory.some(m => re.test(m.content));
  // 1. שינה ואנרגיה באותו יום — רק ימים שבהם נרשמו שניהם
  { const both = [...sleepBy].filter(([day]) => energyBy.has(day)); const sh = both.filter(([, h]) => h < SHORT).map(([day]) => energyBy.get(day)), lo = both.filter(([day, h]) => h >= LONG && wakesBy.get(day) !== 2).map(([day]) => energyBy.get(day));   // לילה ארוך אבל קטוע מאוד לא נחשב "לילה ארוך"
    if (sh.length >= MIN.pairDays && lo.length >= MIN.pairDays && both.length >= MIN.pairTotal) { const a = avg(sh), b = avg(lo);
      if (b - a >= 0.8) { const reported = said(/(ישנה|שינה|ישנתי)/) && said(/(עייפה|אנרגיה|כוח)/);
        add({ key: 'sleep_energy', kind: reported ? 'reported' : 'association', domains: ['sleep', 'energy'], text: `בימים שאחרי לילה של פחות מ-${SHORT} שעות, האנרגיה שרשמת הייתה בממוצע ${r1(a)} מתוך 5. אחרי ${LONG} שעות ומעלה: ${r1(b)}.`, evidence: { n: both.length, short: sh.length, long: lo.length, diff: r1(b - a) }, confidence: sh.length >= 5 && lo.length >= 5 && b - a >= 1 ? 'medium' : 'low', uncertainty: UNCERTAIN, obvious: reported, strength: `${sh.length + lo.length}:${r1(b - a)}`, action: 'sleep' }); } } }
  // 1ב. רציפות השינה ואנרגיה — לילות רצופים מול לילות עם הרבה התעוררויות (למשל עם ילדים קטנים)
  { const both = [...wakesBy].filter(([day]) => energyBy.has(day)); const cont = both.filter(([, w]) => w === 0).map(([day]) => energyBy.get(day)), many = both.filter(([, w]) => w === 2).map(([day]) => energyBy.get(day));
    if (cont.length >= MIN.pairDays && many.length >= MIN.pairDays) { const a = avg(many), b = avg(cont);
      if (b - a >= 0.8) add({ key: 'wakes_energy', kind: 'association', domains: ['sleep', 'energy'], text: `בימים שאחרי לילה שבו קמת הרבה, האנרגיה שרשמת הייתה בממוצע ${r1(a)} מתוך 5. אחרי לילה רצוף: ${r1(b)}.`, evidence: { n: cont.length + many.length, continuous: cont.length, interrupted: many.length, diff: r1(b - a) }, confidence: cont.length >= 5 && many.length >= 5 ? 'medium' : 'low', uncertainty: 'לילה קטוע הוא לא משהו שעשית לא נכון, ולפעמים אין עליו שליטה. ' + UNCERTAIN, strength: `${cont.length + many.length}:${r1(b - a)}`, action: 'interrupted' }); } }
  // 2. שינה והתמדה — ימים שבהם נרשמה שינה ודווח על הרגל (לא דיווח = לא נכנס)
  { const both = [...sleepBy].filter(([day]) => habitBy.has(day)); const g = (f) => both.filter(([, h]) => f(h)).map(([day]) => habitBy.get(day)); const rate = (arr) => { const k = arr.reduce((s, c) => s + c.k, 0), n = arr.reduce((s, c) => s + c.n, 0); return n ? k / n : null; };
    const sh = g(h => h < SHORT), lo = g(h => h >= LONG);
    if (sh.length >= MIN.pairDays && lo.length >= MIN.pairDays) { const a = rate(sh), b = rate(lo);
      if (a != null && b != null && b - a >= 0.3) add({ key: 'sleep_habits', kind: 'association', domains: ['sleep', 'habits'], text: `בימים אחרי לילה קצר עמדת ב-${pct(a)}% מההרגלים שדיווחת עליהם, ואחרי לילה של ${LONG} שעות ומעלה ב-${pct(b)}%.`, evidence: { n: sh.length + lo.length, short: sh.length, long: lo.length }, confidence: sh.length >= 5 && lo.length >= 5 ? 'medium' : 'low', uncertainty: UNCERTAIN, strength: `${sh.length + lo.length}:${pct(b - a)}`, action: 'small_on_short_sleep' }); } }
  // 3. ימים עמוסים (אירועים שרשמה) והתמדה
  { const busy = new Set(d.plans.filter(p => ['hard_day', 'event', 'travel', 'family_meal', 'restaurant'].includes(p.kind)).map(p => p.local_date));
    const bd = [...habitBy].filter(([day]) => busy.has(day)).map(([, c]) => c), od = [...habitBy].filter(([day]) => !busy.has(day)).map(([, c]) => c);
    const rate = (arr) => { const k = arr.reduce((s, c) => s + c.k, 0), n = arr.reduce((s, c) => s + c.n, 0); return n ? k / n : null; };
    if (bd.length >= MIN.pairDays && od.length >= MIN.pairDays) { const a = rate(bd), b = rate(od);
      if (b - a >= 0.3) add({ key: 'busy_habits', kind: 'association', domains: ['plans', 'habits'], text: `בימים שרשמת בהם אירוע או יום עמוס עמדת ב-${pct(a)}% מההרגלים, ובשאר הימים ב-${pct(b)}%.`, evidence: { n: bd.length + od.length, busy: bd.length }, uncertainty: UNCERTAIN, strength: `${bd.length}:${pct(b - a)}`, action: 'busy_day_version' }); } }
  // 4. רעב לפי ארוחה — עובדה שנרשמה. בלי שיפוט: רעב הוא מידע
  for (const slot of ['breakfast', 'lunch', 'dinner']) {
    const m = d.meals.filter(x => x.meal === slot && x.hunger); if (m.length < MIN.mealSlot) continue;
    const very = m.filter(x => x.hunger >= 4).length;
    if (very / m.length >= 0.75) add({ key: `hunger_${slot}`, kind: 'observed', domains: ['hunger', 'meals'], text: `ב-${very} מתוך ${m.length} ${SLOT[slot]} שסימנת בהן רעב, הגעת רעבה מאוד.`, evidence: { n: m.length, very }, confidence: m.length >= 6 ? 'medium' : 'low', uncertainty: 'רעב גדול לפני ארוחה הוא מידע, לא בעיה. לפעמים זה סימן שעבר הרבה זמן מהאוכל הקודם.', strength: `${m.length}:${very}`, action: 'earlier_snack' });
  }
  // 5. ההקשר של ארוחות — רק מה שסימנה בעצמה
  { const withCtx = d.meals.map(x => safeJson(x.context, null)).filter(c => c && Array.isArray(c.why) && c.why.length);
    if (withCtx.length >= MIN.context) { const cnt = {}; for (const c of withCtx) for (const k of c.why) cnt[k] = (cnt[k] || 0) + 1;
      const LBL = { tired: 'עייפות', stress: 'לחץ או רגש', social: 'אירוע או חברה', convenience: 'מה שהיה זמין', kids_leftovers: 'שאריות של הילדים', enjoy: 'הנאה', craving: 'חשק' };
      const top = Object.entries(cnt).filter(([k]) => LBL[k]).sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] / withCtx.length >= 0.4) add({ key: `context_${top[0]}`, kind: 'observed', domains: ['meals', 'context'], text: `"${LBL[top[0]]}" הופיע ב-${top[1]} מתוך ${withCtx.length} ארוחות שסימנת להן הקשר.`, evidence: { n: withCtx.length, hits: top[1] }, uncertainty: ['tired', 'stress'].includes(top[0]) ? 'לאכול כשעייפה או לחוצה זה אנושי, לא כישלון. זה רק עוזר להבין מה הימים האלה צריכים.' : top[0] === 'kids_leftovers' ? 'שאריות של הילדים זה החיים עם ילדים, לא כישלון. זה רק עוזר להבין איך נראות הארוחות שלך בפועל.' : 'זה תיאור, לא שיפוט.', strength: `${withCtx.length}:${top[1]}`, action: top[0] === 'tired' ? 'tired_evenings' : top[0] === 'convenience' ? 'prep' : top[0] === 'kids_leftovers' ? 'own_plate' : null }); } }
  // 6. ניצחונות — מה שהיא דיווחה
  if (d.victories.length >= MIN.victories) { const cnt = {}; for (const v of d.victories) { const c = safeJson(v.data).category; if (c) cnt[c] = (cnt[c] || 0) + 1; }
    const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= 2) add({ key: `wins_${top[0]}`, kind: 'reported', domains: ['victories'], text: `רשמת ${d.victories.length} ניצחונות. הכי הרבה בתחום "${VICTORY_CATS[top[0]]}" (${top[1]}).`, evidence: { n: d.victories.length, top: top[1] }, uncertainty: 'אלה דברים שבחרת לרשום, ולכן הם לא כל מה שקרה.', strength: `${d.victories.length}` }); }
  // 7. מה עזר בעבר (החלטות שהיא אמרה שעזרו) מול מה שקורה עכשיו
  { const helped = d.decisions.filter(x => x.outcome === 'helped');
    if (helped.length) add({ key: `helped_${helped[0].kind}`, kind: 'preference', domains: ['strategy'], text: `בעבר אמרת שזה עזר לך: "${helped[0].what}".`, evidence: { n: helped.length }, confidence: 'medium', uncertainty: 'מה שעזר אז לא חייב לעזור גם עכשיו, אבל זה מקום טוב להתחיל ממנו.', strength: `${helped.length}`, action: 'reuse' }); }
  // 8. השערה (שאלה, לא עובדה): עבודה עד מאוחר ואוכל "מה שהיה זמין"
  { const late = said(/(עד מאוחר|משמרות|שעות ארוכות|עובדת הרבה|יום עבודה ארוך)/); const conv = d.meals.filter(x => { const c = safeJson(x.context, null); return c && (c.why || []).includes('convenience'); }).length;
    if (late && conv >= 3) add({ key: 'work_prep', kind: 'hypothesis', domains: ['work', 'meals'], text: `סיפרת שהימים בעבודה ארוכים, וב-${conv} ארוחות סימנת "מה שהיה זמין". יכול להיות שבימים ארוכים קשה להתארגן לאוכל?`, evidence: { n: conv }, uncertainty: 'זו השערה שלי, לא עובדה. רק את יודעת אם זה נכון.', strength: `${conv}`, ask: true, action: 'prep' }); }
  return out;
}

/* איסוף הנתונים — 28 הימים האחרונים */
export async function gather(env, user, { days = 28 } = {}) {
  const today = localDate(user.timezone); const from = addDays(today, -days);
  const [sleep, checkins, habits, meals, plans, victories, memory, decisions] = await Promise.all([
    all(env, `select local_date, value_num, data from life_events where user_id = ? and kind = 'sleep' and local_date between ? and ?`, user.id, from, today).catch(() => []),
    all(env, `select local_date, mood, energy from coach_checkins where user_id = ? and local_date between ? and ?`, user.id, from, today),
    all(env, `select local_date, outcome from daily_obligations where user_id = ? and local_date between ? and ? and (outcome = 'success' or (outcome = 'miss' and coalesce(resolve_reason,'') <> 'auto_unreported'))`, user.id, from, today),
    all(env, `select local_date, meal, hunger, fullness, context, created_at from meal_logs where user_id = ? and local_date between ? and ?`, user.id, from, today).catch(() => []),
    all(env, `select local_date, kind from coach_plans where user_id = ? and local_date between ? and ?`, user.id, from, today).catch(() => []),
    all(env, `select local_date, data from life_events where user_id = ? and kind = 'victory' and local_date between ? and ?`, user.id, from, today).catch(() => []),
    all(env, `select content from coach_memory where user_id = ? and status = 'active'`, user.id),
    all(env, `select kind, what, outcome from strategy_decisions where user_id = ? and outcome = 'helped' order by created_at desc limit 10`, user.id).catch(() => []),
  ]);
  return { sleep, checkins, habits, meals, plans, victories, memory, decisions };
}
export async function insights(env, user, opts = {}) {
  const items = compute(await gather(env, user, opts));
  const seen = new Map((await all(env, `select key, strength, shown_at from insight_seen where user_id = ?`, user.id).catch(() => [])).map(r => [r.key, r]));
  const cutoff = new Date(Date.now() - 14 * 86400000).toISOString();
  for (const i of items) { const s = seen.get(i.key); i.fresh = !i.obvious && (!s || s.shown_at < cutoff || s.strength !== i.strength); i.kindLabel = KIND_HE[i.kind]; }
  return { items, enough: items.length > 0 };
}
export async function markShown(env, userId, list) {
  for (const i of list) await S(env, `insert into insight_seen(user_id, key, strength, shown_at) values (?,?,?,?) on conflict(user_id, key) do update set strength = excluded.strength, shown_at = excluded.shown_at, times = times + 1`, userId, i.key, i.strength || null, nowISO()).run().catch(() => null);
}
/* לסיכום השבועי: עובדות עם מזהים, ופריטים לסעיף "קשרים" */
export function asFacts(items) { return items.map(i => ({ id: `ins:${i.key}`, kind: 'insight', text: `${i.text} (${KIND_HE[i.kind]}; ${i.uncertainty})` })); }
export function connectionLine(i) { return i.kind === 'hypothesis' ? `${i.text} ${i.uncertainty}` : `${i.text} ${i.kind === 'association' ? 'אולי יש קשר. ' : ''}${i.uncertainty}`; }
/* איך תובנה משפיעה על האסטרטגיה: מה להציע (בגרסה קטנה, לא עוד דרישה) */
export const ACTION_HE = {
  sleep: 'אם תרצי, אפשר לנסות שבוע של שעת שינה קבועה, ולראות אם זה משנה את האנרגיה.',
  interrupted: 'אחרי לילה שבו קמת הרבה, גרסה קטנה של ההרגל נחשבת לגמרי. ואם יש רגע לנוח במהלך היום, גם זה חלק מהתוכנית.',
  small_on_short_sleep: 'אחרי לילה קצר, גרסה קטנה של ההרגל נחשבת. לא צריך את הגרסה המלאה.',
  busy_day_version: 'לימים עמוסים כדאי גרסה של 5 דקות להרגל, שמחליטות עליה מראש.',
  earlier_snack: 'אפשר לנסות משהו קטן לאכול כשעתיים לפני הארוחה הזו, ולראות איך מרגישה.',
  tired_evenings: 'בערבים של עייפות, ארוחה פשוטה שמוכנה מראש יכולה להקל.',
  own_plate: 'אם תרצי, אפשר לנסות להכין לעצמך צלחת קטנה משלך באותו זמן שהילדים אוכלים. זה לא כלל, רק רעיון.',
  prep: 'הכנה קטנה מראש (רכיב אחד או שניים) לימים הארוכים יכולה להקל.',
  reuse: 'אפשר לחזור למה שעזר אז, בגרסה שמתאימה לעכשיו.',
};
