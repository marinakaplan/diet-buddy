/* ייבוא צמרת (משרד הבריאות, data.gov.il) דרך ה־API של CKAN.
   הרצה: npm run foods:tzameret            (מסד מקומי)
         npm run foods:tzameret -- --remote (סביבת הבדיקות)
   אפשרויות: --dry-run (רק סופר, לא כותב), --limit N (רק N מזונות ראשונים, לבדיקה) */
import { opts, sync } from './lib.mjs';
import { mapTzameret } from './map.mjs';

const API = 'https://data.gov.il/api/3/action';
const DATASET = 'nutrition-database';
const RES = { foods: 'c3cb0630-0650-46c1-a068-82d575c094b2', units: '98fb46fe-e8de-4067-94d2-b0a8ea4269da', weights: '755d28c0-75f7-40e1-9c8c-ecdd106f9b2d' };
const UA = 'MILA/1.0 (nutrition import script)';

async function getJson(url) {
  for (let t = 1; ; t++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); const j = await r.json(); if (!j.success) throw new Error('CKAN success=false'); return j.result; }
    catch (e) { if (t >= 4) throw e; console.warn(`  ניסיון ${t} נכשל (${e.message}), עוד רגע שוב`); await new Promise(r => setTimeout(r, 2000 * t)); }
  }
}
async function all(resource) {
  const out = []; const page = 5000;
  for (let off = 0; ; off += page) {
    const r = await getJson(`${API}/datastore_search?resource_id=${resource}&limit=${page}&offset=${off}`);
    out.push(...r.records); if (out.length >= r.total || !r.records.length) return out;
  }
}

const o = opts();
console.log(`צמרת → ${o.where}`);
const pkg = await getJson(`${API}/package_show?id=${DATASET}`);
const res = pkg.resources.find(r => r.id === RES.foods);
const release = (res && (res.last_modified || res.metadata_modified)) || pkg.metadata_modified;
const [foods, units, weights] = [await all(RES.foods), await all(RES.units), await all(RES.weights)];
console.log(`  מהמקור: ${foods.length} מזונות, ${units.length} יחידות מידה, ${weights.length} משקלים`);
const unitNames = new Map(units.map(u => [String(u.smlmida).trim(), String(u.shmmida).replace(/\s+/g, ' ').trim()]));
const byFood = new Map();
for (const w of weights) { const k = String(w.mmitzrach).trim(); if (!byFood.has(k)) byFood.set(k, []); byFood.get(k).push({ mida: String(w.mida).trim(), mishkal: w.mishkal }); }
const skipped = []; const mapped = [];
for (const r of o.limit ? foods.slice(0, o.limit) : foods) { const m = mapTzameret(r, unitNames, byFood, skipped); if (m) mapped.push(m); }
const known = new Set(foods.map(r => String(Math.trunc(Number(r.Code)))));
const orphan = [...byFood.keys()].filter(k => !known.has(k));
if (orphan.length) skipped.push({ reason: `משקלים למזונות שלא קיימים ברשימה: ${orphan.length}`, ids: orphan.slice(0, 50), unitOnly: true });
sync(o, 'tzameret', release, mapped, skipped);
