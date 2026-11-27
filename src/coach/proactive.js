/* מנוע הליווי היוזם + מסך "היום" החכם.
   סוגי פניות: פתיחת יום, בדיקת אמצע יום, הכנה לאירוע (בתוך פתיחת היום / סיכום הערב), בירור אחרי פספוס (בפתיחת היום),
   סיכום ערב, שיחה שבועית, חזרה אחרי הפסקה. בקשת תמיכה מיידית = SOS (מצד המשתמשת, תמיד זמין).
   שומרות על: שעות שקטות, תקרה יומית, השהיה, כיבוי לכל סוג, והאטה כשהיא לא עונה (3 פניות בלי תשובה → רק שבועי וחזרה).
   אין בפניות מספרים של אוכל או משקל, אין "נכשלת", ואין יותר מבירור אחד על פספוס ביום.
   כל פנייה מבוססת על המצב האמיתי שלה: האתגרים של היום, מה קרה אתמול, האירועים שרשמה, המיקוד באסטרטגיה וההעדפות. */
import { localDate, addDays, zonedToUtc } from '../util.js';
import { can } from '../flags.js';
import { PERSONALITIES } from './content.js';
import { contractOf, contractLine, nextQuestion } from './profile.js';
import { recommend } from './strategy.js';
import { sendOne, flush } from '../push.js';
import { uid } from '../util.js';

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];
const safe = (s, d = {}) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
export const KINDS = { morning: 'פתיחת יום', midday: 'בדיקת אמצע יום', evening: 'סיכום ערב', weekly: 'שיחה שבועית', return: 'חזרה אחרי הפסקה', event: 'הכנה לאירועים' };
export const DEFAULT_PREFS = { morning: true, midday: false, evening: true, weekly: true, return: true, event: true };
const PLAN_LABEL = { family_meal: 'ארוחה משפחתית', restaurant: 'מסעדה', event: 'אירוע', travel: 'נסיעה', hard_day: 'יום עמוס', other: '' };
const minutesOf = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
export function inQuiet(nowMin, qs, qe) { const s = minutesOf(qs), e = minutesOf(qe); return s <= e ? nowMin >= s && nowMin < e : nowMin >= s || nowMin < e; }
const hmNow = (tz, at) => { const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(at).split(':').map(Number); return h * 60 + m; };
const PREP = { family_meal: 'מה יעזור לך להגיע רגועה? למשל לאכול משהו קטן לפני, ולבחור מראש במה את מתחילה.', restaurant: 'אפשר להציץ בתפריט מראש ולבחור בנחת, לפני שמגיעים רעבות.', event: 'מה התוכנית שלך שם? משפט אחד מראש עושה הרבה.', travel: 'בנסיעה השגרה זזה. איזה אתגר הכי קל לשמור גם בדרך?', hard_day: 'ביום עמוס מספיק לעמוד בדבר אחד. איזה?', other: 'מה יעזור לך להגיע לזה מוכנה?' };

/* ההקשר של היום: אתגרים, אתמול, אירועים, בדיקה יומית, פעילות אחרונה */
export async function dayContext(env, user, now = new Date()) {
  const tz = user.timezone || 'Asia/Jerusalem'; const today = localDate(tz, now); const yest = addDays(today, -1); const tom = addDays(today, 1);
  const [obs, plans, checkin, lastUser, profile, unread, pending] = await Promise.all([
    all(env, `select o.local_date, o.outcome, d.title from daily_obligations o join word_commitments k on k.id = o.commitment_id join word_definitions d on d.id = k.definition_id where o.user_id = ? and o.local_date in (?, ?) and o.status <> 'cancelled' and k.status in ('active','completed')`, user.id, yest, today),
    all(env, `select local_date, time, kind, title from coach_plans where user_id = ? and local_date in (?, ?) order by local_date, time`, user.id, today, tom),
    first(env, `select mood from coach_checkins where user_id = ? and local_date = ?`, user.id, today),
    first(env, `select max(created_at) as at from coach_messages where user_id = ? and role = 'user'`, user.id),
    first(env, `select * from coach_profiles where user_id = ?`, user.id),
    first(env, `select count(*) as n from coach_messages where user_id = ? and role = 'coach' and source = 'proactive' and created_at > coalesce((select max(created_at) from coach_messages where user_id = ? and role = 'user'), '')`, user.id, user.id),
    first(env, `select count(*) as n from coach_actions where user_id = ? and status = 'proposed'`, user.id),
  ]);
  const todayW = obs.filter(o => o.local_date === today), yW = obs.filter(o => o.local_date === yest);
  return { tz, today, profile, checkin, lastUserAt: lastUser && lastUser.at, unread: unread.n, pending: pending.n,
    open: todayW.filter(o => !o.outcome).map(o => o.title), done: todayW.filter(o => o.outcome === 'success').length, total: todayW.length,
    missedYesterday: yW.filter(o => o.outcome === 'miss').map(o => o.title), openYesterday: yW.filter(o => !o.outcome).map(o => o.title),
    plansToday: plans.filter(p => p.local_date === today), plansTomorrow: plans.filter(p => p.local_date === tom),
    away: profile && profile.last_active_date ? Math.round((Date.parse(today) - Date.parse(profile.last_active_date)) / 86400000) : 0 };
}

