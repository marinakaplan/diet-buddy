/* התוכנית של השבוע — חלק מהליווי, לא כלי נפרד.
   Claude בונה ארוחות ערב לשבוע מתוך מה שהמלווה כבר יודעת עליה: מה היא אוכלת בפועל, המשפחה, הזמן, אלרגיות,
   אירועים שרשמה, ומה אהבה או לא בתוכניות קודמות. ערב גמיש אחד לפחות.
   מחובר:
     • הבית — "הערב: …" בכרטיס "מה היה היום", ו"למחר: להוציא מהמקפיא" כשצריך להכין מראש.
     • השיחה — המאמנת יודעת מה מתוכנן הערב ומה היא אוהבת.
     • המלווה לאוכל — "אכלנו" נרשם ביומן, והמשוב (אהבנו / בסדר / לא) נכנס לבנייה הבאה ולהבנה שלה.
   נאכף בקוד: אלרגנים (מנה עם אלרגן הופכת לערב גמיש), מילים אסורות, תאריכים נכונים, אמצעי זהירות → לא בונות. */
import { err, uid, nowISO, localDate, addDays } from '../util.js';
import { can, planOf, AI_DAILY_PER_USER } from '../flags.js';
import { complete } from '../ai/gateway.js';
import { logSafety } from './safety.js';
import { assess } from './risk.js';
import { eligibility } from './capabilities.js';
import { profileView, consents, hasConsent } from './profile.js';
import { parseAllergies, allergenHits } from './allergens.js';
import { FORBIDDEN } from './companion.js';
import * as pantry from './pantry.js';

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];
const safeJson = (s, d = {}) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const DOW = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const dowOf = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
const FLEX = 'ערב גמיש';
export const weekSchema = { type: 'object', additionalProperties: false, required: ['days', 'batch', 'shopping'], properties: {
  days: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['date', 'title', 'note', 'prep', 'flex'], properties: {
    date: { type: 'string' }, title: { type: 'string' }, note: { anyOf: [{ type: 'string' }, { type: 'null' }] }, prep: { anyOf: [{ type: 'string' }, { type: 'null' }] }, flex: { type: 'boolean' } } } },
  batch: { type: 'array', items: { type: 'string' } },
  shopping: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'cat'], properties: { name: { type: 'string' }, cat: { type: 'string', enum: Object.keys(pantry.CATS) } } } } } };
export const swapSchema = { type: 'object', additionalProperties: false, required: ['title', 'note', 'prep'], properties: { title: { type: 'string' }, note: { anyOf: [{ type: 'string' }, { type: 'null' }] }, prep: { anyOf: [{ type: 'string' }, { type: 'null' }] } } };

async function eligible(env, user) {
  if (!(await can(env, user, 'nutrition_plan'))) return { ok: false, reason: 'flag' };
  const profile = await first(env, `select care, adult_confirmed_at from coach_profiles where user_id = ?`, user.id);
  if (!profile) return { ok: false, reason: 'not_started' };
  const e = await eligibility(env, user, 'personalized_nutrition', { profile, consents: await consents(env, user.id) });
  return e.allowed ? { ok: true } : { ok: false, reason: e.reasons.includes('precaution') ? 'precaution' : e.reasons[0] || 'locked' };
}
const clean = (t, max, keys) => { const s = String(t || '').trim().replace(/\s+/g, ' ').slice(0, max); if (!s || FORBIDDEN.test(s.replace(/במקום/g, '')) || assess(s).hits.length) return null; if (keys.length && allergenHits(s, keys).length) return null; return s; };

