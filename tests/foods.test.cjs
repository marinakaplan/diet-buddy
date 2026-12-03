/* מאגר המזון: חיפוש בעברית, המרת יחידות, ברקוד (שמור / לא שמור).
   נתונים בדויים בלבד: שמות מזון מומצאים, וברקודים בטווח 200–299 (לא משמש מוצרים אמיתיים). Open Food Facts במצב בדיקה (OFF_MODE=test).
   הרצה: BASE_URL=http://127.0.0.1:8788 node tests/foods.test.cjs   (שרת מקומי עם --var OFF_MODE:test) */
const assert = require('assert');
const { execSync } = require('child_process');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const stamp = Date.now().toString(36);
const exec = (db, q) => JSON.parse(execSync(`npx wrangler d1 execute ${db} --local --config wrangler.local.toml --json --command ${JSON.stringify(q)}`, { cwd: __dirname + '/..', stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
const sql = (q) => exec('mila-db', q); const fsql = (q) => exec('mila-foods', q);
class Client {
  constructor() { this.cookie = ''; }
  async req(path, { method = 'GET', body } = {}) {
    const go = () => fetch(BASE + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie, origin: BASE }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    let res; try { res = await go(); } catch (e) { await new Promise(r => setTimeout(r, 800)); res = await go(); }
    const sc = res.headers.get('set-cookie'); if (sc) { const m = sc.match(/mila_session=([^;]+)/); if (m) this.cookie = `mila_session=${m[1]}`; }
    let data = null; try { data = await res.json(); } catch { }
    return { status: res.status, data };
  }
  async join(email, name) { const r = await this.req('/api/auth/test-login', { method: 'POST', body: { email, name } }); assert.strictEqual(r.status, 200); this.id = r.data.userId; await this.req('/api/profile', { method: 'POST', body: { name, ageConfirmed: true, termsAccepted: true, timezone: 'Asia/Jerusalem' } }); }
  async coach(name, body = {}) { return this.req(`/api/coach/${name}`, { method: 'POST', body }); }
  async ok(name, body) { const r = await this.coach(name, body); assert.strictEqual(r.status, 200, `${name}: ${JSON.stringify(r.data)}`); return r.data; }
}
let passed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ✓', name); } catch (e) { console.log('  ✗', name, '\n     ', e.message); process.exitCode = 1; } };
const lit = (v) => v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
const HIT = '2000000000015', MISS = '2000000000022';

(async () => {
  console.log('מילה · מאגר המזון ·', BASE);
  const N = await import('../src/foods/norm.js');
  const M = await import('../scripts/nutrition/map.mjs');

  /* ---------- יחידה: נרמול ומיפוי ---------- */
  await test('נרמול: ה׳ הידיעה, ניקוד, גרשיים, אותיות סופיות', async () => {
    assert.strictEqual(N.norm('החומוס'), N.norm('חומוס'));
    assert.strictEqual(N.norm('חוּמוּס'), 'חומוס');
    assert.strictEqual(N.norm("צ'יפס"), N.norm('צ׳יפס'));
    assert.strictEqual(N.norm('לחם מלא'), 'לחמ מלא');
    assert.strictEqual(N.norm('הל'), 'הל');            // מילה קצרה: ה׳ נשארת
    assert.strictEqual(N.norm('Crème  Fraîche'), 'creme fraiche');
  });
  await test('ברקוד: ספרת ביקורת', async () => { assert.ok(N.gtinValid(HIT)); assert.ok(N.gtinValid(MISS)); assert.ok(!N.gtinValid('2000000000016')); assert.ok(!N.gtinValid('12345')); });
  await test('מיפוי צמרת: ערך חסר נשאר null, יחידת "גרמים" לא נכנסת, יחידה לא מוכרת מדווחת', async () => {
    const sk = [];
    const m = M.mapTzameret({ Code: 999001, shmmitzrach: 'מאפה בדוי', english_name: 'Fictional pastry', food_energy: 300, protein: 6, total_fat: 12, carbohydrates: 40, total_sugars: '', total_dietary_fiber: null, sodium: 210, saturated_fat: 4, calcium: 20 },
      new Map([['300', 'כף'], ['700', 'גרמים']]), new Map([['999001', [{ mida: '300', mishkal: '12' }, { mida: '700', mishkal: '1' }, { mida: '555', mishkal: '9' }]]]), sk);
    assert.strictEqual(m.row.sugar_g, null); assert.strictEqual(m.row.fiber_g, null); assert.strictEqual(m.row.kcal, 300);
    assert.deepStrictEqual(m.units, [{ unit_name: 'כף', grams: 12 }]);
    assert.ok(sk.some(s => /555/.test(s.reason)));
    assert.deepStrictEqual(JSON.parse(m.row.extra_nutrients), { calcium: 20 });
  });
  await test('מיפוי USDA: אנרגיה לפי סדר עדיפות, בלי שם עברי, מנות', async () => {
    const sk = [];
    const m = M.mapUsda({ fdcId: 9990001, description: 'Fictional bean, raw', foodNutrients: [{ nutrient: { id: 2047, name: 'Energy (Atwater General Factors)', unitName: 'kcal' }, amount: 111 }, { nutrient: { id: 1003, name: 'Protein', unitName: 'g' }, amount: 7 }, { nutrient: { id: 1087, name: 'Calcium, Ca', unitName: 'mg' }, amount: 40 }],
      foodPortions: [{ amount: 1, measureUnit: { name: 'cup' }, modifier: 'cooked', gramWeight: 170 }, { amount: 1, measureUnit: { name: 'undetermined' }, modifier: 'serving', gramWeight: 0 }] }, sk);
    assert.strictEqual(m.row.kcal, 111); assert.strictEqual(m.row.name_he, null); assert.strictEqual(m.row.fat_g, null);
    assert.deepStrictEqual(m.units, [{ unit_name: '1 cup cooked', grams: 170 }]);
    assert.strictEqual(sk.length, 1);
  });

  /* ---------- נתונים בדויים במסד המקומי ---------- */
  const fx = [
    { source: 'usda', source_id: `fx-u-${stamp}`, name_he: null, name_en: 'Zardonit fictional spread', kcal: 250, protein_g: 8, fat_g: 15 },
    { source: 'tzameret', source_id: `fx-t1-${stamp}`, name_he: 'זרדונית ביתית בדויה', name_en: 'Zardonit fictional spread, homemade', kcal: 200, protein_g: 10, fat_g: 12.5, sat_fat_g: null, carbs_g: 14, sugar_g: null, fiber_g: 4, sodium_mg: 300 },
    { source: 'tzameret', source_id: `fx-t2-${stamp}`, name_he: 'סלט עם זרדונית בדויה', name_en: null, kcal: 120, protein_g: 3, fat_g: 9 },
  ];
  for (const f of fx) {
    const row = { name_he: null, name_en: null, brand: null, sat_fat_g: null, carbs_g: null, sugar_g: null, fiber_g: null, sodium_mg: null, ...f };
    row.name_norm = N.searchText(row);
    fsql(`insert into foods(source, source_id, source_rank, name_he, name_en, name_norm, kcal, protein_g, fat_g, sat_fat_g, carbs_g, sugar_g, fiber_g, sodium_mg, src_hash, updated_at) values (${[row.source, row.source_id, { tzameret: 0, off: 1, usda: 2 }[row.source], row.name_he, row.name_en, row.name_norm, row.kcal, row.protein_g, row.fat_g, row.sat_fat_g, row.carbs_g, row.sugar_g, row.fiber_g, row.sodium_mg, 'fixture', new Date().toISOString()].map(lit).join(', ')})`);
  }
  fsql(`insert into food_units(food_id, unit_name, grams) select id, 'כף', 15 from foods where source_id = 'fx-t1-${stamp}'`);
  fsql(`delete from foods where barcode in ('${HIT}', '${MISS}'); delete from barcode_misses where barcode in ('${HIT}', '${MISS}')`);
  const fxId = (sid) => fsql(`select id from foods where source_id = '${sid}'`)[0].id;
  const T1 = fxId(`fx-t1-${stamp}`);

  const U = new Client(), X = new Client(), ADM = new Client();
  await ADM.join(`fdadm-${stamp}@test.local`, 'מרינה'); await U.join(`fdu-${stamp}@test.local`, 'נועה'); await X.join(`fdx-${stamp}@test.local`, 'דנה');
  sql(`update users set is_admin = 1 where id in ('${ADM.id}', '${U.id}')`);
  const flag = (key, mode) => ADM.req('/api/admin/flag', { method: 'POST', body: { key, mode } });

  try {
    await test('סגור כשהיכולת כבויה, ולמי שאין לה אותה', async () => {
      assert.strictEqual((await flag('nutrition_estimates', 'off')).status, 200);
      assert.strictEqual((await U.coach('foodSearch', { q: 'זרדונית' })).status, 403);
      assert.strictEqual((await flag('nutrition_estimates', 'admins')).status, 200);
      assert.strictEqual((await X.coach('foodSearch', { q: 'זרדונית' })).status, 403);
      assert.strictEqual((await U.coach('foodSearch', { q: 'זרדונית' })).status, 200);
    });
    await test('חיפוש עברית: עם ה׳ הידיעה ובלעדיה, ועם ניקוד', async () => {
      for (const q of ['זרדונית', 'הזרדונית', 'זַרְדוֹנִית']) {
        const r = await U.ok('foodSearch', { q });
        const mine = r.items.filter(i => /בדויה|fictional/i.test(i.name + ' ' + (i.nameEn || '')));
        assert.ok(mine.length >= 2, `${q}: ${JSON.stringify(r.items)}`);
        assert.strictEqual(mine[0].id, T1, `${q}: שם שמתחיל במילה קודם`);
        assert.ok(mine.every(i => i.source === 'tzameret'), `${q}: ל־USDA אין שמות בעברית`);
      }
    });
    await test('חיפוש באנגלית: צמרת לפני USDA; שתי אותיות ורווחים לא נופלים', async () => {
      const en = (await U.ok('foodSearch', { q: 'zardonit' })).items.filter(i => /fictional|בדויה/i.test(i.name + ' ' + (i.nameEn || '')));
      assert.strictEqual(en[0].id, T1, 'צמרת לפני USDA'); assert.strictEqual(en[en.length - 1].source, 'usda');
      const two = await U.ok('foodSearch', { q: 'זר' }); assert.ok(Array.isArray(two.items));
      assert.deepStrictEqual((await U.ok('foodSearch', { q: '  ' })).items, []);
    });
    await test('פריט: ערכים ל־100 גרם, null נשאר null, יחידות כולל גרם, קרדיט למקור', async () => {
      const { food } = await U.ok('foodGet', { id: T1 });
      assert.strictEqual(food.values.kcal, 200); assert.strictEqual(food.values.sugar_g, null);
      assert.deepStrictEqual(food.units.map(u => u.unit_name), ['גרם', 'כף']);
      assert.ok(/צמרת/.test(food.attribution.name));
    });
    await test('המרת יחידות: 2 כפות = 30 גרם, הכול בקנה מידה, חסר נשאר חסר', async () => {
      const c = await U.ok('foodCalc', { id: T1, amount: 2, unit: 'כף' });
      assert.strictEqual(c.grams, 30); assert.strictEqual(c.values.kcal, 60); assert.strictEqual(c.values.protein_g, 3); assert.strictEqual(c.values.fat_g, 3.8);
      assert.strictEqual(c.values.sodium_mg, 90); assert.strictEqual(c.values.sugar_g, null); assert.ok(c.missing.includes('sugar_g'));
      const g = await U.ok('foodCalc', { id: T1, amount: 150, unit: 'גרם' }); assert.strictEqual(g.values.kcal, 300);
      assert.strictEqual((await U.coach('foodCalc', { id: T1, amount: 1, unit: 'כוס' })).status, 400);
      assert.strictEqual((await U.coach('foodCalc', { id: T1, amount: -1, unit: 'כף' })).status, 400);
      assert.strictEqual((await U.coach('foodCalc', { id: T1, amount: 999, unit: 'כף' })).status, 400);
    });
    await test('ברקוד לא שמור: נשלף מ־Open Food Facts ונשמר; בפעם השנייה מהמסד', async () => {
      const a = await U.ok('foodBarcode', { code: HIT });
      assert.strictEqual(a.from, 'off'); assert.strictEqual(a.food.name, 'חטיף בדיקה מומצא'); assert.strictEqual(a.food.values.sodium_mg, 400);
      assert.ok(a.food.attribution.text.includes('Open Database License') && a.food.attribution.productUrl.includes(HIT));
      assert.ok(a.food.units.some(u => u.unit_name === 'מנה (לפי האריזה)' && u.grams === 25));
      const b = await U.ok('foodBarcode', { code: HIT }); assert.strictEqual(b.from, 'db'); assert.strictEqual(b.food.id, a.food.id);
      assert.ok((await U.ok('foodSearch', { q: 'חטיף בדיקה מומצא' })).items.some(i => i.id === a.food.id), 'מוצר שנשמר נמצא גם בחיפוש');
    });
    await test('ברקוד שלא קיים: נבדק פעם אחת ונשמר כ"לא נמצא" לשבוע', async () => {
      const a = await U.ok('foodBarcode', { code: MISS }); assert.strictEqual(a.from, 'off'); assert.strictEqual(a.food, null);
      const b = await U.ok('foodBarcode', { code: MISS }); assert.strictEqual(b.from, 'miss-cache');
      assert.strictEqual((await U.coach('foodBarcode', { code: '2000000000016' })).status, 400);
    });
    await test('קרדיטים למקורות', async () => { const c = await U.ok('foodCredits'); assert.ok(c.sources.off.text.includes('Open Food Facts') && c.sources.usda.url.includes('fdc.nal.usda.gov')); });
  } finally {
    fsql(`delete from foods where source_id like 'fx-%-${stamp}' or barcode in ('${HIT}', '${MISS}'); delete from barcode_misses where barcode in ('${HIT}', '${MISS}')`);
    for (const C of [ADM, U, X]) await C.req('/api/action/deleteAccount', { method: 'POST', body: {} });
  }
  console.log(`\n${passed} עברו`);
})();
