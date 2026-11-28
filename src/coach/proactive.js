/* מנוע הליווי היוזם + מסך "היום" החכם.
   סוגי פניות: פתיחת יום, בדיקת אמצע יום, הכנה לאירוע (בתוך פתיחת היום / סיכום הערב), בירור אחרי פספוס (בפתיחת היום),
   סיכום ערב, שיחה שבועית, חזרה אחרי הפסקה. בקשת תמיכה מיידית = SOS (מצד המשתמשת, תמיד זמין).
   שומרות על: שעות שקטות, תקרה יומית, השהיה, כיבוי לכל סוג, והאטה כשהיא לא עונה (3 פניות בלי תשובה → רק שבועי וחזרה).
   אין בפניות מספרים של אוכל או משקל, אין "נכשלת", ואין יותר מבירור אחד על פספוס ביום.
   כל פנייה מבוססת על המצב האמיתי שלה: ההרגלים של היום, מה קרה אתמול, האירועים שרשמה, המיקוד באסטרטגיה וההעדפות. */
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
export const KINDS = { morning: 'פתיחת יום', midday: 'בדיקת אמצע יום', evening: 'סיכום ערב', weekly: 'שיחה שבועית', return: 'חזרה אחרי הפסקה', event: 'הכנה לאירועים', weigh: 'תזכורת לשקילה השבועית', workout: 'תזכורת לאימון בשעה שקבעתי' };
export const DEFAULT_PREFS = { morning: true, midday: false, evening: true, weekly: true, return: true, event: true, weigh: true, workout: true };
const PLAN_LABEL = { family_meal: 'ארוחה משפחתית', restaurant: 'מסעדה', event: 'אירוע', travel: 'נסיעה', hard_day: 'יום עמוס', other: '' };
const minutesOf = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
export function inQuiet(nowMin, qs, qe) { const s = minutesOf(qs), e = minutesOf(qe); return s <= e ? nowMin >= s && nowMin < e : nowMin >= s || nowMin < e; }
const hmNow = (tz, at) => { const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(at).split(':').map(Number); return h * 60 + m; };
const PREP = { family_meal: 'מה יעזור לך להגיע רגועה? למשל לאכול משהו קטן לפני, ולבחור מראש במה את מתחילה.', restaurant: 'אפשר להציץ בתפריט מראש ולבחור בנחת, לפני שמגיעים רעבות.', event: 'מה התוכנית שלך שם? משפט אחד מראש עושה הרבה.', travel: 'בנסיעה השגרה זזה. איזה הרגל הכי קל לשמור גם בדרך?', hard_day: 'ביום עמוס מספיק לעמוד בדבר אחד. איזה?', other: 'מה יעזור לך להגיע לזה מוכנה?' };

/* ההקשר של היום: הרגלים, אתמול, אירועים, בדיקה יומית, פעילות אחרונה */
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
  if (kind === 'midday') return { title: 'אמצע היום', text: `איך הולך עד עכשיו? ${ctx.open.length === 1 ? `"${ctx.open[0]}" עוד מחכה.` : `נשארו ${ctx.open.length} הרגלים להיום.`} אם משהו נתקע, זה הזמן לשנות תוכנית — לא לוותר.`, push: 'איך הולך עד עכשיו?' };
  if (kind === 'evening') {
    if (ctx.open.length) L.push(`לפני שהיום נגמר: ${ctx.open.length === 1 ? `נשאר לדווח על "${ctx.open[0]}"` : `נשארו ${ctx.open.length} הרגלים לדווח`}.`);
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
    return { ...base, phase: 'morning', title: 'התוכנית להיום', text: ctx.open.length ? `על הפרק: ${ctx.open.join(' · ')}` : rec && rec.items[0] ? `אין לך הרגל להיום. הצעה: "${rec.items[0].title}" — ${rec.items[0].reason}.` : 'אין לך הרגל להיום.', actions: [{ kind: 'open_coach', label: 'לתכנן עם המאמנת' }, ...(ctx.plansToday[0] ? [{ kind: 'prep', label: `להתכונן ל${ctx.plansToday[0].title}` }] : [])] };
  }
  if (h >= 11 && h < 17) return { ...base, phase: 'midday', title: ctx.open.length ? 'איך הולך?' : 'הכול מדווח להיום', text: ctx.open.length ? `${ctx.open.length === 1 ? `"${ctx.open[0]}" עוד מחכה` : `${ctx.open.length} הרגלים עוד מחכים`}. אם משהו נתקע — אפשר לשנות תוכנית יחד.` : 'יפה. אפשר לנוח עם זה.', actions: [{ kind: 'sos', label: 'אני צריכה אותך עכשיו' }, { kind: 'open_coach', label: 'לדבר' }] };
  return { ...base, phase: 'evening', title: 'סיכום היום', text: [ctx.open.length ? `נשאר לדווח: ${ctx.open.join(' · ')}` : ctx.total ? (ctx.done === ctx.total ? 'עמדת בכל מה שאמרת היום.' : 'דיווחת על הכול.') : null, ctx.plansTomorrow[0] ? `מחר: ${ctx.plansTomorrow[0].title}` : null].filter(Boolean).join('\n') || 'יום שלם מאחורייך.', actions: [{ kind: 'open_coach', label: ctx.open.length ? 'לסכם עם המאמנת' : 'משפט אחד על היום' }] };
}

