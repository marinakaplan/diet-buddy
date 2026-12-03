/* חיבור ארוחה מהיומן או מהשיחה למאגר המזון (צמרת, ואם אין: USDA).
   - Claude מפרק לרכיבים ולכמויות שנאמרו. השרת מחפש מועמדים במאגר, Claude בוחר מתוכם, והמספרים מחושבים מהמאגר בלבד.
   - כמות שלא נאמרה לא מנוחשת: נשאלת שאלה עם אפשרויות מתוך יחידות המידה של המזון במאגר.
   - רק למי שהפעילה הערכת קלוריות ומותר לה (calorieOk). אחרת אין חיפוש, אין שאלות כמות ואין מספרים.
   - המספרים מוצגים רק על כרטיס הארוחה. בשיחה אין מספרים (מסנן הפלט נשאר), ואין סכום יומי. */
import { complete } from '../ai/gateway.js';
import { searchFoods, getFood, calculateNutrition } from '../foods/foods.js';

export const NUTR_KEYS = ['amount', 'unit', 'est', 'food', 'grams', 'v', 'ask', 'asked', 'skip', 'nf', 'm', 'q', 'qe'];
const SHOW = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sugar_g', 'sat_fat_g', 'sodium_mg'];
const MAX_ASK_CHAT = 3;

export const matchSchema = { type: 'object', additionalProperties: false, required: ['matches'], properties: {
  matches: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['i', 'food_id', 'amount', 'unit'], properties: {
    i: { type: 'integer' }, food_id: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
    amount: { anyOf: [{ type: 'number' }, { type: 'null' }] }, unit: { anyOf: [{ type: 'string' }, { type: 'null' }] } } } } } };

/* ---------- ניסוח כמויות בעברית ---------- */
const PLURAL = { 'כף': 'כפות', 'כפית': 'כפיות', 'כוס': 'כוסות', 'יחידה': 'יחידות', 'פרוסה': 'פרוסות', 'גביע': 'גביעים', 'מנה': 'מנות', 'קופסה': 'קופסאות', 'פחית': 'פחיות', 'בקבוק': 'בקבוקים', 'אריזה': 'אריזות', 'שקית': 'שקיות', 'ספל': 'ספלים', 'קערית': 'קעריות', 'צלחת': 'צלחות', 'משולש': 'משולשים', 'פלח': 'פלחים', 'חבילה': 'חבילות', 'חפיסה': 'חפיסות', 'מצקת': 'מצקות' };
const ADJ = { 'בינונית': 'בינוניות', 'קטנה': 'קטנות', 'גדולה': 'גדולות', 'דקה': 'דקות', 'עבה': 'עבות', 'אישית': 'אישיות', 'קטן': 'קטנים', 'גדול': 'גדולים', 'בינוני': 'בינוניים', 'שטוחה': 'שטוחות', 'גדושה': 'גדושות' };
const plural = (u) => u.split(' ').map((w, i) => i === 0 ? (PLURAL[w] || w) : (ADJ[w] || w)).join(' ');
export function qty(a, u) {
  if (a == null || !u) return '';
  if (u === 'גרם' || u === 'מ"ל') return `${Math.round(a)} ${u}`;
  if (a === 0.5) return `חצי ${u}`;
  if (a === 1) return `1 ${u}`;
  if (a === 1.5) return `1.5 ${plural(u)}`;
  return `${Math.round(a * 10) / 10} ${plural(u)}`;
}

/* ---------- אפשרויות לשאלת כמות: רק מיחידות המידה של המזון במאגר ---------- */
const UNIT_ORDER = ['יחידה', 'יחידה בינונית', 'פרוסה', 'פרוסה בינונית', 'כף', 'כפית', 'כוס', 'גביע', 'מנה בינונית', 'מנה', 'קופסה', 'פחית', 'אריזה אישית', 'בקבוק קטן', 'שקית', 'משולש', 'אריזה'];
export function askOptions(food) {
  const units = (food.units || []).filter(u => u.unit_name !== 'קילוגרם' && u.unit_name !== food.base && u.grams > 0);
  const portions = ['מנה קטנה', 'מנה בינונית', 'מנה גדולה'].map(n => units.find(u => u.unit_name === n)).filter(Boolean);
  if (portions.length >= 2) return portions.map(u => ({ a: 1, u: u.unit_name, l: u.unit_name }));
  const u = UNIT_ORDER.map(n => units.find(x => x.unit_name === n)).find(Boolean) || units[0];
  if (!u) return [50, 100, 200].map(a => ({ a, u: food.base, l: qty(a, food.base) }));
  const amounts = /^(כף|כפית)/.test(u.unit_name) ? [1, 2, 3] : [0.5, 1, 2];
  return amounts.map(a => ({ a, u: u.unit_name, l: qty(a, u.unit_name) }));
}

