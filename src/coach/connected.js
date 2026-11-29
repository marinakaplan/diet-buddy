/* נקודות הקצה של "מידע מחובר": רישום מהיר, ציר זמן, ניצחונות, רעב ושובע, מגמת משקל, העדפות הבית, תובנות, סיכום חודשי ושיעור לפי מצב.
   כל פעולה בודקת בשרת: הדגל, הזכאות (כולל אמצעי זהירות) והבעלות על הרשומה. אף בדיקה כזו לא נשענת על הנחיה למודל. */
import { err, uid, localDate, addDays, nowISO } from '../util.js';
import { can } from '../flags.js';
import * as L from './life.js';
import * as W from './weight.js';
import { insights, markShown, KIND_HE, ACTION_HE } from './insights.js';
import { LESSONS, select as selectLesson, servable } from './lessons.js';
import { approvalsMap } from './review.js';

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];
const profileOf = (env, userId) => first(env, `select * from coach_profiles where user_id = ?`, userId);
const hourOf = (user) => Number(new Intl.DateTimeFormat('en-US', { timeZone: user.timezone, hourCycle: 'h23', hour: 'numeric' }).format(new Date())) % 24;

async function needLife(env, user) {
  if (!(await can(env, user, 'life_log'))) throw err('NOT_AVAILABLE', 'היכולת הזו עוד לא פתוחה אצלך', 403);
  const p = await profileOf(env, user.id); if (!p) throw err('NOT_STARTED', 'צריך להתחיל קודם עם המאמנת', 400);
  return p;
}
/* האם מותר להציג לה מידע על משקל: הדגל, הזכאות (בגירות, הסכמה, אמצעי זהירות), ולא הסתירה בעצמה */
export async function weightVisible(env, user) {
  if (!(await can(env, user, 'weight_goals'))) return false;
  const p = await first(env, `select care, adult_confirmed_at, hide_weight from coach_profiles where user_id = ?`, user.id).catch(() => null);
  if (!p || p.hide_weight) return false;
  const { eligibility } = await import('./capabilities.js'); const { consents } = await import('./profile.js');
  return (await eligibility(env, user, 'weight_trend', { profile: p, consents: await consents(env, user.id) })).allowed;
}

/* רישום מהיר: { items } מהקשה / מטופס, או { text } לחילוץ. preview:true מחזיר רק "מה הבנתי", בלי לרשום */
export async function lifeLog(env, user, b) {
  await needLife(env, user);
  const source = L.SOURCES.has(b.source) ? b.source : (b.text ? 'text' : 'one_tap');
  let items = Array.isArray(b.items) ? b.items : [];
  if (b.text) items = L.extract(String(b.text).slice(0, 600), { hour: hourOf(user) });
  const valid = items.map(L.validateItem).filter(Boolean);
  if (!(await can(env, user, 'nutrition_log'))) for (let i = valid.length - 1; i >= 0; i--) if (valid[i].kind === 'meal') valid.splice(i, 1);
  if (b.preview === true) {
    const v = b.text ? L.detectVictory(String(b.text)) : null;
    return { ok: true, items: valid.map(i => ({ ...i, label: L.itemLabel(i) })), victory: v ? { ...v, label: L.itemLabel({ kind: 'victory', ...v }) } : null, understood: valid.length > 0 || !!v };
  }
  if (!valid.length) return { ok: false, hint: 'לא הבנתי מה לרשום. אפשר לבחור למטה, או לכתוב למשל "ישנתי 7 שעות".' };
  return L.record(env, user, valid, { source, rid: b.rid ? String(b.rid) : null, confidence: b.text ? 'extracted' : 'stated' });
}
export async function lifeEdit(env, user, b) {
  await needLife(env, user);
  if (b.ref === 'weight') return weightEntry(env, user, { action: b.delete === true ? 'delete' : 'edit', id: b.id, value: b.value, date: b.date });
  return L.edit(env, user, b);
}
export async function lifeTimeline(env, user, b) { await needLife(env, user); return L.timeline(env, user, { days: b.days, weightVisible: await weightVisible(env, user) }); }
export async function victoryList(env, user) { await needLife(env, user); return { ok: true, items: await L.victories(env, user), categories: L.VICTORY_CATS }; }
export async function victoryAdd(env, user, b) {
  await needLife(env, user);
  const id = await L.saveVictory(env, user, { text: b.text, category: b.category }, { source: 'manual' });
  return { ok: true, id };
}
export async function victoryShare(env, user, b) { await needLife(env, user); return L.shareVictory(env, user, b); }
export async function mealFeel(env, user, b) { await needLife(env, user); return L.mealFeel(env, user, b); }
export async function homePrefsSet(env, user, b) {
  await needLife(env, user);
  const p = L.homePrefs(JSON.stringify({ metrics: b.metrics, show: b.show }));
  await S(env, `update coach_profiles set home_prefs = ?, updated_at = ? where user_id = ?`, JSON.stringify(p), nowISO(), user.id).run();
  return { ok: true, prefs: p };
}