/* ---------- ניסוח (כללים, לפי האישיות וההקשר) ---------- */
function compose(kind, ctx, pers, extra = {}) {
  const P = PERSONALITIES[pers] || PERSONALITIES.adaptive; const L = [];
  const list = (arr) => arr.length === 1 ? `"${arr[0]}"` : arr.slice(0, -1).map(x => `"${x}"`).join(', ') + ` ו"${arr[arr.length - 1]}"`;
  if (kind === 'return') {
    L.push('טוב שחזרת. לא צריך להסביר כלום.');
    if (extra.line) L.push(extra.line);
    L.push(ctx.open.length ? `היום על הפרק: ${list(ctx.open)}. בואי נבחר אחד ונתחיל ממנו.` : 'בואי נבחר צעד אחד קטן להיום.');
    return { title: 'טוב שחזרת', text: L.join('\n'), push: 'טוב שחזרת. בואי נבחר צעד אחד להיום.' };
  }
  if (kind === 'morning') {
    L.push(pers === 'boss' ? 'בוקר. מתחילות.' : 'בוקר טוב.');
    if (ctx.missedYesterday.length) L.push(`אתמול ${list(ctx.missedYesterday.slice(0, 2))} לא ${ctx.missedYesterday.length === 1 ? 'הסתדר' : 'הסתדרו'}. מה קרה? לא כדי לשפוט — כדי שנבין מה צריך לשנות.`);
    if (ctx.open.length) L.push(`היום על הפרק: ${list(ctx.open)}.`);
    for (const p of ctx.plansToday.slice(0, 1)) L.push(`והיום יש לך ${PLAN_LABEL[p.kind] ? PLAN_LABEL[p.kind] + ': ' : ''}${p.title}. ${PREP[p.kind]}`);
    if (extra.focus) L.push(extra.focus);
    L.push(P.hi);
    return { title: 'פתיחת יום', text: L.join('\n'), push: ctx.missedYesterday.length ? 'בוקר טוב. בואי נבין מה קרה אתמול, ונתחיל את היום.' : ctx.open.length ? `היום על הפרק: ${ctx.open.slice(0, 2).join(', ')}` : P.hi, quickCheckin: !ctx.checkin };
  }
  if (kind === 'midday') return { title: 'אמצע היום', text: `איך הולך עד עכשיו? ${ctx.open.length === 1 ? `"${ctx.open[0]}" עוד מחכה.` : `נשארו ${ctx.open.length} אתגרים להיום.`} אם משהו נתקע, זה הזמן לשנות תוכנית — לא לוותר.`, push: 'איך הולך עד עכשיו?' };
  if (kind === 'evening') {
    if (ctx.open.length) L.push(`לפני שהיום נגמר: ${ctx.open.length === 1 ? `נשאר לדווח על "${ctx.open[0]}"` : `נשארו ${ctx.open.length} אתגרים לדווח`}.`);
    else if (ctx.total) L.push(`${ctx.done === ctx.total ? 'עמדת בכל מה שאמרת היום.' : 'דיווחת על הכול.'} משפט אחד לסיום: מה עבד לך היום?`);
    for (const p of ctx.plansTomorrow.slice(0, 1)) L.push(`מחר: ${p.title}. ${PREP[p.kind]}`);
    if (!L.length) return null;
    return { title: 'סיכום הערב', text: L.join('\n'), push: ctx.open.length ? 'לפני שהיום נגמר — נשאר לדווח' : 'יום שלם מאחורייך. משפט אחד לסיום?' };
  }
  if (kind === 'weekly') return { title: 'השיחה השבועית', text: 'הסיכום השבועי שלך מוכן: מה למדתי עלייך, מה עזר, מה לא, ובמה נתמקד בשבוע הבא. מוצאים אותו ב"המסע". רוצה לעבור עליו יחד?', push: 'הסיכום השבועי שלך מוכן' };
  return null;
}

