/* המרה ממקור לשורת foods. אין השלמות: ערך חסר נשאר null. */
import { searchText, hash } from './norm.js';

export const CORE = ['kcal', 'protein_g', 'fat_g', 'sat_fat_g', 'carbs_g', 'sugar_g', 'fiber_g', 'sodium_mg'];
export const RANK = { tzameret: 0, off: 1, usda: 2 };

export const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const clean = (s, max = 200) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t ? t.slice(0, max) : null; };

/* שורה מוכנה לכתיבה: name_norm, src_hash. units: [{unit_name, grams}] */
export function finish(row, units = []) {
  const r = { ...row, name_he: clean(row.name_he), name_en: clean(row.name_en), brand: clean(row.brand, 80), source_rank: RANK[row.source], per: row.per || '100g' };
  r.name_norm = searchText(r);
  const seen = new Set(); const u = [];
  for (const x of units) {
    const name = clean(x.unit_name, 80); const g = num(x.grams);
    if (!name || !g || g <= 0 || seen.has(name)) continue;
    seen.add(name); u.push({ unit_name: name, grams: Math.round(g * 100) / 100 });
  }
  r.extra_nutrients = r.extra && Object.keys(r.extra).length ? JSON.stringify(r.extra) : null; delete r.extra;
  r.src_hash = hash([r.name_he, r.name_en, r.brand, r.barcode || null, r.per, ...CORE.map(k => r[k] ?? null), r.extra_nutrients, u]);
  return { row: r, units: u };
}

/* ---------- Open Food Facts ---------- */
export const OFF_FIELDS = 'code,product_name,product_name_he,product_name_en,brands,nutriments,serving_quantity,serving_quantity_unit,product_quantity_unit,last_modified_t';
const HE = /[א-ת]/;
const OFF_CORE = { kcal: 'energy-kcal', protein_g: 'proteins', fat_g: 'fat', sat_fat_g: 'saturated-fat', carbs_g: 'carbohydrates', sugar_g: 'sugars', fiber_g: 'fiber' };

/* מחזיר null כשאין שם או כשאין אף ערך תזונתי מרכזי (אז לא שומרים) */
export function mapOff(p) {
  if (!p || !p.code) return null;
  const n = p.nutriments || {};
  const v = (k) => num(n[k + '_100g']);
  const name = clean(p.product_name);
  const name_he = clean(p.product_name_he) || (name && HE.test(name) ? name : null);
  const name_en = clean(p.product_name_en) || (name && !HE.test(name) ? name : null);
  if (!name_he && !name_en) return null;
  const per = String(p.product_quantity_unit || '').toLowerCase() === 'ml' ? '100ml' : '100g';
  const row = { source: 'off', source_id: String(p.code), barcode: String(p.code), name_he, name_en, brand: clean(String(p.brands || '').split(',')[0]), per };
  for (const [k, ok] of Object.entries(OFF_CORE)) row[k] = v(ok);
  const sod = v('sodium'); row.sodium_mg = sod === null ? null : Math.round(sod * 100000) / 100;   // Open Food Facts שומרים נתרן בגרם
  if (CORE.every(k => row[k] === null)) return null;
  const skip = new Set([...Object.values(OFF_CORE), 'sodium', 'energy', 'nova-group', 'nutrition-score-fr', 'nutrition-score-uk']);
  const extra = {};
  for (const [k, val] of Object.entries(n)) {
    if (!k.endsWith('_100g')) continue;
    const base = k.slice(0, -5); if (skip.has(base) || /estimate|fruits-vegetables/.test(base)) continue;
    const x = num(val); if (x !== null) extra[base + (base === 'energy-kj' ? '_kj' : '_g')] = x;
    if (Object.keys(extra).length >= 40) break;
  }
  row.extra = extra;
  const sq = num(p.serving_quantity); const su = String(p.serving_quantity_unit || (per === '100ml' ? 'ml' : 'g')).toLowerCase();
  const units = sq && sq > 0 && ((per === '100g' && su === 'g') || (per === '100ml' && su === 'ml')) ? [{ unit_name: 'מנה (לפי האריזה)', grams: sq }] : [];
  return finish(row, units);
}