/* ---------- משקל: היסטוריה, תיקון, מחיקה, החלקה והסתרה ---------- */
export async function weightPrefs(env, user, b) {
  const p = await profileOf(env, user.id); if (!p) throw err('NOT_STARTED', 'צריך להתחיל קודם עם המאמנת', 400);
  // הסתרה אפשרית תמיד, גם בלי הדגל: זו הגנה עליה
  if (typeof b.hide === 'boolean') await S(env, `update coach_profiles set hide_weight = ?, updated_at = ? where user_id = ?`, b.hide ? 1 : 0, nowISO(), user.id).run();
  if (b.smoothing != null) { if (!W.SMOOTHING.includes(Number(b.smoothing))) throw err('VALIDATION', 'אפשר 7, 14 או 28 יום'); await S(env, `update weight_goals set smoothing = ?, updated_at = ? where user_id = ?`, Number(b.smoothing), nowISO(), user.id).run(); }
  return { ok: true };
}
export async function weightEntry(env, user, b) {
  const id = String(b.id || ''); const today = localDate(user.timezone);
  if (b.action === 'delete') {   // מחיקה אפשרית תמיד
    await S(env, `delete from body_metrics where id = ? and user_id = ? and kind = 'weight'`, id, user.id).run(); return { ok: true, deleted: true };
  }
  if (!(await weightVisible(env, user))) throw err('NOT_AVAILABLE', 'היכולת הזו לא זמינה כרגע', 403);
  const g = await first(env, `select status from weight_goals where user_id = ?`, user.id); if (!g || g.status === 'draft') throw err('VALIDATION', 'אין יעד');
  const value = W.parseWeight(String(b.value ?? '')); if (!value) throw err('VALIDATION', 'משקל לא תקין');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || '')) ? String(b.date) : null;
  if (date && (date > today || date < addDays(today, -365))) throw err('VALIDATION', 'תאריך לא תקין');
  // קצב השקילה נשמר גם בהיסטוריה: לא שתי מדידות בתוך 6 ימים
  const near = async (d, except) => first(env, `select id from body_metrics where user_id = ? and kind = 'weight' and id <> ? and local_date between ? and ?`, user.id, except || '', addDays(d, -6), addDays(d, 6));
  if (b.action === 'add') {
    if (!date || date === today) throw err('VALIDATION', 'את השקילה של היום רושמים בשקילה השבועית');
    if (await near(date)) throw err('VALIDATION', 'כבר יש מדידה בשבוע הזה. פעם בשבוע מספיק.');
    const nid = uid(); await S(env, `insert into body_metrics(id, user_id, local_date, kind, value) values (?,?,?,?,?)`, nid, user.id, date, 'weight', value).run(); return { ok: true, id: nid };
  }
  const row = await first(env, `select local_date from body_metrics where id = ? and user_id = ? and kind = 'weight'`, id, user.id); if (!row) throw err('NOT_FOUND', 'המדידה לא נמצאה', 404);
  const d = date || row.local_date; if (date && await near(date, id)) throw err('VALIDATION', 'כבר יש מדידה בשבוע הזה.');
  await S(env, `update body_metrics set value = ?, local_date = ? where id = ?`, value, d, id).run();
  return { ok: true };
}
/* המגמה המלאה למסך המגמה: מדידות, מגמה, שבועי, חודשי והסבר */
export async function weightTrend(env, user) {
  if (!(await weightVisible(env, user))) { const p = await first(env, `select hide_weight from coach_profiles where user_id = ?`, user.id).catch(() => null); return { ok: true, visible: false, hidden: p && p.hide_weight ? 'user' : 'unavailable' }; }
  const g = await first(env, `select goal_weight, start_weight, smoothing, status from weight_goals where user_id = ?`, user.id);
  const pts = await all(env, `select id, local_date, value from body_metrics where user_id = ? and kind = 'weight' order by local_date`, user.id);
  const t = W.trend(pts, { tau: g && g.smoothing || 14, goal: g && g.goal_weight < g.start_weight ? g.goal_weight : null, today: localDate(user.timezone) });
  return { ok: true, visible: true, trend: t, text: W.trendText(t, { goal: g && g.goal_weight }), smoothing: t.tau, options: W.SMOOTHING, rules: { minPoints: W.MIN_POINTS, minSpanDays: W.MIN_SPAN_DAYS, projPoints: W.PROJ_POINTS, projSpanDays: W.PROJ_SPAN_DAYS } };
}