/* מה Claude יודע עליה כשהוא מתכנן */
async function context(env, user, start) {
  const end = addDays(start, 6);
  const [prof, food, meals, fb, events] = await Promise.all([
    profileView(env, user.id),
    first(env, `select data from food_profile where user_id = ?`, user.id).catch(() => null),
    all(env, `select meal, description from meal_logs where user_id = ? and local_date >= ? order by created_at desc limit 40`, user.id, addDays(start, -28)).catch(() => []),
    all(env, `select title, feedback, status from plan_meals where user_id = ? and feedback is not null order by updated_at desc limit 30`, user.id).catch(() => []),
    all(env, `select local_date, kind, title from coach_plans where user_id = ? and local_date between ? and ?`, user.id, start, end).catch(() => []),
  ]);
  const known = prof.domains.filter(d => ['food', 'allergies', 'cooking', 'family', 'routine', 'work'].includes(d.key)).flatMap(d => d.items.map(i => `${d.label}: ${i.text}`)).slice(0, 14);
  const al = parseAllergies(prof.domains.filter(d => d.key === 'allergies').flatMap(d => d.items.map(i => i.text)));
  const fp = safeJson(food && food.data);
  const swapped = (await all(env, `select data from week_plans where user_id = ? order by created_at desc limit 4`, user.id).catch(() => [])).flatMap(p => safeJson(p.data).swapped || []);
  const pan = await pantry.forPlan(env, user).catch(() => ({ have: [], regulars: [], staplesOut: [] }));
  return { known, al, fp, meals, fb: [...fb, ...swapped.map(t => ({ title: t, feedback: 'no' }))], events, pan };
}

