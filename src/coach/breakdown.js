/* רכיבים והערכת קלוריות לארוחה — החלטת המייסדת (28.11.2026). סטטוס מקצועי: עוד לא נסקר בידי דיאטנית. נעול בייצור.
   רכיבים: לכל ארוחה (מתמונה כבר יש; עכשיו גם לארוחה שנרשמה בכתב). המודל מפרק, והיא יכולה לתקן.
   קלוריות — הגרסה הזהירה, נאכפת בקוד:
     • רק למי שהפעילה בעצמה (show_calories), ורק כשהיכולת זמינה לה (כולל אמצעי זהירות → מוסתר).
     • טווח בלבד ("בערך 450–600"), מעוגל לעשרות, ברוחב של 15% לפחות. תמיד "הערכה".
     • לכל ארוחה בנפרד. בלי סכום יומי, בלי יעד, בלי השוואה. המאמנת בשיחה לא מדברת במספרי קלוריות (מסנן הפלט נשאר).
     • כיבוי מוחק את כל ההערכות שנשמרו.
   רק Claude (לא המודל הפשוט): הערכה גרועה מזיקה יותר מאי-הערכה.
   מאגר המזון (3.12.2026): כשיש חיבור FOODS, המספרים מחושבים מצמרת לפי הכמויות שנאמרו (mealnutr.js), וכמות חסרה נשאלת ולא מנוחשת.
   ההערכה של המודל נשארת רק כשאין במאגר אף רכיב עם כמות. */
import { err, nowISO } from '../util.js';
import { can, planOf, AI_DAILY_PER_USER } from '../flags.js';
import { complete, routesFor } from '../ai/gateway.js';
import { eligibility } from './capabilities.js';
import { consents, hasConsent } from './profile.js';
import { assess } from './risk.js';
import { enrich, totals, viewItems, strip, applyAnswer, nextAsk, askText, askQuick, pendingAny } from './mealnutr.js';

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const safeJson = (s, d = null) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
export const MAX_KCAL = 2500;
export const breakdownSchema = { type: 'object', additionalProperties: false, required: ['items', 'kcal_low', 'kcal_high', 'confidence'], properties: {
  items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'sure', 'query', 'query_en', 'amount', 'unit'], properties: { name: { type: 'string' }, sure: { type: 'boolean' },
    query: { type: 'string' }, query_en: { type: 'string' }, amount: { anyOf: [{ type: 'number' }, { type: 'null' }] }, unit: { anyOf: [{ type: 'string' }, { type: 'null' }] } } } },
  kcal_low: { anyOf: [{ type: 'integer' }, { type: 'null' }] }, kcal_high: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
  confidence: { type: 'string', enum: ['low', 'medium', 'high'] } } };
const BAD_ITEM = /(דיאט|לייט|אסור|מותר|בריא|לא בריא|זבל|קלורי|גרם)/;
/* טווח סביר: מעוגל לעשרות, 15% רוחב לפחות, לא מעל 2500 */
export function cleanRange(lo, hi) {
  let a = Math.round(Number(lo)), b = Math.round(Number(hi));
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return null;
  if (a > b) [a, b] = [b, a];
  if (b > MAX_KCAL || a < 5) return null;
  const minW = Math.max(40, Math.round(a * 0.15)); if (b - a < minW) { const mid = (a + b) / 2; a = mid - minW / 2; b = mid + minW / 2; }
  a = Math.max(10, Math.floor(a / 10) * 10); b = Math.ceil(b / 10) * 10;
  return { low: a, high: b };
}
const txt = (v, n) => String(v || '').trim().replace(/\s+/g, ' ').slice(0, n);
export function cleanItems(items) {
  return (Array.isArray(items) ? items : []).map(x => {
    const o = { name: txt(x && x.name, 40), sure: !!(x && x.sure) };
    if (x && x.query) o.q = txt(x.query, 60); if (x && x.query_en) o.qe = txt(x.query_en, 60);
    const a = Number(x && x.amount); if (x && x.amount != null && Number.isFinite(a) && a > 0 && a <= 2000 && x.unit) { o.amount = a; o.unit = txt(x.unit, 20); }
    return o;
  }).filter(x => x.name && !BAD_ITEM.test(x.name)).slice(0, 12);
}
export async function calorieOk(env, user) {
  const p = await first(env, `select care, adult_confirmed_at, show_calories from coach_profiles where user_id = ?`, user.id);
  if (!p || !p.show_calories || !(await can(env, user, 'nutrition_estimates'))) return false;
  return (await eligibility(env, user, 'calorie_estimates', { profile: p, consents: await consents(env, user.id) })).allowed;
}
export async function breakdownOk(env, user) {
  if (!(await can(env, user, 'nutrition_plan'))) return false;
  const p = await first(env, `select care, adult_confirmed_at from coach_profiles where user_id = ?`, user.id);
  return !!p && (await eligibility(env, user, 'meal_breakdown', { profile: p, consents: await consents(env, user.id) })).allowed;
}
/* מה מוצג על ארוחה: רכיבים תמיד (אם קיימים), קלוריות רק אם מותר ומופעל */
export async function viewFor(env, user) { return { breakdown: await breakdownOk(env, user), calories: await calorieOk(env, user) }; }