/* ---------- מנוע החלטות יזום (V2) ----------
   בכל משבצת זמן (שעה שבחרה), לכל משתמשת: בונות מועמדות לפנייה, כל אחת עם קטגוריה, מטרה מדידה וראיות,
   ומחליטות לשלוח או לשתוק — עם סיבה. כל החלטה נרשמת (proactive_decisions), כדי שאפשר יהיה להסביר "למה קיבלתי את זה".
   קטגוריות: plan (תכנון היום) · prepare (הכנה לאירוע) · remind (תזכורת ניטרלית) · follow_up (בירור על אתמול) · review (סיכום שבועי)
   · encourage (פרגון על רצף אמיתי) · support (אחרי בדיקה יומית קשה) · adjust (בדיקה אם שינוי עוזר) · reconnect (חזרה אחרי הפסקה).
   כל קטגוריה שייכת להעדפה שהמשתמשת יכולה לכבות. שתיקה היא החלטה לגיטימית. */
export const CATEGORY = {
  plan: { pref: 'morning', label: 'תכנון היום', purpose: 'שתדווח על הרגלי היום עד מחר ב-10:00' },
  prepare: { pref: 'event', label: 'הכנה לאירוע', purpose: 'שתגיע לאירוע עם תוכנית (תשובה או תוכנית)' },
  remind: { pref: 'evening', label: 'תזכורת', purpose: 'שתדווח לפני שהחלון נסגר' },
  follow_up: { pref: 'morning', label: 'בירור', purpose: 'להבין מה קרה (תשובה שלה)' },
  review: { pref: 'weekly', label: 'סיכום שבועי', purpose: 'שתעבור על הסיכום ותבחר מיקוד' },
  encourage: { pref: 'evening', label: 'פרגון', purpose: 'לחזק רצף אמיתי (בלי לבקש כלום)' },
  support: { pref: 'midday', label: 'תמיכה', purpose: 'להציע עזרה אחרי בוקר קשה (תשובה או SOS)' },
  adjust: { pref: 'morning', label: 'בדיקת שינוי', purpose: 'להחליט אם השינוי האחרון עוזר' },
  reconnect: { pref: 'return', label: 'חזרה', purpose: 'שתחזור לשיחה בתוך יום' },
  weigh_in: { pref: 'weigh', label: 'שקילה שבועית', purpose: 'שתרשום את השקילה ביום ובשעה שבחרה' },
  workout: { pref: 'workout', label: 'אימון', purpose: 'שתגיע לאימון שקבעה, ושתסמן אחרי' },
};
const sentKinds = async (env, userId, today) => new Set((await all(env, `select kind from coach_proactive_log where user_id = ? and local_date = ?`, userId, today)).map(r => r.kind));
async function ignoredStreak(env, userId) { const r = await all(env, `select responded from coach_proactive_log where user_id = ? and kind not in ('review_check','raise','review') and kind not like 'slot:%' order by created_at desc limit 3`, userId); return r.length === 3 && r.every(x => !x.responded); }
async function logDecision(env, userId, today, c, decision, reason, messageId = null, pushed = 0) {
  try { await S(env, `insert into proactive_decisions(id, user_id, local_date, category, decision, reason, purpose, evidence, message_id, pushed) values (?,?,?,?,?,?,?,?,?,?)`, uid(), userId, today, c.category, decision, reason, CATEGORY[c.category] ? CATEGORY[c.category].purpose : null, JSON.stringify((c.evidence || []).slice(0, 4)), messageId, pushed).run(); } catch (e) { /* לפני מיגרציה 0012 */ }
}
/* המועמדות למשבצת: מה יכול להועיל עכשיו, ולמה */
async function candidates(env, user, r, ctx, slot) {
  const out = []; const P = (category, priority, text, push, evidence, extra = {}) => out.push({ category, priority, text, push, evidence, ...extra });
  if (slot === 'morning') {
    if (ctx.away >= 3) { const line = contractLine(await contractOf(env, r.user_id), 'hard'); P('reconnect', 1, ['טוב שחזרת. לא צריך להסביר כלום.', line, ctx.open.length ? `היום על הפרק: ${ctx.open.map(x => `"${x}"`).join(', ')}. בואי נבחר אחד ונתחיל ממנו.` : 'בואי נבחר צעד אחד קטן להיום.'].filter(Boolean).join('\n'), 'טוב שחזרת. בואי נבחר צעד אחד להיום.', [`לא נכנסה ${ctx.away} ימים`]); }
    const { agenda, raiseBlocked } = await import('./understanding.js');
    const adj = (await agenda(env, user)).find(a => a.kind === 'decision_review');
    if (adj && !(await raiseBlocked(env, r.user_id, adj.ref))) P('adjust', 2, `בוקר טוב. משהו שחשוב לי לבדוק איתך: ${adj.text.replace('לבדוק אם', 'האם')}? ${adj.why}. תכתבי לי מה קרה בפועל.`, 'לבדוק איתך אם השינוי האחרון עוזר', [adj.why], { ask: true, raise: { kind: 'decision_review', ref: adj.ref, text: adj.text }, quick: [{ label: 'עוזר', value: `dec:${adj.ref}:helped` }, { label: 'לא עוזר', value: `dec:${adj.ref}:not_helped` }, { label: 'עוד מוקדם לדעת', value: `dec:${adj.ref}:unclear` }] });
    if (ctx.missedYesterday.length) P('follow_up', 3, `בוקר טוב. אתמול ${ctx.missedYesterday.slice(0, 2).map(x => `"${x}"`).join(' ו')} לא ${ctx.missedYesterday.length === 1 ? 'הסתדר' : 'הסתדרו'}. מה קרה? לא כדי לשפוט — כדי שנבין מה צריך לשנות.`, 'בואי נבין מה קרה אתמול', [`דיווחה פספוס אתמול: ${ctx.missedYesterday.join(', ')}`]);
    for (const p of ctx.plansToday.slice(0, 1)) P('prepare', 4, `היום יש לך ${PLAN_LABEL[p.kind] ? PLAN_LABEL[p.kind] + ': ' : ''}${p.title}. ${PREP[p.kind]}`, `היום: ${p.title}. רוצה להתכונן?`, [`אירוע שרשמה להיום: ${p.title}`]);
    if (ctx.open.length) { const s = await first(env, `select data from coach_strategy where user_id = ?`, r.user_id); const d = safe(s && s.data); P('plan', 5, [`בוקר טוב. היום על הפרק: ${ctx.open.map(x => `"${x}"`).join(', ')}.`, d.week && d.week.focus ? `המיקוד השבוע: ${d.week.focus}` : null, 'מה התוכנית שלך להיום? משפט אחד.'].filter(Boolean).join('\n'), `היום על הפרק: ${ctx.open.slice(0, 2).join(', ')}`, [`${ctx.open.length} הרגלים פתוחים היום`], { quickCheckin: !ctx.checkin }); }
  }
  if (slot === 'midday') {
    if (ctx.checkin && ctx.checkin.mood <= 2) P('support', 1, 'ראיתי שהבוקר היה קשה. איך עכשיו? אם צריך — "אני צריכה אותך עכשיו" כאן, ואפשר להקטין את היום לדבר אחד.', 'איך את עכשיו?', ['בדיקה יומית: מצב רוח נמוך']);
    for (const p of ctx.plansToday.filter(p => p.time && p.time >= '15:00').slice(0, 1)) P('prepare', 2, `בערב: ${p.title}. ${PREP[p.kind]}`, `בערב: ${p.title}`, [`אירוע שרשמה להיום ב-${p.time}`]);
  }
  if (slot === 'evening') {
    if (ctx.open.length) P('remind', 1, `${ctx.open.length === 1 ? `נשאר לסמן את "${ctx.open[0]}"` : `נשארו לסמן ${ctx.open.length} הרגלים`}. אם כבר עשית — סימון אחד. ואם לא — גם זה בסדר לסמן.`, 'נשאר לסמן את היום', [`${ctx.open.length} הרגלים בלי דיווח היום`]);
    for (const p of ctx.plansTomorrow.slice(0, 1)) P('prepare', 2, `מחר: ${p.title}. ${PREP[p.kind]}`, `מחר: ${p.title}`, [`אירוע שרשמה למחר: ${p.title}`]);
    if (!ctx.open.length && ctx.total && ctx.done === ctx.total) { const streak = await first(env, `select count(*) as n from (select local_date from daily_obligations where user_id = ? and local_date >= ? group by local_date having sum(case when outcome = 'success' then 1 else 0 end) = count(*) and count(*) > 0)`, r.user_id, addDays(ctx.today, -6)); if (streak.n >= 3) P('encourage', 3, `${streak.n} ימים השבוע שבהם עמדת בכל מה שאמרת. זה לא מזל — זה את.`, `${streak.n} ימים מלאים השבוע`, [`${streak.n} ימים מלאים ב-7 הימים האחרונים`]); }
  }
  if (slot === 'weekly') P('review', 1, 'הסיכום השבועי שלך מוכן: מה למדתי עלייך, מה עזר, מה לא, ובמה נתמקד בשבוע הבא. מוצאים אותו ב"המסע". רוצה לעבור עליו יחד?', 'הסיכום השבועי שלך מוכן', ['שבוע עבר']);
  return out.sort((a, b) => a.priority - b.priority);
}
/* תזכורת לשקילה השבועית: ביום ובשעה שבחרה. משבצת נפרדת, כדי לא לדחוק את הפנייה הרגילה של אותה שעה.
   לא נשלחת: אם כבר נשקלה השבוע, אם היכולת לא זמינה לה (כולל אמצעי זהירות), אם כיבתה, בהפסקה או בשעות שקטות. */