/* ---------- מסך "היום": הפעולה הכי רלוונטית עכשיו ---------- */
export async function todayCard(env, user, now = new Date()) {
  const ctx = await dayContext(env, user, now); const p = ctx.profile;
  if (!p || p.status === 'onboarding') return { phase: 'onboarding', title: 'בואי נכיר', text: 'כמה שאלות קצרות, ואני אוכל לבנות איתך תוכנית שמתאימה לחיים שלך.', actions: [{ kind: 'open_coach', label: p ? 'להמשיך' : 'להתחיל' }] };
  const h = Math.floor(hmNow(ctx.tz, now) / 60); const pers = p.personality;
  const last = await first(env, `select id, content, source, created_at from coach_messages where user_id = ? and role = 'coach' order by created_at desc limit 1`, user.id);
  const base = { unread: ctx.unread, pending: ctx.pending, coachLine: last ? String(last.content).split('\n')[0].slice(0, 120) : null };
  if (ctx.away >= 3) { const c = await contractOf(env, user.id); const m = compose('return', ctx, pers, { line: contractLine(c, 'hard') }); return { ...base, phase: 'return', title: m.title, text: m.text, actions: [{ kind: 'open_coach', label: 'לדבר עם המאמנת' }] }; }
  if (h >= 5 && h < 11) {
    if (!ctx.checkin) return { ...base, phase: 'morning', title: 'בוקר טוב. איך את מגיעה להיום?', text: [ctx.missedYesterday.length ? `אתמול "${ctx.missedYesterday[0]}" לא הסתדר. נדבר על זה?` : null, ctx.plansToday[0] ? `היום: ${ctx.plansToday[0].title}` : null].filter(Boolean).join(' · '), actions: [{ kind: 'checkin' }] };
    const rec = ctx.open.length ? null : await recommend(env, user, { limit: 1 });
    return { ...base, phase: 'morning', title: 'התוכנית להיום', text: ctx.open.length ? `על הפרק: ${ctx.open.join(' · ')}` : rec && rec.items[0] ? `אין לך אתגר להיום. הצעה: "${rec.items[0].title}" — ${rec.items[0].reason}.` : 'אין לך אתגר להיום.', actions: [{ kind: 'open_coach', label: 'לתכנן עם המאמנת' }, ...(ctx.plansToday[0] ? [{ kind: 'prep', label: `להתכונן ל${ctx.plansToday[0].title}` }] : [])] };
  }
  if (h >= 11 && h < 17) return { ...base, phase: 'midday', title: ctx.open.length ? 'איך הולך?' : 'הכול מדווח להיום', text: ctx.open.length ? `${ctx.open.length === 1 ? `"${ctx.open[0]}" עוד מחכה` : `${ctx.open.length} אתגרים עוד מחכים`}. אם משהו נתקע — אפשר לשנות תוכנית יחד.` : 'יפה. אפשר לנוח עם זה.', actions: [{ kind: 'sos', label: 'אני צריכה אותך עכשיו' }, { kind: 'open_coach', label: 'לדבר' }] };
  return { ...base, phase: 'evening', title: 'סיכום היום', text: [ctx.open.length ? `נשאר לדווח: ${ctx.open.join(' · ')}` : ctx.total ? (ctx.done === ctx.total ? 'עמדת בכל מה שאמרת היום.' : 'דיווחת על הכול.') : null, ctx.plansTomorrow[0] ? `מחר: ${ctx.plansTomorrow[0].title}` : null].filter(Boolean).join('\n') || 'יום שלם מאחורייך.', actions: [{ kind: 'open_coach', label: ctx.open.length ? 'לסכם עם המאמנת' : 'משפט אחד על היום' }] };
}

