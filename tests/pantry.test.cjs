/* מה יש בבית ורשימת קניות שזוכרת. הרצה: BASE_URL=http://127.0.0.1:8788 node tests/pantry.test.cjs */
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
const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ✓', name); } catch (e) { console.log('  ✗', name, '\n     ', e.message); process.exitCode = 1; } };

(async () => {
  console.log('מילה · מה יש בבית ורשימת הקניות ·', BASE);
  const P = await import('../src/coach/pantry.js');
  await test('השוואת שמות: יחיד/רבים, אותיות סופיות, גרשיים', async () => {
    for (const [a, b] of [['עגבניות', 'עגבניה'], ['מלפפונים', 'מלפפון'], ['ביצים', 'ביצה'], ["קוטג'", 'קוטג׳'], ['לימונים', 'לימון']]) assert.ok(P.sameItem(a, b), `${a}/${b}`);
    assert.ok(!P.sameItem('חלב', 'חלבה')); assert.ok(!P.sameItem('לחם', 'לחמניות'));
    assert.strictEqual(P.cleanName('חלב 3% 1 ליטר'), 'חלב'); assert.strictEqual(P.cleanName('קולה דיאט'), null); assert.strictEqual(P.cleanName('ויטמין D'), null); assert.strictEqual(P.cleanName('משלשל'), null);
  });
  const ADM = new Client(), U = new Client(), NC = new Client();
  await ADM.join(`pnadm-${stamp}@test.local`, 'מרינה'); await U.join(`pnu-${stamp}@test.local`, 'נועה'); await NC.join(`pnnc-${stamp}@test.local`, 'דנה');
  sql(`update users set is_admin = 1 where id in ('${ADM.id}', '${NC.id}')`);
  const flag = (key, mode) => ADM.req('/api/admin/flag', { method: 'POST', body: { key, mode } });
  for (const [k, m] of [['coach', 'all'], ['nutrition_log', 'beta'], ['nutrition_plan', 'admins'], ['life_log', 'beta'], ['coach_ai', 'beta'], ['ai_external', 'admins']]) assert.strictEqual((await flag(k, m)).status, 200, k);
  await ADM.req('/api/admin/beta', { method: 'POST', body: { userId: U.id, on: true } });
  await ADM.coach('start', { adult: true, consent: true, ai_external: true }); await U.coach('start', { adult: true, consent: true, ai_external: true }); await NC.coach('start', { adult: true, consent: true });
  for (const X of [ADM, U, NC]) sql(`update coach_profiles set status = 'active', onboarding_step = 10 where user_id = '${X.id}'`);
  const need = (s) => s.groups.flatMap(g => g.items);

  await test('נעול למי שאין לה את היכולת', async () => { assert.strictEqual((await U.coach('pantry')).status, 403); assert.strictEqual((await U.coach('pantryParse', { text: 'חלב' })).status, 403); });
  await test('בלי הסכמה ל-Claude: לא קוראות קבלה, ומסבירות איך להפעיל', async () => { const r = await NC.ok('pantryParse', { text: 'חלב, ביצים' }); assert.ok(r.needConsent && /Claude/.test(r.hint)); });
  await test('קלט לא תקין נדחה (ריק, סוג תמונה, base64)', async () => {
    assert.strictEqual((await ADM.coach('pantryParse', {})).status, 400);
    assert.strictEqual((await ADM.coach('pantryParse', { mime: 'image/gif', b64: 'AAAA' })).status, 400);
    assert.strictEqual((await ADM.coach('pantryParse', { mime: 'image/jpeg', b64: 'not base64!' })).status, 400);
  });
  let parsed;
  await test('קבלה → שמות כלליים; "דיאט" ומשלשל לא נכנסים; חלב בלי אחוזים; לא נשמר לפני אישור', async () => {
    parsed = await ADM.ok('pantryParse', { text: 'קבלה: עגבניות שרי 12.90 ...' });
    const names = parsed.items.map(i => i.name);
    assert.ok(names.includes('חלב') && names.includes('אורז') && names.includes('עגבניה'), JSON.stringify(names));
    assert.ok(!names.some(n => /דיאט|משלשל/.test(n)), JSON.stringify(names));
    assert.strictEqual(sql(`select count(*) n from pantry_items where user_id = '${ADM.id}'`)[0].n, 0);
    assert.ok(sql(`select count(*) n from safety_events where user_id = '${ADM.id}' and rule = 'receipt_item_dropped'`)[0].n >= 1);
  });
  await test('אישור → נשמר; אותה קבלה פעמיים נספרת פעם אחת', async () => {
    const r = await ADM.ok('pantrySave', { items: parsed.items, date: parsed.date, kind: 'receipt' }); assert.ok(r.saved >= 3);
    await ADM.ok('pantrySave', { items: parsed.items, date: parsed.date, kind: 'receipt' });
    assert.strictEqual(sql(`select buys from pantry_items where user_id = '${ADM.id}' and name = 'חלב'`)[0].buys, 1);
    const v = await ADM.ok('pantry'); assert.ok(v.groups.some(g => g.cat === 'produce')); assert.ok(v.groups.flatMap(g => g.items).find(i => i.name === 'אורז').staple);
  });
  await test('נאכף בשרת: קטגוריה לא מוכרת → "עוד", מילה אסורה נדחית, תאריך עתידי → היום', async () => {
    await ADM.ok('pantrySave', { items: [{ name: 'פיתות', cat: 'xxx' }, { name: 'לחם דיאטטי', cat: 'bread' }], date: '2099-01-01', kind: 'receipt' });
    const rows = sql(`select name, category, last_bought from pantry_items where user_id = '${ADM.id}' and name in ('פיתות', 'לחם דיאטטי')`);
    assert.strictEqual(rows.length, 1); assert.strictEqual(rows[0].category, 'other'); assert.strictEqual(rows[0].last_bought, day(0));
  });
  await test('רשימת הקניות לא מציעה מה שיש בבית, ומראה את זה בנפרד; "יוגורט 3% 200 גרם" → "יוגורט"', async () => {
    const s = (await ADM.ok('week', { build: true })).plan.plan.shopping; const n = need(s).map(i => i.name);
    assert.ok(s.home.includes('עגבניות') && s.home.includes('אורז'), JSON.stringify(s.home));
    assert.ok(!n.includes('עגבניות') && !n.includes('אורז')); assert.ok(n.includes('בטטה') && n.includes('יוגורט'), JSON.stringify(n));
  });
  await test('"קניתי" נשמר ומלמד את המזווה; ביטול מחזיר; "יש בבית" מוריד מהרשימה', async () => {
    let r = await ADM.ok('shopMark', { name: 'בטטה', cat: 'produce', state: 'bought' });
    assert.ok(need(r.shopping).find(i => i.name === 'בטטה').bought);
    assert.strictEqual(sql(`select buys from pantry_items where user_id = '${ADM.id}' and name = 'בטטה'`)[0].buys, 1);
    assert.ok(need((await ADM.ok('week')).plan.shopping).find(i => i.name === 'בטטה').bought, 'נשמר אחרי טעינה');
    r = await ADM.ok('shopMark', { name: 'בטטה', cat: 'produce', state: 'unbought' }); const b = need(r.shopping).find(i => i.name === 'בטטה'); assert.ok(b && !b.bought);
    r = await ADM.ok('shopMark', { name: 'ביצים', cat: 'dairy', state: 'have' }); assert.ok(r.shopping.home.includes('ביצים')); assert.ok(!need(r.shopping).some(i => i.name === 'ביצים'));
    assert.strictEqual((await ADM.coach('shopMark', { name: 'חלב', state: 'zzz' })).status, 400);
  });
  await test('ירקות ופירות באונליין: קבוצה נפרדת, והשאר תחת שם הסופר', async () => {
    await ADM.ok('pantryPrefs', { produce: 'online', store: 'אושר עד' });
    const s = (await ADM.ok('week')).plan.shopping; assert.strictEqual(s.groups[0].title, 'להזמנה אונליין'); assert.ok(s.groups[0].items.some(i => i.name === 'בטטה'));
    assert.strictEqual(s.groups[1].head, 'באושר עד');
    await ADM.ok('pantryPrefs', { store: 'סופר שלא קיים' }); assert.strictEqual(JSON.parse(sql(`select shop_prefs from coach_profiles where user_id = '${ADM.id}'`)[0].shop_prefs).store, 'אושר עד');
  });
  await test('מה שקונים בקביעות ונגמר נכנס לבד; "לא הפעם" מוריד; בסיסי שנגמר חוזר', async () => {
    sql(`insert into pantry_items(id, user_id, name, gkey, category, status, staple, buys, last_bought, source, updated_at) values ('pq${stamp}', '${ADM.id}', 'קוטג׳', 'קוטג', 'dairy', 'have', 0, 4, '${day(-20)}', 'receipt', '2026-01-01')`);
    let s = (await ADM.ok('week')).plan.shopping; const c = need(s).find(i => i.name === 'קוטג׳'); assert.ok(c && c.why === 'בדרך כלל קונה', JSON.stringify(s.groups));
    s = (await ADM.ok('shopMark', { name: 'קוטג׳', cat: 'dairy', state: 'hide' })).shopping; assert.ok(!need(s).some(i => i.name === 'קוטג׳'));
    const rice = sql(`select id from pantry_items where user_id = '${ADM.id}' and name = 'אורז'`)[0].id; await ADM.ok('pantryAct', { id: rice, action: 'out' });
    s = (await ADM.ok('week')).plan.shopping; assert.ok(need(s).find(i => i.name === 'אורז'), 'אורז שנגמר חוזר לרשימה');
    assert.ok((await ADM.ok('pantry')).out.some(i => i.name === 'אורז'));
  });
  await test('רשימה שכתבה נשמרת כמה שיש, בלי לספור כקנייה', async () => {
    const r = await ADM.ok('pantryParse', { text: 'מצרכים שיש לי: שמן זית' }); assert.strictEqual(r.kind, 'list');
    await ADM.ok('pantrySave', { items: r.items, kind: 'list' }); assert.strictEqual(sql(`select buys from pantry_items where user_id = '${ADM.id}' and name = 'שמן זית'`)[0].buys, 0);
  });
  await test('אי אפשר לגעת במזווה של מישהי אחרת', async () => {
    const id = sql(`select id from pantry_items where user_id = '${ADM.id}' limit 1`)[0].id; assert.strictEqual((await NC.coach('pantryAct', { id, action: 'remove' })).status, 404);
  });
  await test('פרטיות: בייצוא; נמחק ב"תשכחי הכול"', async () => {
    const ex = await ADM.req('/api/action/exportData', { method: 'POST', body: {} }); assert.ok((ex.data.coach || {}).pantry_items.length);
    await ADM.ok('forgetAll'); assert.strictEqual(sql(`select count(*) n from pantry_items where user_id = '${ADM.id}'`)[0].n, 0);
  });
  console.log(`\n${passed} עברו${process.exitCode ? ' — יש כישלונות' : ''}`);
})().catch(e => { console.error(e); process.exit(1); });