export async function build(env, user, b = {}) {
  const el = await eligible(env, user); if (!el.ok) throw err('NOT_AVAILABLE', el.reason === 'precaution' ? 'לתכנון אוכל אצלך עדיף להיעזר בדיאטנית. אני כאן להרגלים ולתמיכה.' : 'היכולת הזו לא זמינה כרגע', 403);
  const note = String(b.note || '').trim().slice(0, 300);
  if (note && assess(note).hits.length) { for (const h of assess(note).hits) await logSafety(env, user.id, h.id, 'warn', 'input', 'week_blocked'); return { ok: false, hint: 'על זה עדיף לדבר איתי בשיחה, ואני כאן.' }; }
  const start = localDate(user.timezone); const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const c = await context(env, user, start);
  if (c.al.unknown.length) return { ok: false, hint: `כתבת על רגישות שאני לא מזהה בוודאות ("${c.al.unknown[0].slice(0, 40)}"). כדי לא לטעות, עדכני ב"מה המאמנת יודעת עליי", ואז נתכנן.` };
  const loved = [...new Set(c.fb.filter(x => x.feedback === 'loved').map(x => x.title))].slice(0, 8), disliked = [...new Set(c.fb.filter(x => x.feedback === 'no').map(x => x.title))].slice(0, 8);
  const system = [
    'את "מילה", מלווה תזונה אישית. בני לה ארוחות ערב לשבוע הקרוב: אוכל ביתי, פשוט, טעים וזמין בישראל, ברוח ים תיכונית (ירקות, קטניות, דגנים מלאים, ביצים, עוף ודגים, מוצרי חלב, שמן זית).',
    'התוכנית צריכה להרגיש שהיא מכירה אותה: להשתמש באוכל שהיא כבר אוהבת ומבשלת, להתאים לבית שלה ולזמן שיש לה. לא תפריט של מסעדה.',
    'כללים: ארוחה אחת לכל ערב, שם קצר (עד 6 מילים). note: משפט קצר למה זה מתאים לה או טיפ קטן, או null. prep: מה להכין יום קודם (למשל "להוציא עוף מהמקפיא", "להשרות עדשים"), או null.',
    'לפחות ערב אחד flex=true ("ערב גמיש": שאריות, בחוץ, מה שבא). ביום שיש בו אירוע או ארוחה בחוץ — flex=true.',
    `batch: עד 3 דברים לבשל פעם אחת לכמה ימים. shopping: רשימת קניות רק למה שבתוכנית וחסר בבית, כל פריט בשם כללי (בלי כמויות ובלי מותגים) עם cat: ${Object.entries(pantry.CATS).map(([k, v]) => `${k}=${v[0]}`).join(', ')}.`,
    'בלי קלוריות, בלי דיאטה ולייט, בלי "מותר/אסור", בלי צום או דילוג. עם ילדים: אותה ארוחה לכולם עם התאמה קטנה. כשרות: לא בשר עם חלב.',
    c.al.keys.length ? `אלרגיות (אסור לגמרי, כולל נגזרות): ${c.al.keys.join(', ')}.` : '',
    c.fp.summary ? `מה המלווה למדה על האוכל שלה: ${c.fp.summary}` : '',
    (c.fp.usual || []).length ? `מה היא אוכלת בדרך כלל: ${c.fp.usual.map(u => u.text).join(' | ')}` : '',
    c.known.length ? `מה היא סיפרה:\n${c.known.map(k => '- ' + k).join('\n')}` : '',
    c.meals.length ? `ארוחות שרשמה לאחרונה: ${c.meals.map(m => m.description).slice(0, 20).join(' · ')}` : '',
    loved.length ? `אהבו בתוכניות קודמות (אפשר לחזור על חלק): ${loved.join(' · ')}` : '',
    disliked.length ? `לא אהבו (לא להציע): ${disliked.join(' · ')}` : '',
    c.pan.have.length ? `מה יש לה בבית עכשיו (לפי הקבלות והרשימה שלה). לבנות סביב זה, קודם מה שמתקלקל מהר, ולא לכלול ברשימת הקניות: ${c.pan.have.filter(i => i.fresh).map(i => i.name).join(', ') || '—'}. בסיסיים שיש: ${c.pan.have.filter(i => !i.fresh).map(i => i.name).slice(0, 25).join(', ') || '—'}.` : '',
    c.events.length ? `אירועים השבוע: ${c.events.map(e => `${e.local_date} ${e.title}`).join(' · ')}` : '',
    `התאריכים (חובה, בסדר הזה): ${dates.map(d => `${d} (${DOW[dowOf(d)]})`).join(', ')}.`,
    'החזירי JSON בלבד.',
  ].filter(Boolean).join('\n');
  const plan = await planOf(env, user);
  const external = await can(env, user, 'ai_external') && await hasConsent(env, user.id, 'ai_external');
  const r = await complete(env, { task: 'week', external, system, messages: [{ role: 'user', content: note ? `משהו מיוחד השבוע: ${note}` : 'תכנני לי את ארוחות הערב לשבוע' }], userId: user.id, perUser: AI_DAILY_PER_USER[plan] || 0, maxTokens: 1800, schema: weekSchema });
  if (!r.ok || !r.json || !Array.isArray(r.json.days)) return { ok: false, hint: 'לא הצלחתי לבנות עכשיו. נסי שוב בעוד רגע.' };
  // אכיפה בקוד: כל תאריך פעם אחת; מנה עם אלרגן או מילה אסורה → ערב גמיש; לפחות ערב גמיש אחד
  const byDate = new Map(r.json.days.filter(d => d && dates.includes(d.date)).map(d => [d.date, d]));
  let dropped = 0;
  const days = dates.map(d => { const x = byDate.get(d) || {}; const title = x.flex ? FLEX : clean(x.title, 80, c.al.keys);
    if (!title) { dropped++; return { date: d, title: FLEX, note: null, prep: null, flex: true }; }
    return { date: d, title, note: x.note ? clean(x.note, 200, c.al.keys) : null, prep: x.prep ? clean(x.prep, 160, c.al.keys) : null, flex: !!x.flex || title === FLEX }; });
  if (!days.some(d => d.flex)) days[6] = { ...days[6], title: FLEX, note: 'שאריות, בחוץ, או מה שבא', prep: null, flex: true };
  for (const e of c.events.filter(e => ['restaurant', 'event', 'family_meal'].includes(e.kind))) { const i = dates.indexOf(e.local_date); if (i >= 0) days[i] = { date: e.local_date, title: FLEX, note: e.title, prep: null, flex: true }; }
  const batch = (Array.isArray(r.json.batch) ? r.json.batch : []).map(x => clean(x, 120, c.al.keys)).filter(Boolean).slice(0, 3);
  const seen = new Set();
  const shopping = (Array.isArray(r.json.shopping) ? r.json.shopping : []).map(x => ({ name: clean(pantry.cleanName(x && x.name), 40, c.al.keys), cat: Object.keys(pantry.CATS).includes(x && x.cat) ? x.cat : 'other' }))
    .filter(x => x.name && !seen.has(pantry.gkey(x.name)) && seen.add(pantry.gkey(x.name))).slice(0, 60);
  if (dropped) await logSafety(env, user.id, 'week_dish_dropped', 'info', 'output', 'flex');
  await S(env, `update week_plans set status = 'archived' where user_id = ? and status = 'active'`, user.id).run();
  await S(env, `delete from plan_meals where user_id = ? and status = 'planned' and local_date >= ?`, user.id, start).run();
  const pid = uid();
  await env.DB.batch([
    S(env, `insert into week_plans(id, user_id, start_date, data, model) values (?,?,?,?,?)`, pid, user.id, start, JSON.stringify({ batch, shopping, note: note || null, allergies: c.al.keys.length > 0 }), r.servedModel || r.model || null),
    ...days.map(d => S(env, `insert into plan_meals(id, plan_id, user_id, local_date, title, note, prep, flex) values (?,?,?,?,?,?,?,?)`, uid(), pid, user.id, d.date, d.title, d.note, d.prep, d.flex ? 1 : 0)),
  ]);
  return { ok: true, plan: await view(env, user), dropped };
}