/* פירוק ארוחה אחת (לפי בקשה מהיומן). פעם אחת לכל ארוחה, אלא אם תיקנה את התיאור */
export async function mealBreakdown(env, user, b) {
  if (!(await breakdownOk(env, user))) throw err('NOT_AVAILABLE', 'היכולת הזו לא זמינה כרגע', 403);
  const m = await first(env, `select * from meal_logs where id = ? and user_id = ?`, String(b.id || ''), user.id); if (!m) throw err('NOT_FOUND', 'הארוחה לא נמצאה', 404);
  const cal = await calorieOk(env, user);
  const items0 = safeJson(m.items, null);
  const have = m.breakdown_at && (!cal || m.kcal_low != null || (Array.isArray(items0) && items0.some(x => x && x.m)));
  if (have && !b.force) return out(m, cal);
  if (!(await can(env, user, 'ai_external')) || !(await hasConsent(env, user.id, 'ai_external'))) return { ok: false, needExternal: true, hint: 'לפירוק לרכיבים אני צריכה אישור להיעזר ב-Claude (בהגדרות המאמנת).' };
  if (assess(m.description).hits.length) return { ok: false, hint: 'את הארוחה הזו לא אפרק.' };
  const routes = (await routesFor(env, 'chat')).filter(r => r.startsWith('anthropic:'));
  if (!routes.length && env.AI_PROVIDER !== 'test') return { ok: false, hint: 'הפירוק לא זמין כרגע.' };
  const system = ['את עוזרת לפרק ארוחה ישראלית ביתית לרכיבים, ענייני ובלי שיפוט.',
    'items: הרכיבים העיקריים בשמות קצרים (עד 3 מילים), sure=false כשניחשת (למשל רוטב או שמן שלא נאמרו). לא מוסיפים דברים שלא סביר שיש.',
    'query: איך הרכיב כנראה כתוב במאגר הלאומי לנתוני תזונה (צמרת), עם מצב האכילה: "אורז לבן מבושל", "פיתה ביתית מקמח לבן", "טחינה משומשום מלא", "דג טונה בשמן". query_en: אותו דבר באנגלית, בסגנון USDA.',
    'amount ו-unit: רק מה שנאמר במפורש ("2 כפות טחינה" → 2, "כף"; "חצי קופסה" → 0.5, "קופסה"; "100 גרם" → 100, "גרם"). מאכל שנספר ונאמר ביחיד ("פיתה", "ביצה", "תפוח") → 1, "יחידה". כמות משוערת מהתמונה שמופיעה ברשימה — להעתיק. אחרת null ו-null. לא לנחש כמויות.',
    cal ? 'kcal_low / kcal_high: הערכה גסה בטווח לארוחה כולה, למנה ביתית רגילה של אישה בוגרת. טווח רחב כשלא ברור. בלי כמויות בגרמים.' : 'kcal_low / kcal_high: null.',
    'confidence: עד כמה התיאור מספיק כדי לדעת. החזירי JSON בלבד.'].join('\n');
  const fixed = Array.isArray(items0) && items0.length ? items0.map(x => typeof x === 'string' ? { name: x, sure: true } : x) : null;
  const content = `הארוחה: ${m.description}${fixed ? `\nרכיבים שהיא אישרה (להחזיר בדיוק אותם, באותו סדר): ${fixed.map(x => x.name + (x.amount != null && x.unit ? ` (מהתמונה: ${x.amount} ${x.unit})` : '')).join(', ')}` : ''}`;
  const plan = await planOf(env, user);
  const perUser = AI_DAILY_PER_USER[plan] || 0;
  const r = await complete(env, { task: 'estimate', external: true, routes, system, messages: [{ role: 'user', content }], userId: user.id, perUser, maxTokens: 900, schema: breakdownSchema });
  if (!r.ok || !r.json) return { ok: false, hint: 'לא הצלחתי לפרק עכשיו. נסי שוב אחר כך.' };
  // רכיבים שהיא כבר אישרה (מתמונה) נשארים; המודל רק משלים שאילתה למאגר, וכמות אם נאמרה
  const model = cleanItems(r.json.items);
  let items = fixed ? fixed.map((x, i) => { const y = model.length === fixed.length ? model[i] : model.find(z => z.name === x.name) || {}; const o = { ...strip([x])[0], name: x.name, sure: x.sure !== false };
    if (y.q) o.q = y.q; if (y.qe) o.qe = y.qe;
    if (x.amount != null && x.unit) { o.amount = x.amount; o.unit = x.unit; o.est = x.est || 'photo'; } else if (y.amount != null) { o.amount = y.amount; o.unit = y.unit; }
    return o; }) : model;
  // מספרים מהמאגר (רק למי שהפעילה קלוריות). המודל לא מנחש כמות שלא נאמרה
  if (!cal) items = strip(items);
  else if (env.FOODS) items = await enrich(env, user, items, { routes, perUser, description: m.description }).catch(e => { console.warn('food match failed', String(e && e.message || e).slice(0, 120)); return items; });
  const t = totals(items);
  // טווח מהמאגר רק כשאין כמות שמחכה לתשובה. עד אז נשארת הערכת המודל, כדי לא להציג סכום חלקי שנראה נמוך מדי
  const range = !cal ? null : t.kcal && !pendingAny(items) ? cleanRange(t.kcal * 0.92, t.kcal * 1.08) : cleanRange(r.json.kcal_low, r.json.kcal_high);
  await S(env, `update meal_logs set items = ?, kcal_low = ?, kcal_high = ?, breakdown_at = ?, breakdown_sure = ? where id = ?`, JSON.stringify(items), range ? range.low : null, range ? range.high : null, nowISO(), ['low', 'medium', 'high'].includes(r.json.confidence) ? r.json.confidence : 'low', m.id).run();
  return out({ ...m, items: JSON.stringify(items), kcal_low: range && range.low, kcal_high: range && range.high, breakdown_sure: r.json.confidence }, cal);
}
/* קלוריות לכרטיס: טווח, מאיפה (מאגר או הערכת מודל), ומה לא נכנס. לארוחה אחת בלבד */
export function kcalView(m, cal) {
  if (!cal || m.kcal_low == null) return null;
  const items = (safeJson(m.items, []) || []).filter(x => x && typeof x === 'object');
  const t = totals(items); const pending = pendingAny(items); const db = !!t.kcal && !pending;
  return { low: m.kcal_low, high: m.kcal_high, basis: db ? 'db' : 'model', pending, partial: db ? t.partial : [], photo: db && !!t.photo,
    macros: db ? { protein_g: t.protein_g, carbs_g: t.carbs_g, fat_g: t.fat_g } : null };
}
function out(m, cal) {
  return { ok: true, id: m.id, items: viewItems(safeJson(m.items, []) || [], cal), sure: m.breakdown_sure || null, kcal: kcalView(m, cal) };
}
async function saveNutr(env, m, items) {
  const t = totals(items);
  const range = t.kcal && !pendingAny(items) ? cleanRange(t.kcal * 0.92, t.kcal * 1.08) : m.kcal_low != null ? { low: m.kcal_low, high: m.kcal_high } : null;
  await S(env, `update meal_logs set items = ?, kcal_low = ?, kcal_high = ? where id = ?`, JSON.stringify(items), range ? range.low : null, range ? range.high : null, m.id).run();
  return { ...m, items: JSON.stringify(items), kcal_low: range ? range.low : null, kcal_high: range ? range.high : null };
}
/* כמות לרכיב: בחירה מהשאלה (opt), כמות ויחידה, החלפת המזון במאגר (foodId), או "לא בטוחה" (skip) */
export async function mealAmount(env, user, b) {
  if (!(await calorieOk(env, user)) || !env.FOODS) throw err('NOT_AVAILABLE', 'היכולת הזו לא זמינה כרגע', 403);
  const m = await first(env, `select * from meal_logs where id = ? and user_id = ?`, String(b.id || ''), user.id); if (!m) throw err('NOT_FOUND', 'הארוחה לא נמצאה', 404);
  const items = (safeJson(m.items, []) || []).map(x => typeof x === 'string' ? { name: x, sure: true } : x);
  const i = parseInt(b.i, 10); if (!(i >= 0 && i < items.length)) throw err('VALIDATION', 'רכיב לא מוכר');
  const next = await applyAnswer(env, items, i, { opt: b.opt != null ? parseInt(b.opt, 10) : null, amount: b.amount, unit: b.unit != null ? String(b.unit).slice(0, 30) : null, foodId: b.foodId, skip: b.skip === true });
  if (!next) throw err('VALIDATION', 'הכמות או היחידה לא מתאימות למזון הזה');
  return out(await saveNutr(env, m, next), true);
}
/* בשיחה: אחרי שארוחה נרשמה — פירוק, חיבור למאגר, ושאלת כמות אחת אם חסרה. בלי מספרים בשיחה */
export async function chatAfterLog(env, user, mealId, say) {
  if (!mealId || !env.FOODS || !(await calorieOk(env, user))) return false;
  const r = await mealBreakdown(env, user, { id: mealId }).catch(() => null); if (!r || !r.ok) return false;
  return askNext(env, user, mealId, say);
}
async function askNext(env, user, mealId, say) {
  const m = await first(env, `select id, items from meal_logs where id = ? and user_id = ?`, mealId, user.id); if (!m) return false;
  const items = safeJson(m.items, []) || []; const i = nextAsk(items); if (i == null) return false;
  items[i].asked = 1; await S(env, `update meal_logs set items = ? where id = ?`, JSON.stringify(items), m.id).run();
  await say(env, user.id, askText(items[i]), { meta: { mealAsk: m.id, quick: askQuick(m.id, items[i], i) } });
  return true;
}
/* תשובה מהצ'יפים בשיחה: amt:<mealId>:<i>:<k|x> */
export async function chatAnswer(env, user, value, say) {
  const [, mealId, i, k] = String(value).split(':');
  try { await mealAmount(env, user, { id: mealId, i, ...(k === 'x' ? { skip: true } : { opt: k }) }); }
  catch { await say(env, user.id, 'לא הצלחתי לעדכן את זה. אפשר לתקן ביומן, ליד הארוחה.'); return; }
  if (await askNext(env, user, mealId, say)) return;
  await say(env, user.id, 'תודה, עדכנתי. הפירוט נמצא ביומן האוכל, ליד הארוחה.');
}
/* תיקון הרכיבים בידיה (ואז ההערכה מחושבת מחדש בפעם הבאה) */
export async function mealItems(env, user, b) {
  if (!(await breakdownOk(env, user))) throw err('NOT_AVAILABLE', 'היכולת הזו לא זמינה כרגע', 403);
  const items = (Array.isArray(b.items) ? b.items : []).map(x => String(x || '').trim().slice(0, 40)).filter(Boolean).slice(0, 15);
  const r = await S(env, `update meal_logs set items = ?, kcal_low = null, kcal_high = null, breakdown_at = null where id = ? and user_id = ?`, JSON.stringify(items.map(name => ({ name, sure: true }))), String(b.id || ''), user.id).run();
  if (!r.meta || !r.meta.changes) throw err('NOT_FOUND', 'הארוחה לא נמצאה', 404);
  return { ok: true };
}
/* הפעלה וכיבוי של הערכת הקלוריות. כיבוי מוחק את כל ההערכות */
export async function caloriesPref(env, user, b) {
  const on = b.on === true;
  if (on) { if (!(await can(env, user, 'nutrition_estimates'))) throw err('NOT_AVAILABLE', 'היכולת הזו לא זמינה כרגע', 403);
    const p = await first(env, `select care, adult_confirmed_at from coach_profiles where user_id = ?`, user.id);
    const e = await eligibility(env, user, 'calorie_estimates', { profile: { ...p, show_calories: 1 }, consents: await consents(env, user.id) });
    if (!e.allowed) throw err('NOT_AVAILABLE', e.reasons.includes('precaution') ? 'כרגע נתמקד בהרגלים ובתחושה, בלי מספרים. זה לא שיפוט, זו התאמה.' : 'היכולת הזו לא זמינה כרגע', 403); }
  await S(env, `update coach_profiles set show_calories = ?, updated_at = ? where user_id = ?`, on ? 1 : 0, nowISO(), user.id).run();
  if (!on) {
    await S(env, `update meal_logs set kcal_low = null, kcal_high = null where user_id = ?`, user.id).run();
    // גם הכמויות וההתאמות למאגר נמחקות. הרכיבים עצמם נשארים
    const rows = (await S(env, `select id, items from meal_logs where user_id = ? and items like '%"m":1%'`, user.id).all()).results || [];
    for (const r of rows) await S(env, `update meal_logs set items = ? where id = ?`, JSON.stringify(strip(safeJson(r.items, []))), r.id).run();
  }
  return { ok: true, on };
}