/* ---------- חיפוש מועמדים ---------- */
async function candidates(db, it) {
  const seen = new Map();
  const add = (rows) => { for (const r of rows) if (!seen.has(r.id) && seen.size < 12) seen.set(r.id, r); };
  add(await searchFoods(db, it.q || it.name, 10));
  if (it.q && it.q !== it.name) add(await searchFoods(db, it.name, 8));
  let list = [...seen.values()];
  const he = list.filter(r => r.source !== 'usda');
  if (he.length) list = he;
  else if (it.qe) { list = (await searchFoods(db, it.qe, 8)); }
  if (!list.length) return [];
  const ids = list.map(r => r.id);
  const units = (await db.prepare(`select food_id, unit_name, grams from food_units where food_id in (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results || [];
  return list.map(r => ({ id: r.id, name: r.name, brand: r.brand || undefined, per: r.per, units: units.filter(u => u.food_id === r.id && u.unit_name !== 'קילוגרם').map(u => u.unit_name) }));
}

function validAmount(a, u, base) {
  const n = Number(a); if (!Number.isFinite(n) || n <= 0) return null;
  if (u === base) return n <= 2000 ? n : null;
  return n <= 20 ? Math.round(n * 4) / 4 : null;
}

async function compute(db, it, food) {
  try {
    const c = await calculateNutrition(db, food.id, it.amount, it.unit);
    it.grams = c.grams; it.v = Object.fromEntries(SHOW.map(k => [k, c.values[k]])); delete it.ask;
  } catch { delete it.v; delete it.grams; it.ask = askOptions(food); }
}

/* פריטים ← מאגר. items: [{name, sure, q, qe, amount, unit, est}] */
export async function enrich(env, user, items, { routes, perUser, description }) {
  const db = env.FOODS; if (!db || !items.length) return items;
  const cands = [];
  for (const it of items.slice(0, 10)) cands.push(await candidates(db, it));
  const ask = items.slice(0, 10).map((it, i) => ({ i, name: it.name, said: it.amount != null && it.unit ? `${it.amount} ${it.unit}` : null, candidates: cands[i] }));
  let matches = [];
  if (ask.some(x => x.candidates.length)) {
    const system = ['את מתאימה רכיבי ארוחה ישראלית ביתית לשורות במאגר הלאומי לנתוני תזונה. ענייני, בלי שיפוט.',
      'food_id: רק מתוך candidates של אותו רכיב. המועמד שהכי מתאים למנה ביתית רגילה: מצב האכילה (מבושל, אפוי, טרי), בלי מותג אלא אם נאמר מותג. אם אף מועמד לא מתאים באמת: null.',
      'amount ו-unit: רק אם יש said. המירי את מה שנאמר לאחת מ-units של המזון שבחרת, בלי לשנות את הכמות ("2 כפות" → 2, "כף"; "חצי קופסה" → 0.5, "קופסה"). אם נאמר בגרמים: unit "גרם". אם אין said או שאין יחידה מקבילה: null ו-null. לא מנחשות כמות.',
      'החזירי JSON בלבד.'].join('\n');
    const r = await complete(env, { task: 'food_match', external: true, routes, system, messages: [{ role: 'user', content: JSON.stringify({ meal: description, items: ask }) }], userId: user.id, perUser, maxTokens: 600, schema: matchSchema });
    if (r.ok && r.json && Array.isArray(r.json.matches)) matches = r.json.matches;
  }
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const it = { ...items[i], m: 1 }; delete it.food; delete it.v; delete it.grams; delete it.ask; delete it.nf;
    const mt = matches.find(x => x && x.i === i);
    const pick = mt && mt.food_id != null && (cands[i] || []).some(c => c.id === mt.food_id) ? mt.food_id : null;
    if (!pick) { it.nf = 1; out.push(it); continue; }
    const food = await getFood(db, pick); if (!food) { it.nf = 1; out.push(it); continue; }
    it.food = { id: food.id, name: food.name, source: food.source };
    const unit = mt.unit && food.units.some(u => u.unit_name === mt.unit) ? mt.unit : null;
    const amount = unit ? validAmount(mt.amount, unit, food.base) : null;
    if (amount != null && unit) { it.amount = amount; it.unit = unit; it.est = it.est || 'said'; await compute(db, it, food); }
    else { delete it.amount; delete it.unit; if (it.est !== 'photo') delete it.est; it.ask = askOptions(food); }
    out.push(it);
  }
  return out;
}

/* תשובה לשאלת כמות, תיקון כמות או החלפת מזון. מחזיר את הפריטים המעודכנים */
export async function applyAnswer(env, items, i, b) {
  const db = env.FOODS; const it = items[i]; if (!db || !it) return null;
  if (b.skip) { it.skip = 1; delete it.ask; delete it.v; delete it.grams; return items; }
  const foodId = b.foodId != null ? parseInt(b.foodId, 10) : it.food && it.food.id; if (!foodId) return null;
  const food = await getFood(db, foodId); if (!food) return null;
  let a = b.amount, u = b.unit;
  if (b.opt != null && it.ask && it.ask[b.opt]) { a = it.ask[b.opt].a; u = it.ask[b.opt].u; }
  if (b.foodId != null) { it.food = { id: food.id, name: food.name, source: food.source }; delete it.nf; }
  if (u == null && a == null) { delete it.v; delete it.grams; delete it.amount; delete it.unit; it.ask = askOptions(food); delete it.skip; return items; }
  if (!food.units.some(x => x.unit_name === u)) return null;
  const n = validAmount(a, u, food.base); if (n == null) return null;
  it.amount = n; it.unit = u; it.est = 'her'; delete it.skip;
  await compute(db, it, food);
  return items;
}

/* סכום לארוחה אחת (לא ליום): טווח קלוריות מהמאגר, ומה חסר */
export function totals(items) {
  const done = items.filter(x => x.v && x.v.kcal != null);
  const partial = items.filter(x => !(x.v && x.v.kcal != null)).map(x => x.name);
  if (!done.length) return { kcal: null, partial };
  const sum = (k) => { const vals = done.map(x => x.v[k]).filter(v => v != null); return vals.length ? Math.round(vals.reduce((s, v) => s + v, 0) * 10) / 10 : null; };
  return { kcal: Math.round(sum('kcal')), protein_g: sum('protein_g'), carbs_g: sum('carbs_g'), fat_g: sum('fat_g'), partial, photo: done.some(x => x.est === 'photo') };
}

/* יש רכיב שעוד מחכה לתשובה על כמות (לא ענתה ולא דילגה) */
export const pendingAny = (items) => (items || []).some(x => x && x.ask && !x.v && !x.skip);
/* מה שנחשף ללקוח: בלי קלוריות → רק שם ו"בטוח" */
export function viewItems(items, cal) {
  return (items || []).map(x => typeof x === 'string' ? { name: x, sure: true } : x).map(x => cal ? {
    name: x.name, sure: x.sure !== false, amount: x.amount ?? null, unit: x.unit || null, qty: qty(x.amount, x.unit), est: x.est || null,
    food: x.food || null, v: x.v || null, ask: !x.v && !x.skip && x.ask ? x.ask.map(o => o.l) : null, skip: !!x.skip, notFound: !!x.nf,
  } : { name: x.name, sure: x.sure !== false });
}
export const strip = (items) => (items || []).map(x => typeof x === 'string' ? { name: x, sure: true } : Object.fromEntries(Object.entries(x).filter(([k]) => !NUTR_KEYS.includes(k))));

/* השאלה הבאה בשיחה: הרכיב הבא שעוד חסרה לו כמות, לפי סדר הארוחה. עד 3 שאלות לארוחה */
export function nextAsk(items) {
  if (items.filter(x => x.asked).length >= MAX_ASK_CHAT) return null;
  const open = items.map((x, i) => ({ x, i })).filter(({ x }) => x.ask && !x.v && !x.skip && !x.asked);
  return open.length ? open[0].i : null;
}
export function askText(it) { return `${it.name}: כמה בערך?`; }
export function askQuick(mealId, it, i) { return [...it.ask.map((o, k) => ({ label: o.l, value: `amt:${mealId}:${i}:${k}` })), { label: 'לא בטוחה', value: `amt:${mealId}:${i}:x` }]; }