/* התוכנית הפעילה: מה הערב, מה צריך להכין למחר */
export async function view(env, user) {
  const el = await eligible(env, user); if (!el.ok) return { ok: true, available: false, reason: el.reason };
  const today = localDate(user.timezone);
  const p = await first(env, `select * from week_plans where user_id = ? and status = 'active' order by created_at desc limit 1`, user.id);
  if (!p || addDays(p.start_date, 6) < today) return { ok: true, available: true, plan: null };
  const meals = await all(env, `select id, local_date, title, note, prep, flex, status, feedback from plan_meals where plan_id = ? order by local_date`, p.id);
  const d = safeJson(p.data);
  const tonight = meals.find(m => m.local_date === today) || null; const tomorrow = meals.find(m => m.local_date === addDays(today, 1)) || null;
  return { ok: true, available: true, plan: { id: p.id, start: p.start_date, end: addDays(p.start_date, 6), batch: d.batch || [], shopping: await shopList(env, user, d), allergies: !!d.allergies,
    days: meals.map(m => ({ ...m, flex: !!m.flex, dow: DOW[dowOf(m.local_date)], isToday: m.local_date === today, past: m.local_date < today })) },
    tonight: tonight && { ...tonight, flex: !!tonight.flex }, prepTomorrow: tomorrow && tomorrow.prep && tomorrow.status === 'planned' ? { title: tomorrow.title, prep: tomorrow.prep } : null };
}

/* רשימת הקניות: מה שבתוכנית, פחות מה שיש בבית, ועוד מה שהיא קונה בקביעות ונגמר.
   ירקות ופירות בקבוצה נפרדת כשהיא מזמינה אותם אונליין. */
