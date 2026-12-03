/* מאגר המזון: חיפוש, פריט, ברקוד, חישוב לכמות.
   - מסד נפרד (env.FOODS), נתוני ייחוס בלבד. בייצור אין חיבור, אז הכול "לא זמין".
   - פתוח רק למי שהיכולת nutrition_estimates פתוחה אצלה (נעולה בייצור בקוד).
   - Open Food Facts: רק בסריקת ברקוד שלא נמצא אצלנו, ותמיד נשמר אצלנו אחרי הפעם הראשונה. */
import { err, nowISO } from '../util.js';
import { can } from '../flags.js';
import { norm, quality, gtinValid } from './norm.js';
import { CORE, OFF_FIELDS, mapOff } from './map.js';

const MISS_DAYS = 7;
export const ATTRIBUTION = {
  tzameret: { name: 'צמרת: המאגר הלאומי לנתוני תזונה, משרד הבריאות', url: 'https://data.gov.il/he/datasets/ministry-health/nutrition-database' },
  off: { name: 'Open Food Facts', text: 'Contains data from Open Food Facts, available under the Open Database License', url: 'https://world.openfoodfacts.org', license: 'https://opendatacommons.org/licenses/odbl/1-0/' },
  usda: { name: 'USDA FoodData Central', text: 'U.S. Department of Agriculture, Agricultural Research Service. FoodData Central (public domain, CC0)', url: 'https://fdc.nal.usda.gov/' },
};

/* ---------- פונקציות על המסד (נבדקות גם ישירות) ---------- */
const COLS = `id, source, source_id, source_rank, name_he, name_en, brand, barcode, per, ${CORE.join(', ')}`;
const card = (r, q) => ({ id: r.id, source: r.source, name: r.name_he || r.name_en, nameEn: r.name_he ? r.name_en : null, brand: r.brand, per: r.per, kcal: r.kcal, q: q === undefined ? undefined : q });

export async function searchFoods(db, query, limit = 20) {
  const q = norm(query).slice(0, 60); limit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
  if (!q) return [];
  const words = q.split(' ');
  const long = words.filter(w => w.length >= 3);
  let rows;
  if (long.length) {
    const match = long.slice(0, 5).map(w => `"${w}"`).join(' ');
    rows = (await db.prepare(`select ${COLS} from foods_fts join foods f on f.id = foods_fts.rowid where foods_fts match ? order by f.source_rank, length(f.name_norm) limit 400`).bind(match).all()).results || [];
    const short = words.filter(w => w.length < 3);
    if (short.length) rows = rows.filter(r => { const n = ' ' + norm([r.name_he, r.name_en, r.brand].join(' ')); return short.every(w => n.includes(' ' + w)); });
  } else {
    rows = (await db.prepare(`select ${COLS} from foods where name_norm >= ? and name_norm < ? order by source_rank, length(name_norm) limit 100`).bind(q, q + '￿').all()).results || [];
  }
  return rows
    .map(r => ({ r, s: Math.min(quality(r.name_he, q), quality(r.name_en, q), quality(r.brand, q) + 1) }))
    .sort((a, b) => a.r.source_rank - b.r.source_rank || a.s - b.s || (a.r.name_he || a.r.name_en || '').length - (b.r.name_he || b.r.name_en || '').length)
    .slice(0, limit).map(x => card(x.r));
}

export async function getFood(db, id) {
  const r = await db.prepare(`select * from foods where id = ?`).bind(parseInt(id, 10) || 0).first();
  if (!r) return null;
  const units = (await db.prepare(`select unit_name, grams from food_units where food_id = ? order by grams`).bind(r.id).all()).results || [];
  const base = r.per === '100ml' ? 'מ"ל' : 'גרם';
  let extra = null; try { extra = r.extra_nutrients ? JSON.parse(r.extra_nutrients) : null; } catch { extra = null; }
  const values = Object.fromEntries(CORE.map(k => [k, r[k]]));
  return {
    id: r.id, source: r.source, sourceId: r.source_id, name: r.name_he || r.name_en, nameHe: r.name_he, nameEn: r.name_en, brand: r.brand, barcode: r.barcode,
    per: r.per, base, values, extra, units: [{ unit_name: base, grams: 1 }, ...units], updatedAt: r.updated_at,
    attribution: { ...ATTRIBUTION[r.source], ...(r.source === 'off' ? { productUrl: `https://world.openfoodfacts.org/product/${encodeURIComponent(r.source_id)}` } : {}) },
  };
}

const round = (k, v) => v === null || v === undefined ? null : (k === 'kcal' || k === 'sodium_mg' ? Math.round(v) : Math.round(v * 10) / 10);
export async function calculateNutrition(db, foodId, amount, unit) {
  const f = await getFood(db, foodId); if (!f) throw err('NOT_FOUND', 'המזון לא נמצא', 404);
  const a = Number(amount); if (!Number.isFinite(a) || a <= 0 || a > 10000) throw err('VALIDATION', 'כמות לא תקינה');
  const u = f.units.find(x => x.unit_name === String(unit || f.base)) || (unit === 'g' || unit === 'ml' ? f.units[0] : null);
  if (!u) throw err('VALIDATION', 'יחידה לא מוכרת למזון הזה');
  const grams = a * u.grams; if (grams > 5000) throw err('VALIDATION', 'כמות גדולה מדי');
  const factor = grams / 100;
  const values = Object.fromEntries(CORE.map(k => [k, round(k, f.values[k] === null ? null : f.values[k] * factor)]));
  const extra = f.extra ? Object.fromEntries(Object.entries(f.extra).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * factor * 1000) / 1000 : v])) : null;
  return { id: f.id, amount: a, unit: u.unit_name, grams: Math.round(grams * 10) / 10, base: f.base, values, extra, missing: CORE.filter(k => f.values[k] === null) };
}