/* ---------- Cron: מי צריכה פנייה עכשיו ---------- */
const sentKinds = async (env, userId, today) => new Set((await all(env, `select kind from coach_proactive_log where user_id = ? and local_date = ?`, userId, today)).map(r => r.kind));
async function ignoredStreak(env, userId) { const r = await all(env, `select responded from coach_proactive_log where user_id = ? and kind <> 'review' order by created_at desc limit 3`, userId); return r.length === 3 && r.every(x => !x.responded); }
export async function runProactive(env, now = new Date(), { onlyUser = null } = {}) {
  const rows = await all(env, `select p.*, u.timezone, u.display_name, u.is_admin, u.adult_from from coach_profiles p join users u on u.id = p.user_id
    where p.status = 'active' and p.max_per_day > 0 and u.status = 'active' ${onlyUser ? 'and p.user_id = ?' : ''} limit 300`, ...(onlyUser ? [onlyUser] : []));
  const out = { checked: rows.length, sent: 0, kinds: {} }; const stmts = [];
  for (const r of rows) {
    try {
      const user = { id: r.user_id, timezone: r.timezone, is_admin: r.is_admin, display_name: r.display_name, adult_from: r.adult_from };
      if (!(await can(env, user, 'proactive'))) continue;
      const tz = r.timezone; const today = localDate(tz, now);
      if (r.paused_until && r.paused_until > today) continue;
      const nowMin = hmNow(tz, now); if (inQuiet(nowMin, r.quiet_start, r.quiet_end)) continue;
      const prefs = { ...DEFAULT_PREFS, ...safe(r.proactive) };
      const sent = await sentKinds(env, r.user_id, today); if ([...sent].filter(k => k !== 'review').length >= r.max_per_day) continue;
      const due = (slotHM, window = 15) => { const t = zonedToUtc(today, ...slotHM.split(':').map(Number), tz).getTime(); return now.getTime() >= t && now.getTime() - t <= window * 60000; };
      const dow = new Date(today + 'T12:00:00Z').getUTCDay();
      const quietMode = await ignoredStreak(env, r.user_id);   // לא עונה: רק שבועי וחזרה
      let kind = null;
      const ctx = await dayContext(env, user, now);
      if (prefs.return && ctx.away >= 3 && due(r.checkin_time) && !sent.has('return')) kind = 'return';
      else if (prefs.weekly && dow === r.weekly_day && due('10:00') && !sent.has('weekly')) kind = 'weekly';
      else if (quietMode) kind = null;
      else if (prefs.morning && due(r.checkin_time) && !sent.has('morning') && !ctx.checkin) kind = 'morning';
      else if (prefs.midday && due('13:00') && !sent.has('midday') && ctx.open.length && !ctx.checkin) kind = 'midday';
      else if (prefs.evening && due(r.evening_time) && !sent.has('evening') && (ctx.open.length || ctx.total || ctx.plansTomorrow.length)) kind = 'evening';
      if (!kind) continue;
      let extra = {};
      if (kind === 'return') extra.line = contractLine(await contractOf(env, r.user_id), 'hard');
      if (kind === 'morning') { const s = await first(env, `select data from coach_strategy where user_id = ?`, r.user_id); const d = safe(s && s.data); if (d.week && d.week.focus) extra.focus = `המיקוד השבוע: ${d.week.focus}`; }
      if (kind === 'weekly') { const { weeklyIntelligence } = await import('./weekly.js'); await weeklyIntelligence(env, user, { force: true }); }
      const m = compose(kind, ctx, r.personality, extra); if (!m) continue;
      const ins = await S(env, `insert or ignore into coach_proactive_log(user_id, local_date, kind) values (?,?,?)`, r.user_id, today, kind).run();
      if (!ins.meta || !ins.meta.changes) continue;   // ריצה מקבילה כבר שלחה
      let meta = { proactive: kind, quickCheckin: !!m.quickCheckin };
      // בבוקר שקט: שאלה אחת להכרות (אם אין משהו דחוף יותר)
      if (kind === 'morning' && !ctx.missedYesterday.length) { const q = await nextQuestion(env, user); if (q) { m.text += `\n\nושאלה אחת, כדי להכיר אותך: ${q.q}`; meta = { ...meta, ask: q.key, quick: q.quick.length ? q.quick : undefined }; } }
      await S(env, `insert into coach_messages(id, user_id, role, content, source, meta) values (?,?, 'coach', ?, 'proactive', ?)`, uid(), r.user_id, m.text, JSON.stringify(meta)).run();
      const subs = await all(env, `select * from push_subscriptions where user_id = ?`, r.user_id);
      for (const s of subs) { const res = await sendOne(env, s, { title: 'המאמנת שלך', body: m.push, url: '/?go=coach', tag: 'coach-' + kind }, { ttl: 3 * 3600 }); stmts.push(...res.stmts); }
      out.sent++; out.kinds[kind] = (out.kinds[kind] || 0) + 1;
    } catch (e) { console.warn('proactive', String(e && e.message || e)); }
  }
  await flush(env, stmts);
  return out;
}
/* היא ענתה: הפניות של היום נחשבות כ"נענו", והפעילות מתעדכנת */
export async function markActive(env, user) {
  const today = localDate(user.timezone);
  await env.DB.batch([S(env, `update coach_proactive_log set responded = 1 where user_id = ? and local_date >= ?`, user.id, addDays(today, -1)), S(env, `update coach_profiles set last_active_date = ? where user_id = ? and (last_active_date is null or last_active_date < ?)`, today, user.id, today)]);
}
