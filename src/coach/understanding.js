/* שכבת ההבנה האישית לאורך זמן.
   המאמנת מפרידה בין:
     told       — מה היא אמרה במפורש (או אישרה / ערכה)
     committed  — מה היא התחייבה (הרגלים, חוזה)
     reported   — מה היא דיווחה שעשתה בפועל
     worked     — מה עבד (לפי הנתונים)
     didnt      — מה לא עבד (לפי הנתונים או לפי מה שאמרה)
     suspected  — מה המאמנת חושדת (השערה; תמיד נשאלת, אף פעם לא מוצגת כעובדה)
     unknown    — מה עוד לא ידוע (תחומים שלא נשאלו)
   אין כאן הסברים פסיכולוגיים. השערה הופכת לעובדה רק אחרי שהמשתמשת אישרה אותה.
   נושאים פתוחים (open_threads) ו"סדר יום" (agenda): מה המאמנת צריכה להעלות עכשיו, ולמה. */
import { uid, nowISO, localDate, addDays } from '../util.js';
import { DOMAINS, DOMAIN_ORDER, domainOf, LIB_META } from './content.js';
import { facts } from './strategy.js';
import { CATEGORY } from './proactive.js';

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];
const safe = (s, d = {}) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
export const STATUS = { told: 'אמרת לי', committed: 'התחייבת', reported: 'דיווחת', worked: 'עבד לך', didnt: 'לא עבד', suspected: 'אני חושדת (לא בטוח)', unknown: 'עוד לא ידוע לי' };
const MODEL_AREAS = { routine: ['routine', 'work', 'sleep'], preferences: ['food', 'cooking'], obstacles: ['challenge'], motivations: ['why'], communication: ['communication'], resources: ['cooking', 'activity', 'support'], history: ['history'], social: ['support', 'family'] };