/* ---------- Open Food Facts ---------- */
/* במצב בדיקה (OFF_MODE=test) אין פנייה החוצה: מוצר בדוי אחד, בטווח ברקודים 200–299 (קודים פנימיים של חנויות, לא של יצרנים) */
const TEST_OFF = {
  '2000000000015': { code: '2000000000015', product_name: 'חטיף בדיקה מומצא', brands: 'מותג בדוי', product_quantity_unit: 'g', serving_quantity: 25, serving_quantity_unit: 'g', nutriments: { 'energy-kcal_100g': 400, proteins_100g: 10, fat_100g: 20, 'saturated-fat_100g': 5, carbohydrates_100g: 45, sugars_100g: 8, fiber_100g: 3, sodium_100g: 0.4 } },
};
export async function fetchOff(env, code) {
  if (env.OFF_MODE === 'test') return TEST_OFF[code] || null;
  const ua = `MILA/1.0 (food search; +${env.PUBLIC_URL || 'https://mila-staging.mila-app.workers.dev'})`;
  const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${OFF_FIELDS}`, { headers: { 'User-Agent': ua, Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
  if (r.status === 404) return null;
  if (!r.ok) throw err('UPSTREAM', 'לא הצלחתי לבדוק את הברקוד כרגע. אפשר לנסות שוב עוד מעט', 502);
  const j = await r.json(); return j && j.status === 1 && j.product ? j.product : null;
}

/* שמירה (או עדכון) של מוצר במסד. משמש גם את scripts/nutrition/off-refresh.mjs דרך SQL זהה */
export async function saveFood(db, { row, units }) {
  const now = nowISO();
  const cols = ['source', 'source_id', 'source_rank', 'name_he', 'name_en', 'brand', 'name_norm', 'barcode', 'per', ...CORE, 'extra_nutrients', 'src_hash'];
  const vals = cols.map(c => row[c] ?? null);
  const upd = cols.filter(c => c !== 'source' && c !== 'source_id').map(c => `${c} = excluded.${c}`).join(', ');
  await db.prepare(`insert into foods(${cols.join(', ')}, updated_at) values (${cols.map(() => '?').join(', ')}, ?)
    on conflict(source, source_id) do update set ${upd}, updated_at = excluded.updated_at where foods.src_hash is not excluded.src_hash`).bind(...vals, now).run();
  const id = (await db.prepare(`select id from foods where source = ? and source_id = ?`).bind(row.source, row.source_id).first()).id;
  await db.batch([db.prepare(`delete from food_units where food_id = ?`).bind(id), ...units.map(u => db.prepare(`insert into food_units(food_id, unit_name, grams) values (?,?,?)`).bind(id, u.unit_name, u.grams))]);
  return id;
}

export async function getFoodByBarcode(env, db, code) {
  const c = String(code || '').replace(/\D/g, '');
  if (!gtinValid(c)) throw err('VALIDATION', 'הברקוד לא נראה תקין. אפשר לבדוק את הספרות ולנסות שוב');
  const hit = await db.prepare(`select id from foods where barcode = ? order by source_rank limit 1`).bind(c).first();
  if (hit) return { from: 'db', food: await getFood(db, hit.id) };
  const since = new Date(Date.now() - MISS_DAYS * 86400000).toISOString();
  if (await db.prepare(`select 1 from barcode_misses where barcode = ? and checked_at > ?`).bind(c, since).first()) return { from: 'miss-cache', food: null };
  const mapped = mapOff(await fetchOff(env, c));
  if (!mapped) { await db.prepare(`insert into barcode_misses(barcode, checked_at) values (?, ?) on conflict(barcode) do update set checked_at = excluded.checked_at`).bind(c, nowISO()).run(); return { from: 'off', food: null }; }
  const id = await saveFood(db, mapped);
  await db.prepare(`delete from barcode_misses where barcode = ?`).bind(c).run();
  return { from: 'off', food: await getFood(db, id) };
}

/* ---------- נקודות הקצה (COACH) ---------- */
async function need(env, user) {
  if (!env.FOODS) throw err('NOT_AVAILABLE', 'מאגר המזון לא זמין כאן', 403);
  if (!(await can(env, user, 'nutrition_estimates'))) throw err('NOT_AVAILABLE', 'היכולת הזו לא זמינה כרגע', 403);
  return env.FOODS;
}
export const search = async (env, user, b = {}) => ({ items: await searchFoods(await need(env, user), String(b.q || ''), b.limit) });
export const get = async (env, user, b = {}) => { const f = await getFood(await need(env, user), b.id); if (!f) throw err('NOT_FOUND', 'המזון לא נמצא', 404); return { food: f }; };
export const barcode = async (env, user, b = {}) => getFoodByBarcode(env, await need(env, user), b.code);
export const calc = async (env, user, b = {}) => calculateNutrition(await need(env, user), b.id, b.amount, b.unit);
export const credits = () => ({ sources: ATTRIBUTION });