/* ---------- תובנות וסיכום חודשי ---------- */
export async function insightsView(env, user) {
  await needLife(env, user);
  const I = await insights(env, user);
  return { ok: true, items: I.items.map(i => ({ key: i.key, kind: i.kind, kindLabel: KIND_HE[i.kind], text: i.text, uncertainty: i.uncertainty, evidence: i.evidence, confidence: i.confidence, action: i.action ? ACTION_HE[i.action] || null : null, ask: !!i.ask, fresh: i.fresh })), kinds: KIND_HE,
    note: I.items.length ? null : 'עוד אין מספיק נתונים כדי לראות קשרים. זה בסדר: אני לא אמציא קשר שאין לו ראיות.' };
}
export async function monthly(env, user) {
  await needLife(env, user);
  const today = localDate(user.timezone); const from = addDays(today, -30);
  const [wins, I, ev, meals, checks, habits] = await Promise.all([
    L.victories(env, user, { days: 30 }), insights(env, user, { days: 30 }),
    all(env, `select kind, local_date, value_num from life_events where user_id = ? and local_date >= ? and kind in ('sleep','water','movement')`, user.id, from),
    all(env, `select hunger, fullness from meal_logs where user_id = ? and local_date >= ?`, user.id, from).catch(() => []),
    all(env, `select energy from coach_checkins where user_id = ? and local_date >= ? and energy is not null`, user.id, from),
    all(env, `select outcome from daily_obligations where user_id = ? and local_date >= ? and (outcome = 'success' or (outcome = 'miss' and coalesce(resolve_reason,'') <> 'auto_unreported'))`, user.id, from),
  ]);
  const byCat = {}; for (const w of wins) byCat[w.category] = (byCat[w.category] || 0) + 1;
  const sleep = ev.filter(e => e.kind === 'sleep' && e.value_num != null).map(e => e.value_num);
  const kept = habits.filter(h => h.outcome === 'success').length;
  // רק מה שנרשם. בלי ציון משולב, בלי "מצוין/גרוע"
  const lines = [
    wins.length ? `רשמת ${wins.length} ניצחונות החודש.` : null,
    habits.length ? `דיווחת על ${habits.length} ימי הרגל, ועמדת ב-${kept}.` : null,
    sleep.length >= 3 ? `רשמת שינה ב-${sleep.length} לילות, בממוצע ${Math.round(sleep.reduce((a, b) => a + b, 0) / sleep.length * 10) / 10} שעות.` : null,
    checks.length >= 3 ? `רשמת אנרגיה ב-${checks.length} ימים.` : null,
    meals.filter(m => m.hunger).length ? `סימנת רעב ב-${meals.filter(m => m.hunger).length} ארוחות.` : null,
  ].filter(Boolean);
  const wt = await weightTrend(env, user).catch(() => null);
  return { ok: true, from, to: today, lines, note: 'אלה רק הדברים שרשמת. ימים בלי רישום הם לא ידועים, לא כישלון.', victories: wins.slice(0, 10), byCategory: byCat, categories: L.VICTORY_CATS,
    insights: I.items.filter(i => i.kind !== 'hypothesis').slice(0, 3).map(i => ({ text: i.text, kindLabel: KIND_HE[i.kind], uncertainty: i.uncertainty })),
    weight: wt && wt.visible && wt.trend.enough ? { months: wt.trend.monthly.slice(-3), text: wt.text } : null };
}

