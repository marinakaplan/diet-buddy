/* רענון מוצרי Open Food Facts שכבר שמורים אצלנו (נשמרים בסריקת ברקוד באפליקציה).
   לא מושכים את כל המאגר שלהם: רק מוצרים שמשתמשות סרקו. פנייה אחת לשנייה לכל היותר.
   הרצה: npm run foods:off            (מסד מקומי)
         npm run foods:off -- --remote (סביבת הבדיקות)
   אפשרויות: --days N (רק מוצרים שלא עודכנו N ימים, ברירת מחדל 30), --dry-run, --limit N */
import { opts, query, sync } from './lib.mjs';
import { mapOff, OFF_FIELDS } from '../../src/foods/map.js';

const o = opts();
const di = o.args.indexOf('--days'); const days = di >= 0 ? parseInt(o.args[di + 1], 10) : 30;
const UA = 'MILA/1.0 (nutrition refresh script; +https://mila-staging.mila-app.workers.dev)';
const since = new Date(Date.now() - days * 86400000).toISOString();
let ids = query(o, `select source_id from foods where source = 'off' and updated_at < '${since}' order by updated_at`).map(r => r.source_id);
if (o.limit) ids = ids.slice(0, o.limit);
console.log(`Open Food Facts → ${o.where}: ${ids.length} מוצרים לרענון`);
const skipped = []; const mapped = [];
for (const [i, code] of ids.entries()) {
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${OFF_FIELDS}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
    const j = r.ok ? await r.json() : null;
    const m = j && j.status === 1 ? mapOff(j.product) : null;
    if (m) mapped.push(m); else skipped.push({ id: code, reason: r.ok ? 'המוצר הוסר או שאין לו ערכים תזונתיים. נשאר אצלנו בגרסה הקודמת' : `HTTP ${r.status}` });
  } catch (e) { skipped.push({ id: code, reason: e.message }); }
  if ((i + 1) % 50 === 0) console.log(`  ${i + 1}/${ids.length}`);
  await new Promise(r => setTimeout(r, 1000));
}
sync(o, 'off', new Date().toISOString().slice(0, 10), mapped, skipped);