async function weighReminder(env, user, r, today, now, stmts, out) {
  const sent = await sentKinds(env, r.user_id, today); if (sent.has('slot:weigh')) return;
  await S(env, `insert or ignore into coach_proactive_log(user_id, local_date, kind, responded) values (?,?,?,1)`, r.user_id, today, 'slot:weigh').run();
  const c = { category: 'weigh_in', evidence: [`יום ושעת השקילה שבחרה: ${r.w_time || '07:30'}`] };
  const { activePrecautions } = await import('./safety.js'); const { CAPABILITIES } = await import('./capabilities.js');
  const pre = activePrecautions(r.care); const prefs = { ...DEFAULT_PREFS, ...safe(r.proactive) };
  const recent = await first(env, `select count(*) as n from body_metrics where user_id = ? and kind = 'weight' and local_date > ?`, r.user_id, addDays(today, -6));
  const reason = r.hide_weight ? 'בחרה להסתיר מידע על משקל' : !(await can(env, user, 'weight_goals')) ? 'היכולת לא זמינה'
    : [...pre].some(k => CAPABILITIES.weight_numeric_goals.contraindications.includes(k)) ? 'אמצעי זהירות פעיל'
    : prefs.weigh === false ? 'הסוג הזה כבוי אצלה'
    : r.max_per_day <= 0 ? 'ביקשה בלי פניות'
    : r.paused_until && r.paused_until > today ? 'בהפסקה'
    : inQuiet(hmNow(r.timezone, now), r.quiet_start, r.quiet_end) ? 'שעות שקטות'
    : recent.n > 0 ? 'כבר נשקלה השבוע' : null;
  if (reason) { await logDecision(env, r.user_id, today, c, 'skip', reason); out.skipped++; return; }
  const mid = uid();
  await S(env, `insert into coach_messages(id, user_id, role, content, source, meta) values (?,?, 'coach', ?, 'proactive', ?)`, mid, r.user_id, 'היום יום השקילה השבועית. פעם אחת, באותם תנאים כמו בשבוע שעבר, ולרשום ב"המסע". זה רק נתון למגמה, לא ציון.', JSON.stringify({ proactive: 'weigh_in', why: 'שקילה שבועית: היום והשעה שבחרה' })).run();
  await S(env, `insert or ignore into coach_proactive_log(user_id, local_date, kind) values (?,?,?)`, r.user_id, today, 'weigh_in').run();
  const lockPrivate = safe(r.settings).lockScreenPrivacy !== false; let pushed = 0;
  for (const sub of await all(env, `select * from push_subscriptions where user_id = ?`, r.user_id)) { const res = await sendOne(env, sub, { title: 'המאמנת שלך', body: lockPrivate ? 'יש לך הודעה חדשה' : 'היום יום השקילה השבועית', url: '/?go=journey', tag: 'coach-weigh' }, { ttl: 6 * 3600 }); stmts.push(...res.stmts); if (res.r === 'ok') pushed++; }
  await logDecision(env, r.user_id, today, c, 'send', 'היום והשעה שבחרה', mid, pushed);
  out.sent++; out.kinds.weigh_in = (out.kinds.weigh_in || 0) + 1;
}
/* תזכורת לאימון: בימים ובשעה שקבעה בשגרת האימונים, רק אם היום עוד לא סומן.
   משבצת נפרדת לכל שגרה, לא נספרת בתקרה היומית (היא בחרה את השעה). מכבדת שעות שקטות, הפסקה, "בלי פניות" והעדפה. */