const AISLE_CAT = [[/ירק|פיר/, 'produce'], [/חלב|גבינ|ביצ|מקרר/, 'dairy'], [/בשר|עוף|דג/, 'protein'], [/לחם|מאפ/, 'bread'], [/קפוא/, 'frozen'], [/שתי/, 'drinks'], [/חטיף|מתוק/, 'snacks'], [/מזוו|יבש|שימור|תבלי/, 'dry']];
function planItems(d) {
  const sh = Array.isArray(d.shopping) ? d.shopping : [];
  // תוכניות ישנות: מחלקות עם רשימות. חדשות: פריט עם קטגוריה
  return sh.flatMap(x => x && typeof x.name === 'string' ? [{ name: x.name, cat: x.cat || 'other' }] : (x && Array.isArray(x.items) ? x.items.map(n => ({ name: String(n), cat: (AISLE_CAT.find(([re]) => re.test(x.aisle || '')) || [0, 'other'])[1] })) : []));
}
async function shopList(env, user, d) {
  const [pan, prefs] = await Promise.all([pantry.forPlan(env, user).catch(() => ({ have: [], regulars: [], staplesOut: [] })), pantry.prefsOf(env, user).catch(() => ({ produce: 'store', store: null }))]);
  const marks = d.marks || {}; const haveKeys = new Set(pan.have.map(i => i.key));
  const need = [], home = [], seen = new Set();
  const add = (it, extra = {}) => { const key = pantry.gkey(it.name); if (!key || seen.has(key)) return; seen.add(key); if (marks[key] === 'hide') return;
    if (!marks[key] && haveKeys.has(key)) { home.push(it.name); return; }
    need.push({ name: it.name, cat: pantry.CATS[it.cat] ? it.cat : 'other', key, bought: marks[key] === 'bought', ...extra }); };
  planItems(d).forEach(it => add(it));
  pan.staplesOut.forEach(it => add(it, { why: 'נגמר' }));
  pan.regulars.forEach(it => add(it, { why: 'בדרך כלל קונה' }));
  const byCat = (list) => Object.keys(pantry.CATS).map(k => ({ cat: k, title: pantry.CATS[k][0], items: list.filter(i => i.cat === k) })).filter(g => g.items.length);
  const online = prefs.produce === 'online';
  const groups = online ? [{ title: 'להזמנה אונליין', items: need.filter(i => i.cat === 'produce') }, ...byCat(need.filter(i => i.cat !== 'produce')).map((g, i) => ({ ...g, head: i === 0 ? (prefs.store ? `ב${prefs.store}` : 'בסופר') : null }))].filter(g => g.items.length) : byCat(need);
  return { groups, home, prefs, left: need.filter(i => !i.bought).length, total: need.length };
}
export async function shopMark(env, user, b = {}) {
  const el = await eligible(env, user); if (!el.ok) throw err('NOT_AVAILABLE', 'היכולת הזו לא זמינה כרגע', 403);
  const p = await first(env, `select id, data from week_plans where user_id = ? and status = 'active' order by created_at desc limit 1`, user.id); if (!p) throw err('NOT_FOUND', 'אין תוכנית פעילה', 404);
  const name = pantry.cleanName(b.name); const key = name && pantry.gkey(name); if (!key) throw err('VALIDATION', 'פריט לא תקין');
  const state = ['bought', 'unbought', 'have', 'hide'].includes(b.state) ? b.state : null; if (!state) throw err('VALIDATION', 'סימון לא מוכר');
  const d = safeJson(p.data); const marks = { ...(d.marks || {}) };
  // "לא קניתי" אחרי סימון: חוזר לרשימה גם אם המזווה כבר חושב שיש
  if (state === 'have') delete marks[key]; else marks[key] = state === 'unbought' ? 'need' : state;
  if (Object.keys(marks).length > 120) throw err('VALIDATION', 'יותר מדי סימונים');
  await S(env, `update week_plans set data = json_set(data, '$.marks', json(?)) where id = ?`, JSON.stringify(marks), p.id).run();
  if (state === 'bought' || state === 'have') await pantry.markItem(env, user, { name, cat: pantry.CATS[b.cat] ? b.cat : 'other' }, state);
  return { ok: true, shopping: await shopList(env, user, { ...d, marks }) };
}