/* ---------- שיעור אחד לפי מצב (לא פיד) ---------- */
export async function lessonFor(env, user) {
  if (!(await can(env, user, 'lessons'))) return null;
  const today = localDate(user.timezone);
  const [seen, approvals, sleepRow, plans, wins, away, recentMiss, circles] = await Promise.all([
    all(env, `select key from insight_seen where user_id = ? and key like 'lesson:%' and shown_at > ?`, user.id, new Date(Date.now() - 21 * 86400000).toISOString()).catch(() => []),
    approvalsMap(env),
    first(env, `select value_num, data from life_events where user_id = ? and kind = 'sleep' and local_date = ?`, user.id, today).catch(() => null),
    all(env, `select kind from coach_plans where user_id = ? and local_date = ?`, user.id, today).catch(() => []),
    first(env, `select count(*) as n from life_events where user_id = ? and kind = 'victory' and local_date >= ?`, user.id, addDays(today, -14)).catch(() => ({ n: 0 })),
    null,
    first(env, `select count(*) as n from daily_obligations where user_id = ? and local_date = ? and outcome = 'miss' and coalesce(resolve_reason,'') <> 'auto_unreported'`, user.id, addDays(today, -1)).catch(() => ({ n: 0 })),
    first(env, `select count(*) as n from circle_memberships where user_id = ? and left_at is null`, user.id).catch(() => ({ n: 1 })),
  ]);
  const sit = [];
  if (recentMiss && recentMiss.n) sit.push('miss_after_streak');
  if (plans.some(p => ['hard_day', 'event', 'travel'].includes(p.kind))) sit.push('busy_today');
  if (sleepRow && ((sleepRow.value_num != null && sleepRow.value_num < 6) || JSON.parse(sleepRow.data || '{}').wakes === 2)) sit.push('short_sleep');
  if (wins && wins.n >= 2) sit.push('victories');
  if (circles && !circles.n) sit.push('no_circle');
  const l = selectLesson(sit, { approvals, seen: new Set(seen.map(s => s.key.slice(7))) });
  return l ? { id: l.id, title: l.title, body: l.body, sources: l.sources, version: l.version, review: l.review, why: l.why } : null;
}
export async function lessonSeen(env, user, b) {
  const l = LESSONS.find(x => x.id === String(b.id || '')); if (!l || !servable(l, await approvalsMap(env))) throw err('NOT_FOUND', 'לא נמצא', 404);
  await markShown(env, user.id, [{ key: `lesson:${l.id}`, strength: String(l.version) }]); return { ok: true };
}

/* ---------- מה הבית צריך ---------- */
export async function homeLife(env, user) {
  if (!(await can(env, user, 'life_log'))) return null;
  const p = await first(env, `select home_prefs from coach_profiles where user_id = ?`, user.id).catch(() => null);
  const prefs = L.homePrefs(p && p.home_prefs);
  const canMeal = await can(env, user, 'nutrition_log');
  prefs.metrics = prefs.metrics.filter(m => m !== 'meal' || canMeal);   // לא מציגות יכולת שלא פתוחה לה
  const [summary, winsWeek, lesson] = await Promise.all([
    L.todaySummary(env, user),
    first(env, `select count(*) as n from life_events where user_id = ? and kind = 'victory' and local_date >= ?`, user.id, addDays(localDate(user.timezone), -6)).then(r => r.n).catch(() => 0),
    prefs.show.lesson ? lessonFor(env, user).catch(() => null) : null,
  ]);
  const week = await import('./weekplan.js').then(m => m.view(env, user)).catch(() => null);
  return { week: week && week.available ? { tonight: week.tonight, prepTomorrow: week.prepTomorrow, has: !!week.plan } : null, prefs, summary, winsWeek, lesson, canMeal, hunger: await can(env, user, 'hunger_fullness'), labels: { energy: L.ENERGY_LABELS, mood: L.MOOD_LABELS, moves: L.MOVES, hunger: L.HUNGER_LABELS, fullness: L.FULLNESS_LABELS, why: L.MEAL_WHY, satisfied: L.SATISFIED, victory: L.VICTORY_CATS, metrics: L.KINDS } };
}
