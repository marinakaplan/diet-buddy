/* מה יש בבית — חלק מהליווי.
   המאמנת לומדת מה יש בבית מ:
     • קבלות: צילום מסך של הקבלה הדיגיטלית (מה-SMS) או טקסט מודבק. Claude מחלץ רק מוצרי מזון בשם כללי.
     • רשימת הקניות: מה שסימנה "קניתי" או "יש בבית".
   התמונה לא נשמרת. לא נשמרים מחירים, סניף, פרטי מועדון או תשלום — רק שם כללי, קטגוריה ותאריך.
   כך:
     • רשימת הקניות לא מציעה מה שכבר יש, ומוסיפה את מה שהיא קונה בקביעות ונגמר.
     • התוכנית השבועית נבנית סביב מה שיש (קודם מה שמתקלקל מהר).
     • המאמנת בשיחה יודעת מה יש בבית.
   "יש בבית" הוא הערכה: לפי תאריך הקנייה וזמן שמחזיק כל סוג מוצר. היא תמיד יכולה לסמן "נגמר". */
import { err, uid, nowISO, localDate, addDays } from '../util.js';
import { can, planOf, AI_DAILY_PER_USER } from '../flags.js';
import { complete, routesFor } from '../ai/gateway.js';
import { logSafety } from './safety.js';
import { assess } from './risk.js';
import { hasConsent } from './profile.js';
import { FORBIDDEN } from './companion.js';

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];
const safeJson = (s, d = {}) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };

/* קטגוריה: שם, וכמה ימים בערך זה מחזיק בבית */
export const CATS = { produce: ['ירקות ופירות', 7], dairy: ['חלב, גבינות וביצים', 10], protein: ['עוף, בשר ודגים', 4], bread: ['לחם ומאפים', 5], dry: ['מזווה', 120], frozen: ['קפואים', 90], drinks: ['שתייה', 45], snacks: ['חטיפים ומתוקים', 45], other: ['עוד', 30] };
const CAT_KEYS = Object.keys(CATS);
export const STORES = ['אושר עד', 'שופרסל', 'רמי לוי', 'ויקטורי', 'יוחננוף', 'יינות ביתן', 'טיב טעם', 'חצי חינם', 'קרפור'];