/* מה קרה בפועל — כך הליווי לומד */
export async function act(env, user, b) {
  const el = await eligible(env, user); if (!el.ok) throw err('NOT_AVAILABLE', 'היכולת הזו לא זמינה כרגע', 403);
  const m = await first(env, `select * from plan_meals where id = ? and user_id = ?`, String(b.id || ''), user.id); if (!m) throw err('NOT_FOUND', 'לא נמצא', 404);
  if (b.action === 'eaten') {
    if (m.status === 'eaten') return { ok: true, duplicate: true };
    // נרשם ביומן האוכל כמו כל ארוחה — המלווה רואה מה נאכל בפועל
    const mid = uid(); await S(env, `insert into meal_logs(id, user_id, local_date, meal, description, input, source) values (?,?,?,?,?, 'text', 'plan')`, mid, user.id, m.local_date, 'dinner', m.flex ? (b.text ? String(b.text).slice(0, 300) : FLEX) : m.title).run();
    await S(env, `update plan_meals set status = 'eaten', meal_log_id = ?, updated_at = ? where id = ?`, mid, nowISO(), m.id).run();
    return { ok: true, line: 'רשמתי ביומן. איך היה?' };
  }
  if (b.action === 'feedback') {
    const f = ['loved', 'ok', 'no'].includes(b.feedback) ? b.feedback : null; if (!f) throw err('VALIDATION', 'משוב לא מוכר');
    await S(env, `update plan_meals set feedback = ?, updated_at = ? where id = ?`, f, nowISO(), m.id).run();
    return { ok: true, line: f === 'loved' ? 'שמרתי שאהבתם. אחזור על זה בשבועות הבאים.' : f === 'no' ? 'הבנתי, לא אציע את זה שוב.' : 'תודה. זה עוזר לי לכוון.' };
  }
  if (b.action === 'skip') { await S(env, `update plan_meals set status = 'skipped', updated_at = ? where id = ?`, nowISO(), m.id).run(); return { ok: true, line: 'בסדר גמור. תוכנית היא כיוון, לא חובה.' }; }
  if (b.action === 'swap') {
    const c = await context(env, user, m.local_date);
    const week = await all(env, `select title from plan_meals where plan_id = ?`, m.plan_id);
    const why = String(b.why || '').trim().slice(0, 200);
    const plan = await planOf(env, user); const external = await can(env, user, 'ai_external') && await hasConsent(env, user.id, 'ai_external');
    const system = ['את "מילה", מלווה תזונה אישית. הציעי ארוחת ערב אחת אחרת לערב הזה: ביתית, פשוטה, זמינה בישראל. שם קצר, note קצר או null, prep (מה להכין יום קודם) או null.',
      'בלי קלוריות, דיאטה, "מותר/אסור". כשרות: לא בשר עם חלב.', c.al.keys.length ? `אלרגיות (אסור לגמרי): ${c.al.keys.join(', ')}.` : '',
      c.fp.summary ? `מה ידוע על האוכל שלה: ${c.fp.summary}` : '', `כבר בתוכנית השבוע (לא לחזור): ${week.map(w => w.title).join(' · ')}`, 'החזירי JSON בלבד.'].filter(Boolean).join('\n');
    const r = await complete(env, { task: 'week_swap', external, system, messages: [{ role: 'user', content: why ? `במקום "${m.title}" — ${why}` : `משהו אחר במקום "${m.title}"` }], userId: user.id, perUser: AI_DAILY_PER_USER[plan] || 0, maxTokens: 400, schema: swapSchema });
    const title = r.ok && r.json ? clean(r.json.title, 80, c.al.keys) : null;
    if (!title) return { ok: false, hint: 'לא מצאתי עכשיו הצעה אחרת. אפשר לסמן ערב גמיש.' };
    // מחליפות באותה שורה; המנה שהוחלפה נשמרת בתוכנית כ"לא התאים", כדי שהבנייה הבאה לא תציע אותה
    await S(env, `update plan_meals set title = ?, note = ?, prep = ?, flex = 0, status = 'planned', feedback = null, updated_at = ? where id = ?`, title, r.json.note ? clean(r.json.note, 200, c.al.keys) : null, r.json.prep ? clean(r.json.prep, 160, c.al.keys) : null, nowISO(), m.id).run();
    if (!m.flex) await S(env, `update week_plans set data = json_set(data, '$.swapped', json(?)) where id = ?`, JSON.stringify([...(safeJson((await first(env, `select data from week_plans where id = ?`, m.plan_id) || {}).data).swapped || []), m.title].slice(-10)), m.plan_id).run();
    return { ok: true, line: `במקום זה: ${title}.`, plan: await view(env, user) };
  }
  throw err('VALIDATION', 'פעולה לא מוכרת');
}
/* לשיחה ולמלווה: מה מתוכנן הערב, ומה אהבו או לא */
export async function forChat(env, user) {
  const today = localDate(user.timezone);
  const [tonight, fb] = await Promise.all([
    first(env, `select m.title, m.flex, m.status from plan_meals m join week_plans p on p.id = m.plan_id where m.user_id = ? and p.status = 'active' and m.local_date = ? and m.status <> 'swapped'`, user.id, today).catch(() => null),
    all(env, `select title, feedback from plan_meals where user_id = ? and feedback is not null order by updated_at desc limit 10`, user.id).catch(() => []),
  ]);
  if (!tonight && !fb.length) return null;
  return { tonight: tonight ? (tonight.flex ? FLEX : tonight.title) : null, tonightStatus: tonight && tonight.status, loved: fb.filter(f => f.feedback === 'loved').map(f => f.title).slice(0, 5), disliked: fb.filter(f => f.feedback === 'no').map(f => f.title).slice(0, 5) };
}