export async function personalModel(env, user) {
  const today = localDate(user.timezone);
  const [mem, contract, active, ended, F, proactive, props, reviews, decisions, social] = await Promise.all([
    all(env, `select id, category, content, source, certainty, status, created_at, updated_at from coach_memory where user_id = ? and status = 'active' order by updated_at desc limit 200`, user.id),
    first(env, `select why, matters, promise, hard_day, signed_at from personal_contracts where user_id = ?`, user.id),
    all(env, `select k.id, d.title, d.library_id, k.start_date, k.end_date from word_commitments k join word_definitions d on d.id = k.definition_id where k.user_id = ? and k.status = 'active'`, user.id),
    all(env, `select d.title, d.library_id, k.status, (select count(*) from daily_obligations o where o.commitment_id = k.id and o.outcome = 'success') as kept, (select count(*) from daily_obligations o where o.commitment_id = k.id and (o.outcome = 'success' or (o.outcome = 'miss' and coalesce(o.resolve_reason,'') <> 'auto_unreported'))) as n from word_commitments k join word_definitions d on d.id = k.definition_id where k.user_id = ? and k.status in ('completed','ended_early') order by k.end_date desc limit 8`, user.id),
    facts(env, user, { days: 14 }),
    all(env, `select category as kind, count(*) as n, sum(case when outcome = 'replied' then 1 else 0 end) as r from proactive_decisions where user_id = ? and decision = 'send' group by category`, user.id).catch(() => []),
    all(env, `select tool, status, count(*) as n from coach_actions where user_id = ? and status in ('executed','rejected') group by tool, status`, user.id),
    all(env, `select r.reason, r.decision, d.title from commitment_reviews r join word_commitments k on k.id = r.commitment_id join word_definitions d on d.id = k.definition_id where r.user_id = ? order by r.created_at desc limit 6`, user.id),
    all(env, `select kind, what, outcome from strategy_decisions where user_id = ? order by created_at desc limit 8`, user.id).catch(() => []),
    first(env, `select (select count(*) from circle_memberships where user_id = ? and left_at is null) as circles, (select count(*) from buddies where (a_id = ? or b_id = ?) and status = 'active') as buddies, (select count(*) from circle_posts where author_id = ? and kind = 'support' and deleted_at is null) as asked, (select count(*) from circle_replies where author_id = ?) as gave`, user.id, user.id, user.id, user.id, user.id).catch(() => null),
  ]);
  const items = [];
  const seen = new Set(); const add = (area, status, text, extra = {}) => { const k = String(text).trim(); if (seen.has(k)) return; seen.add(k); items.push({ area, status, text, ...extra }); };
  for (const m of mem) {
    if (m.category === 'health_note') continue;   // לא חלק מהמודל שנשלח הלאה; נשאר רק במסך שלה
    const d = domainOf(m.category);
    const area = Object.entries(MODEL_AREAS).find(([, ds]) => ds.includes(d)); const a = area ? area[0] : 'routine';
    add(a, m.source === 'coach_inferred' && m.certainty !== 'confirmed' ? 'suspected' : 'told', m.content, { id: m.id, domain: d, certainty: m.certainty, source: m.source });
  }
  if (contract) { if (contract.why) add('motivations', 'told', contract.why, { contract: true }); if (contract.promise) add('motivations', 'committed', contract.promise, { contract: true }); }
  for (const k of active) add('commitments', 'committed', `${k.title} (עד ${k.end_date})`, { kid: k.id });
  for (const f of F.facts.filter(x => x.kind === 'commitment')) add('commitments', 'reported', f.text, { kid: f.kid });
  for (const f of F.facts.filter(x => x.kind === 'commitment' && x.n >= 4)) add('history', f.rate >= 0.7 ? 'worked' : f.rate < 0.4 ? 'didnt' : 'reported', `"${f.title}": ${f.kept} מתוך ${f.n} בשבועיים`, { kid: f.kid });
  for (const e of ended.filter(x => x.n >= 4)) add('history', e.kept / e.n >= 0.7 ? 'worked' : e.kept / e.n < 0.4 ? 'didnt' : 'reported', `"${e.title}": ${e.kept} מתוך ${e.n}${e.status === 'ended_early' ? ' (הופסק)' : ''}`);
  for (const r of reviews) if (r.reason) add('obstacles', 'told', `על "${r.title}": ${r.reason}`);
  for (const d of decisions) if (d.outcome === 'helped' || d.outcome === 'not_helped') add('history', d.outcome === 'helped' ? 'worked' : 'didnt', `שינוי: ${d.what}`);
  for (const f of F.facts.filter(x => ['dow', 'mood_link', 'meals_late', 'meals_breakfast', 'contradiction'].includes(x.kind))) add('obstacles', 'suspected', f.text, { pattern: f.id });
  // תגובה לסוגי תמיכה
  for (const p of proactive) if (p.n >= 3) add('support_response', p.r / p.n >= 0.5 ? 'worked' : 'didnt', `פניות של "${(CATEGORY[p.kind] || {}).label || p.kind}": היית פעילה אחרי ${p.r || 0} מתוך ${p.n}`);
  for (const t of ['create_challenge', 'log_meal', 'add_plan']) { const ex = (props.find(p => p.tool === t && p.status === 'executed') || {}).n || 0; const rj = (props.find(p => p.tool === t && p.status === 'rejected') || {}).n || 0; if (ex + rj >= 3) add('support_response', 'reported', `${{ create_challenge: 'הצעות להרגלים', log_meal: 'הצעות לרשום ארוחה', add_plan: 'הצעות להתכונן לאירוע' }[t]}: קיבלת ${ex}, דחית ${rj}`); }
  if (social) add('social', 'reported', `${social.circles === 1 ? 'קבוצה אחת' : social.circles + ' קבוצות'}${social.buddies ? ', שותפת מחויבות' : ''}${social.asked ? `, ביקשת חיזוק ${social.asked} פעמים` : ''}${social.gave ? `, ענית לחברות ${social.gave} פעמים` : ''}`);
  const known = new Set(mem.map(m => domainOf(m.category)));
  const unknown = DOMAIN_ORDER.filter(d => !known.has(d)).map(d => ({ domain: d, label: DOMAINS[d].label }));
  for (const u of unknown) add('unknown', 'unknown', u.label, { domain: u.domain });
  return { items, unknown, enough: F.enough, today };
}