/* השוואת שמות: בלי ניקוד וגרשיים, ויחיד/רבים פשוט ("עגבניה" = "עגבניות", "בצל" = "בצלים") */
export function gkey(s) {
  return String(s || '').replace(/[֑-ׇ]/g, '').replace(/["'׳״`]/g, '').replace(/[^א-תa-z0-9 ]/gi, ' ').toLowerCase().trim().split(/\s+/).filter(Boolean)
    .map(w => w.length > 4 ? w.replace(/(ים|ות)$/, '') : w).map(w => w.length > 3 && w !== 'חלבה' ? w.replace(/[הת]$/, '') : w)
    .map(w => w.replace(/[ןםץףך]/g, c => ({ 'ן': 'נ', 'ם': 'מ', 'ץ': 'צ', 'ף': 'פ', 'ך': 'כ' }[c]))).join(' ');
}
export const sameItem = (a, b) => { const x = gkey(a), y = gkey(b); return !!x && x === y; };

/* שם מוצר תקין: קצר, בלי מספרים, בלי מילים אסורות ובלי מה שמסמן קושי */
export function cleanName(t) {
  const s = String(t || '').replace(/\d+(\.\d+)?\s*(%|גרם|גר'|גר|ק"ג|קג|קילו|ליטר|ל'|מ"ל|מל|יחידות|יח')?/g, ' ').replace(/[()[\]{}<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);
  if (s.length < 2 || FORBIDDEN.test(s) || NOT_FOOD.test(s) || assess(s).hits.length) return null;
  return s;
}
/* גם אם המודל טעה: תרופות, תוספים ומוצרי הרזיה לא נכנסים למזווה */
const NOT_FOOD = /(משלשל|הרזיה|תוסף|תוספי|ויטמין|תרופ|כדור|אקמול|נורופן|אופטלגין|סיגרי|טבק)/;
const cleanCat = (c) => CAT_KEYS.includes(c) ? c : 'other';
const validDate = (d, today) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && d <= today && d >= addDays(today, -30) ? d : today;

async function eligible(env, user) {
  if (!(await can(env, user, 'nutrition_plan'))) throw err('NOT_AVAILABLE', 'היכולת הזו לא זמינה כרגע', 403);
  if (!(await first(env, `select 1 x from coach_profiles where user_id = ?`, user.id))) throw err('NOT_AVAILABLE', 'היכולת הזו לא זמינה כרגע', 403);
}
const daysSince = (d, today) => d ? Math.round((Date.parse(today) - Date.parse(d)) / 864e5) : 999;

/* מצב כל פריט: יש / כנראה נגמר / נגמר */
function stateOf(row, today) {
  if (row.status === 'out') return 'out';
  if (row.staple) return 'have';
  return daysSince(row.last_bought, today) <= (CATS[row.category] || CATS.other)[1] ? 'have' : 'maybe_out';
}
export async function items(env, user) {
  const today = localDate(user.timezone);
  const rows = await all(env, `select * from pantry_items where user_id = ? order by updated_at desc limit 300`, user.id).catch(() => []);
  return rows.map(r => ({ id: r.id, name: r.name, key: r.gkey, cat: r.category, staple: !!r.staple, buys: r.buys, lastBought: r.last_bought, state: stateOf(r, today), fresh: ['produce', 'dairy', 'protein', 'bread'].includes(r.category) }));
}
export async function prefsOf(env, user) { const p = await first(env, `select shop_prefs from coach_profiles where user_id = ?`, user.id).catch(() => null); const j = safeJson(p && p.shop_prefs); return { produce: j.produce === 'online' ? 'online' : 'store', store: STORES.includes(j.store) ? j.store : null }; }

/* הוספה או עדכון. קנייה נספרת פעם אחת לכל תאריך (קבלה שיובאה פעמיים לא נספרת פעמיים) */
async function upsert(env, user, it, { date, source, bought }) {
  const k = gkey(it.name); if (!k) return;
  const row = await first(env, `select * from pantry_items where user_id = ? and gkey = ?`, user.id, k);
  if (!row) { await S(env, `insert into pantry_items(id, user_id, name, gkey, category, status, staple, buys, last_bought, source, updated_at) values (?,?,?,?,?, 'have', ?, ?, ?, ?, ?)`, uid(), user.id, it.name, k, cleanCat(it.cat), it.staple ? 1 : 0, bought ? 1 : 0, date, source, nowISO()).run(); return; }
  const inc = bought && row.last_bought !== date ? 1 : 0;
  await S(env, `update pantry_items set status = 'have', buys = buys + ?, last_bought = case when last_bought is null or last_bought < ? then ? else last_bought end, staple = max(staple, ?), source = ?, updated_at = ? where id = ?`, inc, date, date, it.staple ? 1 : 0, source, nowISO(), row.id).run();
}

/* קבלה או רשימה → מוצרים. לא נשמר עד שהיא מאשרת */
export const receiptSchema = { type: 'object', additionalProperties: false, required: ['kind', 'date', 'items'], properties: {
  kind: { type: 'string', enum: ['receipt', 'list', 'not_food'] }, date: { anyOf: [{ type: 'string' }, { type: 'null' }] },
  items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'cat', 'staple'], properties: { name: { type: 'string' }, cat: { type: 'string', enum: CAT_KEYS }, staple: { type: 'boolean' } } } } } };
export async function parse(env, user, b = {}) {
  await eligible(env, user);
  if (!(await can(env, user, 'ai_external')) || !(await hasConsent(env, user.id, 'ai_external'))) return { ok: false, needConsent: true, hint: 'כדי לקרוא קבלות אני צריכה את Claude. אפשר להפעיל ב"הגדרות המאמנת".' };
  const text = String(b.text || '').trim().slice(0, 6000);
  const mime = /^image\/(jpeg|png|webp)$/.test(b.mime || '') ? b.mime : null; const b64 = String(b.b64 || '');
  if (!text && !mime) throw err('VALIDATION', 'צריך צילום או טקסט');
  if (mime && (!/^[A-Za-z0-9+/=]+$/.test(b64) || b64.length > 1400000)) throw err('VALIDATION', 'התמונה לא תקינה או גדולה מדי');
  const routes = (await routesFor(env, 'chat')).filter(r => r.startsWith('anthropic:'));
  if (!routes.length && env.AI_PROVIDER !== 'test') return { ok: false, hint: 'קריאת קבלות לא זמינה כרגע.' };
  const today = localDate(user.timezone);
  const system = [
    'מולך קבלה מסופר או מהזמנה אונליין בישראל (צילום מסך או טקסט), או רשימה שהיא כתבה של מה שיש לה בבית. התפקיד: לחלץ רק מוצרי מזון ושתייה.',
    'name: שם כללי ויומיומי בעברית, כמו שכותבים ברשימת קניות: "עגבניות", "מלפפונים", "חלב", "קוטג\'", "ביצים", "חזה עוף", "אורז", "טחינה", "לחם", "יוגורט". בלי מותג, בלי משקל, בלי אחוזי שומן, בלי "לייט/דיאט/זירו", בלי מחיר. כמה שורות של אותו מוצר — פעם אחת.',
    `cat: ${CAT_KEYS.map(k => `${k}=${CATS[k][0]}`).join(', ')}. staple=true רק למה שמחזיק חודשים ובדרך כלל תמיד יש בבית: שמן, תבלינים, מלח, סוכר, קמח, אורז, פסטה, קטניות יבשות, שימורים, רטבים בצנצנת.`,
    'להתעלם לגמרי: מוצרי ניקיון וטואלטיקה, תרופות ותוספים, סיגריות, שקיות, פיקדון, הנחות, מועדון, אמצעי תשלום, שם הסניף, שמות אנשים ומספרים.',
    `date: תאריך הקנייה בפורמט YYYY-MM-DD אם כתוב, אחרת null (היום ${today}). kind: receipt לקבלה או הזמנה, list לרשימה שכתבה, not_food אם אין כאן מוצרי מזון.`,
    'החזירי JSON בלבד.',
  ].join('\n');
  const plan = await planOf(env, user);
  const r = await complete(env, { task: 'receipt', external: true, routes, system, messages: [{ role: 'user', content: mime ? 'מה קניתי?' : text }], image: mime ? { mime, b64 } : null, userId: user.id, perUser: AI_DAILY_PER_USER[plan] || 0, maxTokens: 2500, schema: receiptSchema });
  if (!r.ok || !r.json) return { ok: false, hint: 'לא הצלחתי לקרוא. אפשר לנסות צילום ברור יותר, או להדביק את הטקסט.' };
  const seen = new Set(); let dropped = 0;
  const out = (Array.isArray(r.json.items) ? r.json.items : []).map(x => { const name = cleanName(x && x.name); if (!name) { dropped++; return null; } const k = gkey(name); if (seen.has(k)) return null; seen.add(k); return { name, cat: cleanCat(x.cat), staple: !!x.staple }; }).filter(Boolean).slice(0, 80);
  if (dropped) await logSafety(env, user.id, 'receipt_item_dropped', 'info', 'output', String(dropped));
  if (!out.length) return { ok: false, hint: r.json.kind === 'not_food' ? 'לא מצאתי כאן מוצרי מזון.' : 'לא הצלחתי לקרוא. אפשר לנסות צילום ברור יותר, או להדביק את הטקסט.' };
  return { ok: true, kind: r.json.kind === 'list' ? 'list' : 'receipt', date: validDate(r.json.date, today), items: out };
}

/* היא אישרה → נשמר */
export async function save(env, user, b = {}) {
  await eligible(env, user);
  const today = localDate(user.timezone); const date = validDate(b.date, today); const bought = b.kind !== 'list';
  const list = (Array.isArray(b.items) ? b.items : []).slice(0, 80).map(x => ({ name: cleanName(x && x.name), cat: cleanCat(x && x.cat), staple: !!(x && x.staple) })).filter(x => x.name);
  if (!list.length) throw err('VALIDATION', 'אין מה לשמור');
  for (const it of list) await upsert(env, user, it, { date, source: bought ? 'receipt' : 'manual', bought });
  return { ok: true, saved: list.length, line: bought ? `שמרתי ${list.length} מוצרים. הרשימה של השבוע מתעדכנת לפי זה.` : 'שמרתי מה יש בבית.' };
}

export async function view(env, user) {
  await eligible(env, user);
  const [its, prefs] = await Promise.all([items(env, user), prefsOf(env, user)]);
  const groups = CAT_KEYS.map(k => ({ cat: k, title: CATS[k][0], items: its.filter(i => i.cat === k && i.state !== 'out').sort((a, b) => a.name.localeCompare(b.name, 'he')) })).filter(g => g.items.length);
  return { ok: true, groups, out: its.filter(i => i.state === 'out').map(i => ({ id: i.id, name: i.name })), prefs, stores: STORES, count: its.filter(i => i.state === 'have').length };
}

export async function act(env, user, b = {}) {
  await eligible(env, user);
  const row = await first(env, `select * from pantry_items where id = ? and user_id = ?`, String(b.id || ''), user.id); if (!row) throw err('NOT_FOUND', 'לא נמצא', 404);
  const today = localDate(user.timezone);
  if (b.action === 'out') await S(env, `update pantry_items set status = 'out', updated_at = ? where id = ?`, nowISO(), row.id).run();
  else if (b.action === 'have') await S(env, `update pantry_items set status = 'have', last_bought = ?, updated_at = ? where id = ?`, today, nowISO(), row.id).run();
  else if (b.action === 'staple' || b.action === 'unstaple') await S(env, `update pantry_items set staple = ?, status = 'have', updated_at = ? where id = ?`, b.action === 'staple' ? 1 : 0, nowISO(), row.id).run();
  else if (b.action === 'remove') await S(env, `delete from pantry_items where id = ?`, row.id).run();
  else throw err('VALIDATION', 'פעולה לא מוכרת');
  return { ok: true };
}

export async function setPrefs(env, user, b = {}) {
  await eligible(env, user);
  const cur = await prefsOf(env, user);
  const next = { produce: b.produce === 'online' || b.produce === 'store' ? b.produce : cur.produce, store: b.store === null ? null : STORES.includes(b.store) ? b.store : cur.store };
  await S(env, `update coach_profiles set shop_prefs = ? where user_id = ?`, JSON.stringify(next), user.id).run();
  return { ok: true, prefs: next };
}

/* סימון ברשימת הקניות: "קניתי" ו"יש בבית" מלמדים את המזווה */
export async function markItem(env, user, it, state) {
  const today = localDate(user.timezone);
  if (state === 'bought') await upsert(env, user, it, { date: today, source: 'list', bought: true });
  if (state === 'have') await upsert(env, user, it, { date: today, source: 'list', bought: false });
}

/* לתכנון השבוע ולרשימה: מה יש, ומה היא קונה בקביעות ונגמר */
export async function forPlan(env, user) {
  const its = await items(env, user).catch(() => []);
  return { have: its.filter(i => i.state === 'have'), regulars: its.filter(i => i.buys >= 3 && i.state !== 'have' && !i.staple).slice(0, 12), staplesOut: its.filter(i => i.staple && i.state === 'out') };
}
/* לשיחה: מה יש בבית עכשיו */
export async function forChat(env, user) {
  if (!(await can(env, user, 'nutrition_plan'))) return null;
  const its = await items(env, user).catch(() => []); const have = its.filter(i => i.state === 'have');
  if (!have.length) return null;
  return { fresh: have.filter(i => i.fresh).map(i => i.name).slice(0, 15), basics: have.filter(i => !i.fresh).map(i => i.name).slice(0, 12), n: have.length };
}
