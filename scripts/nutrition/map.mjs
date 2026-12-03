/* מיפוי צמרת ו־USDA לשורות foods. פונקציות טהורות (נבדקות ב־tests/foods.test.cjs). */
import { finish, num, CORE } from '../../src/foods/map.js';

/* ---------- צמרת (data.gov.il) ---------- */
const TZ_CORE = { kcal: 'food_energy', protein_g: 'protein', fat_g: 'total_fat', sat_fat_g: 'saturated_fat', carbs_g: 'carbohydrates', sugar_g: 'total_sugars', fiber_g: 'total_dietary_fiber', sodium_mg: 'sodium' };
const TZ_META = new Set(['_id', 'Code', 'smlmitzrach', 'shmmitzrach', 'makor', 'edible', 'psolet', 'ahuz_ibud_nozlim', 'tarich_ptiha', 'tarich_idkun', 'english_name', ...Object.values(TZ_CORE)]);
const GRAM_UNITS = new Set(['700']);   // "גרמים": כפילות של יחידת הבסיס

/* unitNames: Map(קוד יחידה → שם), weights: Map(קוד מזון → [{mida, mishkal}]) */
export function mapTzameret(r, unitNames, weights, skipped) {
  const id = r.Code === null || r.Code === undefined ? null : String(Math.trunc(Number(r.Code)));
  const name = String(r.shmmitzrach || '').trim();
  if (!id || !name) { skipped.push({ id, reason: 'אין קוד או שם' }); return null; }
  const row = { source: 'tzameret', source_id: id, name_he: name, name_en: r.english_name, barcode: null, per: '100g' };
  for (const [k, f] of Object.entries(TZ_CORE)) row[k] = num(r[f]);
  if (CORE.every(k => row[k] === null)) { skipped.push({ id, name, reason: 'אין אף ערך תזונתי מרכזי' }); return null; }
  const extra = {};
  for (const [k, v] of Object.entries(r)) { if (TZ_META.has(k)) continue; const x = num(v); if (x !== null) extra[k] = x; }
  row.extra = extra;
  const units = [];
  for (const w of weights.get(id) || []) {
    if (GRAM_UNITS.has(w.mida)) continue;
    const un = unitNames.get(w.mida);
    if (!un) { skipped.push({ id, name, reason: `יחידת מידה לא מוכרת: ${w.mida}`, unitOnly: true }); continue; }
    if (!(num(w.mishkal) > 0)) { skipped.push({ id, name, reason: `משקל לא תקין ליחידה ${un}`, unitOnly: true }); continue; }
    units.push({ unit_name: un, grams: num(w.mishkal) });
  }
  return finish(row, units);
}

/* ---------- USDA FoodData Central (Foundation + SR Legacy, JSON) ---------- */
const pick = (byId, ids) => { for (const i of ids) if (byId.has(i)) return byId.get(i); return null; };
export function mapUsda(f, skipped) {
  const id = f && f.fdcId ? String(f.fdcId) : null; const name = String((f && f.description) || '').trim();
  if (!id || !name) { skipped.push({ id, reason: 'אין מזהה או שם' }); return null; }
  const byId = new Map(); const extra = {};
  for (const n of f.foodNutrients || []) {
    const nu = n.nutrient || {}; const amt = num(n.amount);
    if (!nu.id || amt === null) continue;
    if (nu.id === 1008 || nu.id === 2047 || nu.id === 2048) { if (String(nu.unitName).toLowerCase() !== 'kcal') continue; }
    if (!byId.has(nu.id)) byId.set(nu.id, amt);
    extra[`${nu.name} (${nu.unitName})`] = amt;
  }
  const row = {
    source: 'usda', source_id: id, name_he: null, name_en: name, barcode: null, per: '100g',
    kcal: pick(byId, [1008, 2048, 2047]), protein_g: pick(byId, [1003]), fat_g: pick(byId, [1004]), sat_fat_g: pick(byId, [1258]),
    carbs_g: pick(byId, [1005, 1050]), sugar_g: pick(byId, [2000, 1063]), fiber_g: pick(byId, [1079]), sodium_mg: pick(byId, [1093]),
  };
  if (CORE.every(k => row[k] === null)) { skipped.push({ id, name, reason: 'אין אף ערך תזונתי מרכזי' }); return null; }
  for (const k of Object.keys(extra)) if (/^Energy|^Protein \(|^Total lipid|^Fatty acids, total saturated|^Carbohydrate, by|^Sugars, [Tt]otal|^Fiber, total dietary|^Sodium, Na/.test(k)) delete extra[k];
  row.extra = extra;
  const units = [];
  for (const p of f.foodPortions || []) {
    const mu = p.measureUnit && p.measureUnit.name && p.measureUnit.name !== 'undetermined' ? p.measureUnit.name : '';
    const amount = num(p.amount ?? p.value);
    const label = (p.portionDescription && p.portionDescription !== 'Quantity not specified') ? p.portionDescription
      : [amount !== null ? amount : '', mu, p.modifier || ''].filter(x => x !== '').join(' ').replace(/\s+,/g, ',').trim();
    if (!label || !(num(p.gramWeight) > 0)) { skipped.push({ id, name, reason: 'מנה בלי שם או בלי משקל', unitOnly: true }); continue; }
    units.push({ unit_name: label, grams: num(p.gramWeight) });
  }
  return finish(row, units);
}