async function workoutReminders(env, user, r, today, now, at, stmts, out) {
  const rows = await all(env, `select k.id, k.remind_time, d.title from word_commitments k join word_definitions d on d.id = k.definition_id join daily_obligations o on o.commitment_id = k.id and o.local_date = ?
    where k.user_id = ? and k.status = 'active' and k.remind_time is not null and o.outcome is null and o.status in ('scheduled','open')`, today, r.user_id);
  for (const k of rows) {
    if (!at(k.remind_time)) continue;
    const kind = 'workout:' + k.id;
    const ins = await S(env, `insert or ignore into coach_proactive_log(user_id, local_date, kind, responded) values (?,?,?,1)`, r.user_id, today, kind).run();
    if (!ins.meta || !ins.meta.changes) continue;
    const prefs = { ...DEFAULT_PREFS, ...safe(r.proactive) };
    const c = { category: 'workout', evidence: [`שגרה: ${k.title} ב-${k.remind_time}`] };
    const reason = prefs.workout === false ? 'הסוג הזה כבוי אצלה' : r.max_per_day <= 0 ? 'ביקשה בלי פניות' : r.paused_until && r.paused_until > today ? 'בהפסקה' : inQuiet(hmNow(r.timezone, now), r.quiet_start, r.quiet_end) ? 'שעות שקטות' : null;
    if (reason) { await logDecision(env, r.user_id, today, c, 'skip', reason); out.skipped++; continue; }
    const mid = uid();
    await S(env, `insert into coach_messages(id, user_id, role, content, source, meta) values (?,?, 'coach', ?, 'proactive', ?)`, mid, r.user_id, `היום ${k.title}, ב-${k.remind_time}. אחרי האימון מסמנים "עשיתי" במסך "היום". ואם היום לא מסתדר, גם זה בסדר לסמן.`, JSON.stringify({ proactive: 'workout', why: `שגרת אימונים: ${k.title} ב-${k.remind_time}` })).run();
    const lockPrivate = safe(r.settings).lockScreenPrivacy !== false; let pushed = 0;
    for (const sub of await all(env, `select * from push_subscriptions where user_id = ?`, r.user_id)) { const res = await sendOne(env, sub, { title: 'המאמנת שלך', body: lockPrivate ? 'יש לך הודעה חדשה' : `היום ${k.title} ב-${k.remind_time}`, url: '/', tag: 'workout-' + k.id }, { ttl: 3 * 3600 }); stmts.push(...res.stmts); if (res.r === 'ok') pushed++; }
    await logDecision(env, r.user_id, today, c, 'send', 'השעה שקבעה', mid, pushed);
    out.sent++; out.kinds.workout = (out.kinds.workout || 0) + 1;
  }
}
export async function runProactive(env, now = new Date(), { onlyUser = null } = {}) {
  const rows = await all(env, `select p.*, u.timezone, u.display_name, u.is_admin, u.adult_from, u.settings, w.status as w_status, w.weigh_day as w_day, w.weigh_time as w_time from coach_profiles p join users u on u.id = p.user_id left join weight_goals w on w.user_id = p.user_id
    where p.status = 'active' and u.status = 'active' and coalesce(u.email, '') not like 'lab-%@lab.local' ${onlyUser ? 'and p.user_id = ?' : ''} limit 300`, ...(onlyUser ? [onlyUser] : []));
  const out = { checked: rows.length, sent: 0, skipped: 0, kinds: {}, reasons: {} }; const stmts = [];
  for (const r of rows) {
    try {
      const user = { id: r.user_id, timezone: r.timezone, is_admin: r.is_admin, display_name: r.display_name, adult_from: r.adult_from };
      if (!(await can(env, user, 'proactive'))) continue;
      const tz = r.timezone; const today = localDate(tz, now);
      const at = (hm, window = 15) => { const t = zonedToUtc(today, ...hm.split(':').map(Number), tz).getTime(); return now.getTime() >= t && now.getTime() - t <= window * 60000; };
      const dow = new Date(today + 'T12:00:00Z').getUTCDay();
      if (r.w_status === 'active' && dow === r.w_day && at(r.w_time || '07:30')) await weighReminder(env, user, r, today, now, stmts, out);
      await workoutReminders(env, user, r, today, now, at, stmts, out);
      const slot = dow === r.weekly_day && at('10:00') ? 'weekly' : at(r.checkin_time) ? 'morning' : at('13:00') ? 'midday' : at(r.evening_time) ? 'evening' : null;
      if (!slot) continue;   // לא משבצת — לא מחליטות ולא רושמות
      const sent = await sentKinds(env, r.user_id, today);
      if (sent.has('slot:' + slot)) continue;   // המשבצת כבר נבדקה היום
      await S(env, `insert or ignore into coach_proactive_log(user_id, local_date, kind, responded) values (?,?,?,1)`, r.user_id, today, 'slot:' + slot).run();
      const ctx = await dayContext(env, user, now);
      const cands = await candidates(env, user, r, ctx, slot);
      const prefs = { ...DEFAULT_PREFS, ...safe(r.proactive) };
      const skip = async (c, reason) => { await logDecision(env, r.user_id, today, c, 'skip', reason); out.skipped++; out.reasons[reason] = (out.reasons[reason] || 0) + 1; };
      if (!cands.length) { await skip({ category: 'none', evidence: [] }, 'אין משהו שיועיל עכשיו — שתיקה'); continue; }
      const c = cands[0]; for (const x of cands.slice(1)) await skip(x, 'נבחרה פנייה חשובה יותר באותה משבצת');
      const nowMin = hmNow(tz, now);
      const sentToday = [...sent].filter(k => !k.startsWith('slot:') && !k.startsWith('workout:') && !['review', 'raise', 'review_check', 'weigh_in'].includes(k)).length;   // תזכורת השקילה שבחרה לא תופסת את המקום של פנייה אחרת
      const lastUser = ctx.lastUserAt ? now.getTime() - Date.parse(ctx.lastUserAt) : Infinity;
      const reason = !prefs[CATEGORY[c.category].pref] ? 'הסוג הזה כבוי אצלה'
        : r.paused_until && r.paused_until > today ? 'בהפסקה'
        : r.max_per_day <= 0 ? 'ביקשה בלי פניות'
        : inQuiet(nowMin, r.quiet_start, r.quiet_end) ? 'שעות שקטות'
        : sentToday >= r.max_per_day ? 'הגיעה לתקרה היומית'
        : lastUser < 2 * 3600000 ? 'היא כבר בשיחה — לא מפריעות'
        : (await ignoredStreak(env, r.user_id)) && !['reconnect', 'review'].includes(c.category) ? '3 פניות אחרונות לא נענו — מאטות'
        : null;
      if (reason) { await skip(c, reason); continue; }
      if (c.category === 'review') { const { weeklyIntelligence } = await import('./weekly.js'); await weeklyIntelligence(env, user, { force: true }); }
      const ins = await S(env, `insert or ignore into coach_proactive_log(user_id, local_date, kind) values (?,?,?)`, r.user_id, today, c.category).run();
      if (!ins.meta || !ins.meta.changes) continue;
      let text = c.text; let meta = { proactive: c.category, why: `${CATEGORY[c.category].label}: ${(c.evidence || []).join('; ')}`, quickCheckin: !!c.quickCheckin, ...(c.quick ? { quick: c.quick } : {}) };
      if (c.raise) { const { markRaised } = await import('./understanding.js'); await markRaised(env, r.user_id, c.raise.kind, c.raise.ref, c.raise.text); }
      if (c.category === 'plan' && !ctx.missedYesterday.length) { const q = await nextQuestion(env, user); if (q) { text += `\n\nושאלה אחת, כדי להכיר אותך: ${q.q}`; meta = { ...meta, ask: q.key, quick: q.quick.length ? q.quick : undefined }; } }
      const mid = uid();
      await S(env, `insert into coach_messages(id, user_id, role, content, source, meta) values (?,?, 'coach', ?, 'proactive', ?)`, mid, r.user_id, text, JSON.stringify(meta)).run();
      // פרטיות במסך נעול: בברירת מחדל ההתראה לא מראה את התוכן
      const lockPrivate = safe(r.settings).lockScreenPrivacy !== false;
      const subs = await all(env, `select * from push_subscriptions where user_id = ?`, r.user_id); let pushed = 0;
      for (const sub of subs) { const res = await sendOne(env, sub, { title: 'המאמנת שלך', body: lockPrivate ? 'יש לך הודעה חדשה' : c.push, url: '/?go=coach', tag: 'coach-' + c.category }, { ttl: 3 * 3600 }); stmts.push(...res.stmts); if (res.r === 'ok') pushed++; }
      await logDecision(env, r.user_id, today, c, 'send', 'מועילה עכשיו', mid, pushed);
      out.sent++; out.kinds[c.category] = (out.kinds[c.category] || 0) + 1;
    } catch (e) { console.warn('proactive', String(e && e.message || e)); }
  }
  await flush(env, stmts);
  return out;
}
/* היא ענתה: הפניות של היום נחשבות כ"נענו", והפעילות מתעדכנת */
export async function markActive(env, user) {
  const today = localDate(user.timezone);
  await env.DB.batch([S(env, `update coach_proactive_log set responded = 1 where user_id = ? and local_date >= ?`, user.id, addDays(today, -1)), S(env, `update coach_profiles set last_active_date = ? where user_id = ? and (last_active_date is null or last_active_date < ?)`, today, user.id, today)]);
  try { await S(env, `update proactive_decisions set outcome = 'replied' where user_id = ? and decision = 'send' and outcome is null and local_date >= ?`, user.id, addDays(today, -1)).run(); } catch (e) { /* לפני 0012 */ }
}