/* ---------- השערות: המאמנת שואלת אם זה נכון. אישור → עובדה. דחייה → נמחקת. ---------- */
export async function nextHypothesis(env, user) {
  const since = new Date(Date.now() - 3 * 86400000).toISOString();
  // השערה טרייה לא נשאלת מיד: קודם שתצטבר, ואז שואלות (אחרי 12 שעות לפחות)
  return first(env, `select id, content from coach_memory where user_id = ? and status = 'active' and source = 'coach_inferred' and certainty <> 'confirmed' and (asked_at is null or asked_at < ?) and created_at < ? order by created_at limit 1`, user.id, since, new Date(Date.now() - 12 * 3600000).toISOString());
}
export async function markAsked(env, memId) { await S(env, `update coach_memory set asked_at = ? where id = ?`, nowISO(), memId).run(); }
export async function resolveHypothesis(env, user, memId, yes) {
  if (yes) await S(env, `update coach_memory set certainty = 'confirmed', source = 'user_said', updated_at = ? where id = ? and user_id = ?`, nowISO(), memId, user.id).run();
  else await S(env, `update coach_memory set status = 'archived', updated_at = ? where id = ? and user_id = ?`, nowISO(), memId, user.id).run();
  await S(env, `update open_threads set resolved_at = ?, resolution = ? where user_id = ? and kind = 'hypothesis' and ref = ? and resolved_at is null`, nowISO(), yes ? 'confirmed' : 'rejected', user.id, memId).run();
}

/* ---------- נושאים פתוחים ---------- */
export async function openThread(env, userId, kind, ref, text) {
  const dup = await first(env, `select id from open_threads where user_id = ? and kind = ? and coalesce(ref,'') = coalesce(?, '') and resolved_at is null`, userId, kind, ref); if (dup) return dup.id;
  const id = uid(); await S(env, `insert into open_threads(id, user_id, kind, ref, text) values (?,?,?,?,?)`, id, userId, kind, ref, String(text).slice(0, 300)).run(); return id;
}
/* נושא שהועלה (בשיחה או בפנייה יזומה): אותו מונה לשניהם, כדי לא לשאול פעמיים על אותו דבר */
export async function raiseBlocked(env, userId, ref) {
  const t = await first(env, `select raised_count, last_raised_at from open_threads where user_id = ? and ref = ? and resolved_at is null`, userId, ref);
  return !!(t && ((t.raised_count || 0) >= 2 || (t.last_raised_at && Date.now() - Date.parse(t.last_raised_at) < 2 * 86400000)));
}
export async function markRaised(env, userId, kind, ref, text) {
  const id = await openThread(env, userId, kind, ref, text);
  await S(env, `update open_threads set raised_count = raised_count + 1, last_raised_at = ? where id = ?`, nowISO(), id).run(); return id;
}
export async function resolveThread(env, userId, id, resolution) { await S(env, `update open_threads set resolved_at = ?, resolution = ? where id = ? and user_id = ? and resolved_at is null`, nowISO(), String(resolution || 'resolved').slice(0, 100), id, userId).run(); }
export async function threads(env, userId) { return all(env, `select id, kind, ref, text, created_at, raised_count, last_raised_at from open_threads where user_id = ? and resolved_at is null order by created_at limit 20`, userId); }
/* שאלה של המאמנת שלא נענתה: אם ההודעה האחרונה שלה הסתיימה בשאלה ולא הגיעה תשובה תוך יום — נושא פתוח */
export async function trackUnansweredQuestion(env, user) {
  const last = await all(env, `select role, content, created_at, id from coach_messages where user_id = ? order by created_at desc limit 2`, user.id);
  const c = last[0];
  if (c && c.role === 'coach' && /\?\s*$/.test(c.content.trim()) && Date.now() - Date.parse(c.created_at) > 20 * 3600000) {
    const q = c.content.trim().split('\n').filter(l => /\?\s*$/.test(l)).pop();
    if (q && q.length <= 200) await openThread(env, user.id, 'question', c.id, q);
  }
}

