/* ייבוא USDA FoodData Central: Foundation Foods + SR Legacy, מהקבצים המלאים (לא מה־API, ולכן בלי מפתח).
   הרצה: npm run foods:usda            (מסד מקומי)
         npm run foods:usda -- --remote (סביבת הבדיקות)
   אפשרויות: --dry-run, --limit N, --foundation-url URL (גרסה חדשה יותר של Foundation)
   צריך את הפקודה unzip במחשב. הקבצים נשמרים ב־scripts/nutrition/.cache (לא נכנס לגיט). */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { opts, sync, HERE } from './lib.mjs';
import { mapUsda } from './map.mjs';

const BASE = 'https://fdc.nal.usda.gov/fdc-datasets/';
const o = opts();
const fi = o.args.indexOf('--foundation-url');
// הגרסה האחרונה שפורסמה כשנכתב הסקריפט. גרסת ה־CSV של 2026-10-29 חסרה את food.csv, ולכן JSON.
const SETS = [
  { key: 'foundation', url: fi >= 0 ? o.args[fi + 1] : BASE + 'FoodData_Central_foundation_food_json_2026-10-29.zip', list: 'FoundationFoods' },
  { key: 'sr_legacy', url: BASE + 'FoodData_Central_sr_legacy_food_json_2018-04.zip', list: 'SRLegacyFoods' },
];
const CACHE = join(HERE, '.cache');

async function download(url) {
  mkdirSync(CACHE, { recursive: true });
  const name = url.split('/').pop(); const zip = join(CACHE, name); const dir = join(CACHE, name.replace(/\.zip$/, ''));
  if (!existsSync(zip)) {
    console.log(`  מוריד ${name}`);
    const r = await fetch(url, { headers: { 'User-Agent': 'MILA/1.0 (nutrition import script)' }, signal: AbortSignal.timeout(600000) });
    if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
    writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
  }
  if (!existsSync(dir)) { mkdirSync(dir); execFileSync('unzip', ['-oq', zip, '-d', dir]); }
  const f = readdirSync(dir, { recursive: true }).find(x => String(x).endsWith('.json'));
  if (!f) throw new Error(`אין קובץ JSON בתוך ${name}`);
  return { file: join(dir, String(f)), release: name.replace(/^FoodData_Central_|\.zip$/g, '') };
}

console.log(`USDA → ${o.where}`);
const skipped = []; const mapped = []; const releases = [];
for (const s of SETS) {
  const { file, release } = await download(s.url); releases.push(release);
  const list = JSON.parse(readFileSync(file, 'utf8'))[s.list];
  if (!Array.isArray(list)) throw new Error(`המבנה של ${release} השתנה: אין ${s.list}`);
  console.log(`  ${release}: ${list.length} מזונות`);
  for (const f of o.limit ? list.slice(0, o.limit) : list) { const m = mapUsda(f, skipped); if (m) mapped.push(m); }
}
sync(o, 'usda', releases.join(' + '), mapped, skipped);
