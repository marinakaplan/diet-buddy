/* ארוחה ← מאגר המזון: כמויות שנאמרו, שאלת כמות כשחסר, חישוב מהמאגר, תיקון והחלפת מזון, שאלות בשיחה בלי מספרים, כמויות מתמונה.
   נתונים בדויים בלבד: שמות מזון מומצאים ("זרדונית בדויה", "פלפלון בדוי", "שקדונה בדויה") ומשתמשות בדיקה. ספק AI לבדיקות, בלי מודל אמיתי.
   הרצה: BASE_URL=http://127.0.0.1:8788 node tests/mealdb.test.cjs   (שרת מקומי עם --var AI_PROVIDER:test) */
const assert = require('assert');
const { execSync } = require('child_process');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const stamp = Date.now().toString(36);
const exec = (db, q) => JSON.parse(execSync(`npx wrangler d1 execute ${db} --local --config wrangler.local.toml --json --command ${JSON.stringify(q)}`, { cwd: __dirname + '/..', stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
const sql = (q) => exec('mila-db', q); const fsql = (q) => exec('mila-foods', q);
const lit = (v) => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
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
  async st() { const r = await this.req('/api/coach/state'); assert.strictEqual(r.status, 200, JSON.stringify(r.data)); return r.data; }
}
let passed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ✓', name); } catch (e) { console.log('  ✗', name, '\n     ', e.message); process.exitCode = 1; } };

(async () => {
  console.log('מילה · ארוחה ← מאגר המזון ·', BASE);
  const M = await import('../src/coach/mealnutr.js'); const N = await import('../src/foods/norm.js');

  await test('ניסוח כמויות ואפשרויות לשאלה: רק מיחידות המזון במאגר, בלי קילוגרם', async () => {
    assert.strictEqual(M.qty(2, 'כף'), '2 כפות'); assert.strictEqual(M.qty(0.5, 'פרוסה בינונית'), 'חצי פרוסה בינונית'); assert.strictEqual(M.qty(2, 'יחידה קטנה'), '2 יחידות קטנות'); assert.strictEqual(M.qty(120, 'גרם'), '120 גרם');
    const base = { base: 'גרם', units: [{ unit_name: 'גרם', grams: 1 }, { unit_name: 'קילוגרם', grams: 1000 }] };
    assert.deepStrictEqual(M.askOptions({ ...base, units: [...base.units, { unit_name: 'כף', grams: 15 }] }).map(o => o.l), ['1 כף', '2 כפות', '3 כפות']);
    assert.deepStrictEqual(M.askOptions({ ...base, units: [...base.units, { unit_name: 'מנה קטנה', grams: 100 }, { unit_name: 'מנה בינונית', grams: 200 }] }).map(o => o.l), ['מנה קטנה', 'מנה בינונית']);
    assert.deepStrictEqual(M.askOptions(base).map(o => o.u), ['גרם', 'גרם', 'גרם'], 'אין יחידות: שואלות בגרמים, לא מנחשות');
  });
  await test('סכום לארוחה וחשיפה: בלי קלוריות מופעלות — רק שם ו"בטוח"', async () => {
    const items = [{ name: 'א', v: { kcal: 100, protein_g: 5 } }, { name: 'ב', skip: 1 }, { name: 'ג', v: { kcal: 50, protein_g: null } }];
    const t = M.totals(items); assert.strictEqual(t.kcal, 150); assert.strictEqual(t.protein_g, 5); assert.deepStrictEqual(t.partial, ['ב']);
    assert.deepStrictEqual(M.viewItems([{ name: 'א', sure: true, food: { id: 1 }, v: { kcal: 1 }, amount: 2, unit: 'כף' }], false), [{ name: 'א', sure: true }]);
    assert.deepStrictEqual(M.strip([{ name: 'א', sure: true, food: {}, v: {}, ask: [], amount: 1, unit: 'כף', m: 1 }]), [{ name: 'א', sure: true }]);
  });

  /* ---------- נתונים בדויים במסד המזון המקומי ---------- */
  const fx = [
    { sid: 'z', name_he: 'זרדונית בדויה', kcal: 100, protein_g: 5, carbs_g: 10, fat_g: 4, units: [['מנה קטנה', 150], ['מנה בינונית', 250], ['מנה גדולה', 350]] },
    { sid: 'p', name_he: 'פלפלון בדוי', kcal: 250, protein_g: 8, carbs_g: 48, fat_g: 2, units: [['פרוסה', 30]] },
    { sid: 's', name_he: 'שקדונה בדויה', kcal: 600, protein_g: 17, carbs_g: 10, fat_g: 54, units: [['כף', 15]] },
  ];
  for (const f of fx) {
    const row = { source: 'tzameret', source_id: `fx-${f.sid}-${stamp}`, name_he: f.name_he, name_en: null, brand: null };
    fsql(`insert into foods(source, source_id, source_rank, name_he, name_norm, kcal, protein_g, fat_g, carbs_g, src_hash, updated_at) values (${['tzameret', row.source_id, 0, f.name_he, N.searchText(row), f.kcal, f.protein_g, f.fat_g, f.carbs_g, 'fixture', new Date().toISOString()].map(lit).join(', ')})`);
    for (const [u, g] of f.units) fsql(`insert into food_units(food_id, unit_name, grams) select id, ${lit(u)}, ${g} from foods where source_id = '${row.source_id}'`);
  }
  const fxId = (sid) => fsql(`select id from foods where source_id = 'fx-${sid}-${stamp}'`)[0].id;

  const ADM = new Client(), U = new Client();
  try {
    await ADM.join(`mdb-a-${stamp}@test.local`, 'בודקת'); await U.join(`mdb-u-${stamp}@test.local`, 'נועה');
    sql(`update users set is_admin = 1 where id = '${ADM.id}'`);
    const flag = (key, mode) => ADM.req('/api/admin/flag', { method: 'POST', body: { key, mode } });
    for (const [k, m] of [['coach', 'all'], ['nutrition_log', 'beta'], ['nutrition_plan', 'admins'], ['ai_external', 'admins'], ['coach_ai', 'beta'], ['nutrition_estimates', 'admins']]) assert.strictEqual((await flag(k, m)).status, 200, k);
    await ADM.req('/api/admin/beta', { method: 'POST', body: { userId: U.id, on: true } });
    for (const X of [ADM, U]) { await X.coach('start', { adult: true, consent: true }); sql(`update coach_profiles set status = 'active', onboarding_step = 10 where user_id = '${X.id}'`); }
    await ADM.ok('consent', { kind: 'ai_external', granted: true }); await ADM.ok('caloriesPref', { on: true });

    let mid;
    await test('ארוחה כתובה: מה שנאמר מחושב מהמאגר; כמות שלא נאמרה נשאלת ולא מנוחשת; מה שלא נמצא מסומן', async () => {
      mid = (await ADM.ok('lifeLog', { items: [{ kind: 'meal', meal: 'lunch', description: 'זרדונית בדויה עם פלפלון בדוי ומרסס בדוי' }] })).recorded[0].id;
      const r = await ADM.ok('mealBreakdown', { id: mid });
      const [z, p, x] = r.items;
      assert.strictEqual(z.food.id, fxId('z')); assert.strictEqual(z.v, null); assert.deepStrictEqual(z.ask, ['מנה קטנה', 'מנה בינונית', 'מנה גדולה']);
      assert.strictEqual(p.qty, '1 פרוסה'); assert.strictEqual(p.v.kcal, 75); assert.strictEqual(p.est, 'said');
      assert.ok(x.notFound && !x.food);
      assert.strictEqual(r.kcal.basis, 'model', 'כל עוד חסרה כמות: הערכה ולא סכום חלקי'); assert.ok(r.kcal.pending);
    });
    await test('תשובה לשאלת כמות → מספרים מהמאגר, טווח לארוחה, ומה לא נכנס', async () => {
      const r = await ADM.ok('mealAmount', { id: mid, i: 0, opt: 1 });
      assert.strictEqual(r.items[0].v.kcal, 250); assert.strictEqual(r.items[0].qty, '1 מנה בינונית');
      assert.strictEqual(r.kcal.basis, 'db'); assert.ok(r.kcal.low <= 325 && r.kcal.high >= 325, JSON.stringify(r.kcal)); assert.ok(r.kcal.low % 10 === 0);
      assert.deepStrictEqual(r.kcal.partial, ['מרסס בדוי']); assert.strictEqual(r.kcal.macros.protein_g, 14.9);
      const st = await ADM.st(); assert.strictEqual(st.meals.find(m => m.id === mid).kcal.basis, 'db');
    });
    await test('החלפת מזון ותיקון כמות; יחידה שלא קיימת למזון או כמות מוגזמת — נדחות', async () => {
      const r = await ADM.ok('mealAmount', { id: mid, i: 1, foodId: fxId('s'), amount: 2, unit: 'כף' });
      assert.strictEqual(r.items[1].food.name, 'שקדונה בדויה'); assert.strictEqual(r.items[1].v.kcal, 180); assert.strictEqual(r.items[1].est, 'her');
      assert.strictEqual((await ADM.coach('mealAmount', { id: mid, i: 1, amount: 2, unit: 'כוס' })).status, 400);
      assert.strictEqual((await ADM.coach('mealAmount', { id: mid, i: 1, amount: 50, unit: 'כף' })).status, 400);
      assert.strictEqual((await ADM.coach('mealAmount', { id: mid, i: 9, amount: 1, unit: 'כף' })).status, 400);
    });
    await test('בשיחה: אחרי אישור הרישום — שאלת כמות עם צ׳יפים, ואחרי התשובה תודה בלי מספרים', async () => {
      const aid = `fx-act-${stamp}`;
      sql(`insert into coach_actions(id, user_id, tool, args, status) values ('${aid}', '${ADM.id}', 'log_meal', ${lit(JSON.stringify({ meal: 'dinner', description: 'זרדונית בדויה עם פלפלון בדוי ו2 כפות שקדונה' }))}, 'proposed')`);
      const since = new Date(Date.now() - 1000).toISOString();
      await ADM.ok('decide', { actionId: aid, accept: true });
      let st = await ADM.st(); let last = st.messages[st.messages.length - 1];
      assert.ok(last.meta && last.meta.mealAsk, 'נשאלה שאלת כמות'); assert.strictEqual(last.content || last.text, 'זרדונית בדויה: כמה בערך?');
      assert.deepStrictEqual(last.meta.quick.map(q => q.label), ['מנה קטנה', 'מנה בינונית', 'מנה גדולה', 'לא בטוחה']);
      await ADM.ok('send', { value: last.meta.quick[2].value, label: last.meta.quick[2].label });
      st = await ADM.st(); last = st.messages[st.messages.length - 1];
      assert.ok(/תודה, עדכנתי/.test(last.content || last.text), 'אין עוד שאלות: שקדונה נאמרה, מרסס לא נמצא');
      const coachSince = sql(`select content from coach_messages where user_id = '${ADM.id}' and role = 'coach' and created_at >= '${since}'`).map(r => r.content).join('\n');
      assert.ok(!/\d/.test(coachSince), 'בלי מספרים בשיחה: ' + coachSince);
      const meal = st.meals.find(m => /2 כפות שקדונה/.test(m.text)); assert.strictEqual(meal.items[0].v.kcal, 350); assert.strictEqual(meal.items[3].v.kcal, 180);
    });
    await test('כמויות מתמונה: נשמרות כ"מהתמונה" ומחושבות מהמאגר', async () => {
      const id = (await ADM.ok('mealFromItems', { items: ['פלפלון בדוי'], meal: 'snack', fromPhoto: true, portions: { 'פלפלון בדוי': { amount: 2, unit: 'פרוסה' } } })).id;
      const r = await ADM.ok('mealBreakdown', { id });
      assert.strictEqual(r.items[0].est, 'photo'); assert.strictEqual(r.items[0].qty, '2 פרוסות'); assert.strictEqual(r.items[0].v.kcal, 150);
      assert.strictEqual(r.kcal.basis, 'db'); assert.ok(r.kcal.photo);
    });
    await test('כיבוי קלוריות מוחק גם כמויות והתאמות למאגר; הרכיבים נשארים', async () => {
      await ADM.ok('caloriesPref', { on: false });
      const rows = sql(`select items, kcal_low from meal_logs where user_id = '${ADM.id}' and items is not null`);
      assert.ok(rows.length >= 2); for (const r of rows) { assert.strictEqual(r.kcal_low, null); assert.ok(!/"v"|"food"|"amount"|"ask"/.test(r.items), r.items); assert.ok(/"name"/.test(r.items)); }
      assert.strictEqual((await ADM.coach('mealAmount', { id: mid, i: 0, opt: 0 })).status, 403);
      const st = await ADM.st(); assert.deepStrictEqual(Object.keys(st.meals.find(m => m.id === mid).items[0]).sort(), ['name', 'sure']);
    });
    await test('בלי היכולת: אין כמויות ואין מאגר', async () => {
      const id = (await U.ok('lifeLog', { items: [{ kind: 'meal', meal: 'lunch', description: 'זרדונית בדויה' }] })).recorded[0].id;
      assert.strictEqual((await U.coach('mealAmount', { id, i: 0, opt: 0 })).status, 403);
    });
  } finally {
    fsql(`delete from foods where source_id like 'fx-%-${stamp}'`);
    for (const C of [ADM, U]) await C.req('/api/action/deleteAccount', { method: 'POST', body: {} });
  }
  console.log(`\n${passed} עברו${process.exitCode ? ' — יש כישלונות' : ''}`);
})().catch(e => { console.error(e); process.exit(1); });