/* ---------- סדר היום: מה להעלות עכשיו (לכל היותר נושא אחד בכל תשובה) ---------- */
export async function agenda(env, user) {
  const today = localDate(user.timezone); const out = [];
  const F = await facts(env, user);
  // 1. החלטה שהגיע הזמן לבדוק אם עזרה
  const due = await all(env, `select id, what, measure, review_on from strategy_decisions where user_id = ? and outcome = 'pending' and review_on is not null and review_on <= ? order by review_on limit 2`, user.id, today).catch(() => []);
  for (const d of due) out.push({ kind: 'decision_review', ref: d.id, priority: 1, text: `לבדוק אם השינוי "${d.what}" עוזר`, why: `הסכמנו לבדוק את זה ב-${d.review_on}. המדד: ${d.measure}` });
  // 1ב. הצעת אוכל שהיא מנסה והגיע הזמן לשאול אם עזרה (המלווה לומדת מהתשובה)
  const fs = await all(env, `select id, text from food_suggestions where user_id = ? and status = 'trying' and check_on <= ? limit 1`, user.id, today).catch(() => []);
  for (const f of fs) out.push({ kind: 'food_check', ref: f.id, priority: 1, text: `לשאול אם ההצעה לאוכל "${f.text}" עזרה`, why: 'היא אמרה שתנסה. ככה לומדות מה מתאים לה. את התשובה היא מסמנת במסך "המלווה לאוכל"' });
  // 2. סתירה בין מה שאמרה לבין התוכנית
  for (const f of F.facts.filter(x => x.kind === 'contradiction').slice(0, 1)) out.push({ kind: 'contradiction', ref: f.id, priority: 2, text: f.text, why: 'התוכנית לא מתאימה למה שהיא סיפרה על הימים שלה' });
  // 3. התחייבות שלא מחזיקה — האם היא עדיין חשובה?
  for (const f of F.facts.filter(x => x.kind === 'commitment' && x.n >= 4 && x.rate < 0.35).slice(0, 1)) out.push({ kind: 'commitment_check', ref: f.kid, title: f.title, kept: f.kept, n: f.n, priority: 3, text: `"${f.title}" לא מחזיק (${f.kept} מתוך ${f.n}). האם זה עדיין חשוב לה, או שצריך לשנות?`, why: f.text });
  // 4. שאלה שלא נענתה / נושא פתוח
  for (const t of (await threads(env, user.id)).filter(t => t.kind === 'question' && t.raised_count < 2).slice(0, 1)) out.push({ kind: 'question', ref: t.id, priority: 4, text: `שאלת אותה: "${t.text}" ולא קיבלת תשובה`, why: 'שאלה פתוחה' });
  // 5. השערה לאמת
  const h = await nextHypothesis(env, user); if (h) out.push({ kind: 'hypothesis', ref: h.id, priority: 5, text: `השערה שלא אומתה: "${h.content}"`, why: 'לא לנהוג בזה כעובדה עד שהיא מאשרת' });
  // 6. קשר חוצה-תחומים חדש (שינה↔אנרגיה, ימים עמוסים↔התמדה...) — כקשר אפשרי או כשאלה, אף פעם לא כסיבה
  try { const { insights } = await import('./insights.js'); const I = await insights(env, user); const c = I.items.find(i => i.fresh && ['association', 'hypothesis'].includes(i.kind));
    if (c) out.push({ kind: 'connection', ref: `ins:${c.key}`, priority: 6, text: c.text, why: `${c.kind === 'hypothesis' ? 'השערה, לשאול אותה' : 'קשר אפשרי, לא סיבה'} (${c.evidence.n} ימים/רשומות). ${c.uncertainty}` }); } catch { /* לפני המיגרציה */ }
  return out.sort((a, b) => a.priority - b.priority);
}

/* האם תוכנית חוזרת על אותה טעות: תכננו שוב לשעה שאמרה שקשה לה */
export function timeConflict(libraryId, hardText) {
  const t = (LIB_META[libraryId] || {}).time;
  if (t === 'evening' && /(ערב|אחרי העבודה|בלילה|עייפה)/.test(hardText)) return 'evening';
  if (t === 'morning' && /(בוקר|קמה מאוחר|ממהרת בבוקר)/.test(hardText)) return 'morning';
  return null;
}
export { safe as safeJson, addDays };
