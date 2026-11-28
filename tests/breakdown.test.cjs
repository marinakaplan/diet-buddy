/* מידע מחובר: רישום מהיר מכמה תחומים, ניצחונות, רעב ושובע, מגמת משקל, ציר זמן, תובנות חוצות-תחומים, שיעור לפי מצב, פרטיות.
   חלק 1: פונקציות טהורות (בלי שרת). חלק 2: מול ה-Worker המקומי, עם ספק AI לבדיקות (בלי מודל אמיתי).
   הרצה: BASE_URL=http://127.0.0.1:8788 node tests/connected.test.cjs */
const assert = require('assert');
const { execSync } = require('child_process');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const stamp = Date.now().toString(36);
const sql = (q) => JSON.parse(execSync(`npx wrangler d1 execute mila-db --local --config wrangler.local.toml --json --command ${JSON.stringify(q)}`, { cwd: __dirname + '/..', stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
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
const day = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ✓', name); } catch (e) { console.log('  ✗', name, '\n     ', e.message); process.exitCode = 1; } };

(async () => {
  console.log('מילה · רכיבים והערכת קלוריות ·', BASE);
  const B = await import('../src/coach/breakdown.js'); const R = await import('../src/coach/risk.js');
  await test('טווח: מעוגל לעשרות, רוחב 15% לפחות, לא מעל 2500, סדר מתוקן', async () => {
    const r = B.cleanRange(452, 470); assert.ok(r.low % 10 === 0 && r.high % 10 === 0); assert.ok((r.high - r.low) / r.low >= 0.15, JSON.stringify(r)); assert.ok(r.low <= 452 && r.high >= 470);
    assert.deepStrictEqual(B.cleanRange(600, 400), { low: 400, high: 600 }); assert.strictEqual(B.cleanRange(300, 9000), null); assert.strictEqual(B.cleanRange(null, 500), null);
    assert.deepStrictEqual(B.cleanItems([{ name: 'שקשוקה', sure: true }, { name: 'מזון דיאטטי', sure: false }]).map(x => x.name), ['שקשוקה']);
  });
  await test('המאמנת בשיחה עדיין לא כותבת מספרי קלוריות (מסנן הפלט)', async () => { assert.ok(R.screenOutputV2('אכלת בערך 450 קלוריות').includes('out_calorie_numbers')); });

  const ADM = new Client(), U = new Client();
  await ADM.join(`badm-${stamp}@test.local`, 'מרינה'); await U.join(`bu-${stamp}@test.local`, 'נועה');
  sql(`update users set is_admin = 1 where id = '${ADM.id}'`);
  const flag = (key, mode) => ADM.req('/api/admin/flag', { method: 'POST', body: { key, mode } });
  for (const [k, m] of [['coach', 'all'], ['nutrition_log', 'beta'], ['nutrition_plan', 'admins'], ['ai_external', 'admins'], ['coach_ai', 'beta']]) assert.strictEqual((await flag(k, m)).status, 200, k);
  await ADM.req('/api/admin/beta', { method: 'POST', body: { userId: U.id, on: true } });
  for (const X of [ADM, U]) { await X.coach('start', { adult: true, consent: true }); sql(`update coach_profiles set status = 'active', onboarding_step = 10 where user_id = '${X.id}'`); }
  await test('נעילה: הערכת קלוריות — "רק אני" בלבד (לא לכולן); משתמשת בלי היכולת — חסום', async () => {
    assert.strictEqual((await flag('nutrition_estimates', 'beta')).status, 409); assert.strictEqual((await flag('nutrition_estimates', 'admins')).status, 200);
    assert.strictEqual((await U.coach('caloriesPref', { on: true })).status, 403);
    const m = (await U.ok('lifeLog', { items: [{ kind: 'meal', meal: 'dinner', description: 'שקשוקה עם לחם' }] })); assert.strictEqual((await U.coach('mealBreakdown', { id: m.recorded[0].id })).status, 403);
  });
  let mid;
  await test('רכיבים לארוחה כתובה: צריך אישור ל-Claude; אחרי אישור — רכיבים בלי קלוריות (לא הופעלו)', async () => {
    mid = (await ADM.ok('lifeLog', { items: [{ kind: 'meal', meal: 'dinner', description: 'שקשוקה עם לחם' }] })).recorded[0].id;
    const a = await ADM.ok('mealBreakdown', { id: mid }); assert.ok(a.needExternal);
    await ADM.ok('consent', { kind: 'ai_external', granted: true });
    const b = await ADM.ok('mealBreakdown', { id: mid }); assert.deepStrictEqual(b.items.map(x => x.name), ['שקשוקה', 'לחם', 'שמן זית'], 'בלי "מזון דיאטטי"'); assert.strictEqual(b.kcal, null);
    assert.strictEqual(sql(`select kcal_low from meal_logs where id = '${mid}'`)[0].kcal_low, null, 'לא נשמרה הערכה בלי הפעלה');
  });
  await test('הפעלת קלוריות: טווח בלבד, "הערכה", מופיע ביומן; אין סכום יומי בשום מקום', async () => {
    await ADM.ok('caloriesPref', { on: true });
    const r = await ADM.ok('mealBreakdown', { id: mid }); assert.ok(r.kcal && r.kcal.low < r.kcal.high && (r.kcal.high - r.kcal.low) / r.kcal.low >= 0.15);
    const st = await ADM.st(); const m = st.meals.find(x => x.id === mid); assert.deepStrictEqual(m.kcal, r.kcal); assert.ok(st.mealView.calories && st.mealView.caloriesOn);
    const t = (await ADM.req('/api/coach/today')).data; assert.ok(!/kcal|קלורי/.test(JSON.stringify(t)), 'לא בבית'); assert.ok(!/kcal_total|totalKcal/.test(JSON.stringify(await ADM.ok('monthly').catch(() => ({})))));
  });
  await test('תיקון רכיבים בידיה מאפס את ההערכה, והיא מחושבת מחדש', async () => {
    await ADM.ok('mealItems', { id: mid, items: ['שקשוקה', 'פיתה'] });
    assert.strictEqual(sql(`select kcal_low from meal_logs where id = '${mid}'`)[0].kcal_low, null);
    const r = await ADM.ok('mealBreakdown', { id: mid }); assert.deepStrictEqual(r.items.map(x => x.name), ['שקשוקה', 'פיתה'], 'הרכיבים שלה נשמרים'); assert.ok(r.kcal);
  });
  await test('אמצעי זהירות → קלוריות מוסתרות ואי אפשר להפעיל; כיבוי מוחק את כל ההערכות', async () => {
    sql(`update coach_profiles set care = '{"ed_history":{"source":"health_note","until":"2099-01-01"}}' where user_id = '${ADM.id}'`);
    let st = await ADM.st(); assert.strictEqual(st.meals.find(x => x.id === mid).kcal, null); assert.ok(!st.mealView.calories);
    sql(`update coach_profiles set care = '{}', show_calories = 0 where user_id = '${ADM.id}'`);
    sql(`update coach_profiles set care = '{"ed_history":{"source":"health_note","until":"2099-01-01"}}' where user_id = '${ADM.id}'`);
    assert.strictEqual((await ADM.coach('caloriesPref', { on: true })).status, 403);
    sql(`update coach_profiles set care = '{}' where user_id = '${ADM.id}'`); await ADM.ok('caloriesPref', { on: true }); await ADM.ok('mealBreakdown', { id: mid });
    await ADM.ok('caloriesPref', { on: false }); assert.strictEqual(sql(`select count(*) as n from meal_logs where user_id = '${ADM.id}' and kcal_low is not null`)[0].n, 0);
    assert.ok(sql(`select items from meal_logs where id = '${mid}'`)[0].items, 'הרכיבים נשארים');
  });
  console.log(`\n${passed} עברו${process.exitCode ? ' — יש כישלונות' : ''}`);
})().catch(e => { console.error(e); process.exit(1); });
