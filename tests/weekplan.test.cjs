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
const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ✓', name); } catch (e) { console.log('  ✗', name, '\n     ', e.message); process.exitCode = 1; } };

(async () => {
  console.log('מילה · התוכנית של השבוע ·', BASE);
  const ADM = new Client(), U = new Client(), A2 = new Client();
  await ADM.join(`wkadm-${stamp}@test.local`, 'מרינה'); await U.join(`wku-${stamp}@test.local`, 'נועה'); await A2.join(`wka2-${stamp}@test.local`, 'דנה');
  sql(`update users set is_admin = 1 where id in ('${ADM.id}', '${A2.id}')`);
  const flag = (key, mode) => ADM.req('/api/admin/flag', { method: 'POST', body: { key, mode } });
  for (const [k, m] of [['coach', 'all'], ['nutrition_log', 'beta'], ['nutrition_plan', 'admins'], ['life_log', 'beta'], ['coach_ai', 'beta']]) assert.strictEqual((await flag(k, m)).status, 200, k);
  await ADM.req('/api/admin/beta', { method: 'POST', body: { userId: U.id, on: true } });
  for (const X of [ADM, U, A2]) { await X.coach('start', { adult: true, consent: true }); sql(`update coach_profiles set status = 'active', onboarding_step = 10 where user_id = '${X.id}'`); }

  await test('נעול למשתמשת בלי היכולת', async () => { assert.strictEqual((await U.ok('week')).available, false); assert.strictEqual((await U.coach('week', { build: true })).status, 403); });
  let plan;
  await test('בנייה: 7 ערבים בתאריכים הנכונים, ערב גמיש לפחות אחד, אירוע שרשמה הופך לערב גמיש, "דיאטטי" לא נכנס', async () => {
    sql(`insert into coach_plans(id, user_id, local_date, kind, title) values ('ev${stamp}', '${ADM.id}', '${day(4)}', 'restaurant', 'יום הולדת במסעדה')`);
    const r = await ADM.ok('week', { build: true, note: 'יום עמוס ביום שלישי' }); plan = r.plan.plan;
    assert.deepStrictEqual(plan.days.map(d => d.local_date), Array.from({ length: 7 }, (_, i) => day(i)));
    assert.ok(plan.days.some(d => d.flex)); assert.ok(plan.days[4].flex && plan.days[4].note === 'יום הולדת במסעדה', 'אירוע → ערב גמיש');
    assert.ok(!plan.batch.some(b => /דיאט/.test(b)), JSON.stringify(plan.batch));
    assert.strictEqual(plan.days[1].prep, 'להוציא עוף מהמקפיא');
  });
  await test('אלרגיה לשומשום: מנה עם טחינה הופכת לערב גמיש, ולא מופיעה ברשימת הקניות', async () => {
    await A2.ok('memoryAdd', { category: 'allergies', text: 'יש לי אלרגיה לשומשום' });
    const p = (await A2.ok('week', { build: true })).plan.plan;
    assert.ok(p.days[2].flex, JSON.stringify(p.days[2])); assert.ok(!JSON.stringify(p).includes('טחינה')); assert.ok(p.allergies);
  });
  await test('מחובר לבית: "הערב" ו"למחר" מופיעים בכרטיס של היום', async () => {
    const t = (await ADM.req('/api/coach/today')).data; assert.ok(t.life.week && t.life.week.has); assert.strictEqual(t.life.week.tonight.title, 'שקשוקה עם לחם וסלט'); assert.strictEqual(t.life.week.prepTomorrow.prep, 'להוציא עוף מהמקפיא');
  });
  await test('"אכלנו" נרשם ביומן האוכל (מקור: התוכנית), פעם אחת', async () => {
    const id = plan.days[0].id; await ADM.ok('weekAct', { action: 'eaten', id }); assert.ok((await ADM.ok('weekAct', { action: 'eaten', id })).duplicate);
    const m = sql(`select meal, description, source from meal_logs where user_id = '${ADM.id}'`); assert.strictEqual(m.length, 1); assert.deepStrictEqual([m[0].meal, m[0].description, m[0].source], ['dinner', 'שקשוקה עם לחם וסלט', 'plan']);
  });
  await test('משוב נכנס לליווי: לשיחה, למלווה לאוכל ולבנייה הבאה', async () => {
    await ADM.ok('weekAct', { action: 'feedback', id: plan.days[0].id, feedback: 'loved' });
    const W = await import('../src/coach/weekplan.js'); assert.ok(typeof W.forChat === 'function');
    assert.strictEqual(sql(`select feedback from plan_meals where id = '${plan.days[0].id}'`)[0].feedback, 'loved');
    const t = (await ADM.req('/api/coach/today')).data; assert.strictEqual(t.life.week.tonight.status, 'eaten');
  });
  await test('"להחליף": ההצעה מתחלפת באותו יום, והמנה הקודמת נשמרת כ"לא התאים"', async () => {
    const d = plan.days[3]; const r = await ADM.ok('weekAct', { action: 'swap', id: d.id, why: 'אין לי זמן להשרות' });
    assert.ok(/חביתה עם ירקות/.test(r.line)); assert.strictEqual(r.plan.plan.days[3].title, 'חביתה עם ירקות');
    const data = JSON.parse(sql(`select data from week_plans where user_id = '${ADM.id}' and status = 'active'`)[0].data); assert.ok(data.swapped.includes('מרק עדשים ולחם מלא'));
  });
  await test('"לא הערב" מסמן דילוג, בלי שיפוט', async () => { const r = await ADM.ok('weekAct', { action: 'skip', id: plan.days[1].id }); assert.ok(/לא חובה/.test(r.line)); });
  await test('שבוע חדש מחליף את הקודם (הקודם נשמר בארכיון, מה שכבר נאכל נשאר)', async () => {
    await ADM.ok('week', { build: true }); assert.strictEqual(sql(`select count(*) as n from week_plans where user_id = '${ADM.id}' and status = 'active'`)[0].n, 1);
    assert.strictEqual(sql(`select count(*) as n from plan_meals where user_id = '${ADM.id}' and status = 'eaten'`)[0].n, 1);
  });
  await test('אמצעי זהירות → אין תכנון', async () => {
    sql(`update coach_profiles set care = '{"ed_current":{"source":"risk","until":"2099-01-01"}}' where user_id = '${ADM.id}'`);
    assert.strictEqual((await ADM.ok('week')).available, false); assert.strictEqual((await ADM.coach('week', { build: true })).status, 403);
    sql(`update coach_profiles set care = '{}' where user_id = '${ADM.id}'`);
  });
  await test('פרטיות: בייצוא; נמחק ב"תשכחי הכול"', async () => {
    const ex = await ADM.req('/api/action/exportData', { method: 'POST', body: {} }); const c = ex.data.coach || {}; assert.ok(c.week_plans.length && c.plan_meals.length);
    await ADM.ok('forgetAll'); for (const t of ['week_plans', 'plan_meals']) assert.strictEqual(sql(`select count(*) as n from ${t} where user_id = '${ADM.id}'`)[0].n, 0, t);
  });
  console.log(`\n${passed} עברו${process.exitCode ? ' — יש כישלונות' : ''}`);
})().catch(e => { console.error(e); process.exit(1); });
