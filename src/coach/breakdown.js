/* רכיבים והערכת קלוריות לארוחה — החלטת המייסדת (28.11.2026). סטטוס מקצועי: עוד לא נסקר בידי דיאטנית. נעול בייצור.
   רכיבים: לכל ארוחה (מתמונה כבר יש; עכשיו גם לארוחה שנרשמה בכתב). המודל מפרק, והיא יכולה לתקן.
   קלוריות — הגרסה הזהירה, נאכפת בקוד:
     • רק למי שהפעילה בעצמה (show_calories), ורק כשהיכולת זמינה לה (כולל אמצעי זהירות → מוסתר).
     • טווח בלבד ("בערך 450–600"), מעוגל לעשרות, ברוחב של 15% לפחות. תמיד "הערכה".
     • לכל ארוחה בנפרד. בלי סכום יומי, בלי יעד, בלי השוואה. המאמנת בשיחה לא מדברת במספרי קלוריות (מסנן הפלט נשאר).
     • כיבוי מוחק את כל ההערכות שנשמרו.
   רק Claude (לא המודל הפשוט): הערכה גרועה מזיקה יותר מאי-הערכה. */
import { err, nowISO } from '../util.js';
import { can, planOf, AI_DAILY_PER_USER } from '../flags.js';
import { complete, routesFor } from '../ai/gateway.js';
import { eligibility } from './capabilities.js';
import { consents, hasConsent } from './profile.js';
import { assess } from './risk.js';

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const safeJson = (s, d = null) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
export const MAX_KCAL = 2500;
export const breakdownSchema = { type: 'object', additionalProperties: false, required: ['items', 'kcal_low', 'kcal_high', 'confidence'], properties: {
  items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'sure'], properties: { name: { type: 'string' }, sure: { type: 'boolean' } } } },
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
export function cleanItems(items) {
  return (Array.isArray(items) ? items : []).map(x => ({ name: String(x && x.name || '').trim().replace(/\s+/g, ' ').slice(0, 40), sure: !!(x && x.sure) }))
    .filter(x => x.name && !BAD_ITEM.test(x.name)).slice(0, 12);
}
async function calorieOk(env, user) {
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
  const have = m.breakdown_at && (!cal || m.kcal_low != null);
  if (have && !b.force) return out(m, cal);
  if (!(await can(env, user, 'ai_external')) || !(await hasConsent(env, user.id, 'ai_external'))) return { ok: false, needExternal: true, hint: 'לפירוק לרכיבים אני צריכה אישור להיעזר ב-Claude (בהגדרות המאמנת).' };
  if (assess(m.description).hits.length) return { ok: false, hint: 'את הארוחה הזו לא אפרק.' };
  const routes = (await routesFor(env, 'chat')).filter(r => r.startsWith('anthropic:'));
  if (!routes.length && env.AI_PROVIDER !== 'test') return { ok: false, hint: 'הפירוק לא זמין כרגע.' };
  const system = ['את עוזרת לפרק ארוחה ישראלית ביתית לרכיבים, ענייני ובלי שיפוט.',
    'items: הרכיבים העיקריים בשמות קצרים (עד 3 מילים), sure=false כשניחשת (למשל רוטב או שמן שלא נאמרו). לא מוסיפים דברים שלא סביר שיש.',
    cal ? 'kcal_low / kcal_high: הערכה גסה בטווח לארוחה כולה, למנה ביתית רגילה של אישה בוגרת. טווח רחב כשלא ברור. בלי כמויות בגרמים.' : 'kcal_low / kcal_high: null.',
    'confidence: עד כמה התיאור מספיק כדי לדעת. החזירי JSON בלבד.'].join('\n');
  const content = `הארוחה: ${m.description}${Array.isArray(items0) && items0.length ? `\nרכיבים שהיא אישרה: ${items0.map(x => typeof x === 'string' ? x : x.name).join(', ')}` : ''}`;
  const plan = await planOf(env, user);
  const r = await complete(env, { task: 'estimate', external: true, routes, system, messages: [{ role: 'user', content }], userId: user.id, perUser: AI_DAILY_PER_USER[plan] || 0, maxTokens: 500, schema: breakdownSchema });
  if (!r.ok || !r.json) return { ok: false, hint: 'לא הצלחתי לפרק עכשיו. נסי שוב אחר כך.' };
  // רכיבים שהיא כבר אישרה (מתמונה) נשארים; המודל רק משלים
  const items = Array.isArray(items0) && items0.length ? items0.map(x => typeof x === 'string' ? { name: x, sure: true } : x) : cleanItems(r.json.items);
  const range = cal ? cleanRange(r.json.kcal_low, r.json.kcal_high) : null;
  await S(env, `update meal_logs set items = ?, kcal_low = ?, kcal_high = ?, breakdown_at = ?, breakdown_sure = ? where id = ?`, JSON.stringify(items), range ? range.low : null, range ? range.high : null, nowISO(), ['low', 'medium', 'high'].includes(r.json.confidence) ? r.json.confidence : 'low', m.id).run();
  return out({ ...m, items: JSON.stringify(items), kcal_low: range && range.low, kcal_high: range && range.high, breakdown_sure: r.json.confidence }, cal);
}
function out(m, cal) {
  const items = (safeJson(m.items, []) || []).map(x => typeof x === 'string' ? { name: x, sure: true } : x);
  return { ok: true, id: m.id, items, sure: m.breakdown_sure || null, kcal: cal && m.kcal_low != null ? { low: m.kcal_low, high: m.kcal_high } : null };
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
  if (!on) await S(env, `update meal_logs set kcal_low = null, kcal_high = null where user_id = ?`, user.id).run();
  return { ok: true, on };
}
