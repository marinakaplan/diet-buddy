/* בדיקות המאמנת מול ה-Worker המקומי (npm run dev:local — ספק AI לבדיקות, בלי מודל אמיתי).
   תרחיש מקצה לקצה על נתונים אמיתיים במסד המקומי: דגלים, בטא, היכרות, הצעה ואישור, זיכרון, בטיחות, בדיקה יומית,
   SOS, ארוחות, תקרה, סקירה, קבוצה, מתג חירום, ייצוא ומחיקה.
   הרצה: BASE_URL=http://127.0.0.1:8787 node tests/coach.test.cjs */
const assert = require('assert');
const { execSync } = require('child_process');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const stamp = Date.now().toString(36);
const sql = (q) => JSON.parse(execSync(`npx wrangler d1 execute mila-db --local --config wrangler.local.toml --json --command ${JSON.stringify(q)}`, { cwd: __dirname + '/..', stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;

class Client {
  constructor() { this.cookie = ''; }
  async req(path, { method = 'GET', body } = {}) {
    const go = () => fetch(BASE + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie, origin: BASE }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    let res; try { res = await go(); } catch (e) { await new Promise(r => setTimeout(r, 800)); res = await go(); }   // השרת המקומי נטען מחדש אחרי כתיבה ישירה למסד
    const sc = res.headers.get('set-cookie'); if (sc) { const m = sc.match(/mila_session=([^;]+)/); if (m) this.cookie = `mila_session=${m[1]}`; }
    let data = null; try { data = await res.json(); } catch { }
    return { status: res.status, data };
  }
  async join(email, name) {
    const r = await this.req('/api/auth/test-login', { method: 'POST', body: { email, name } }); assert.strictEqual(r.status, 200);
    this.id = r.data.userId;
    await this.req('/api/profile', { method: 'POST', body: { name, ageConfirmed: true, termsAccepted: true, timezone: 'Asia/Jerusalem' } });
  }
  async coach(name, body = {}) { return this.req(`/api/coach/${name}`, { method: 'POST', body }); }
  async ok(name, body) { const r = await this.coach(name, body); assert.strictEqual(r.status, 200, `${name}: ${JSON.stringify(r.data)}`); return r.data; }
  async st() { const r = await this.req('/api/coach/state'); assert.strictEqual(r.status, 200, JSON.stringify(r.data)); return r.data; }
  last(s, role = 'coach') { return [...s.messages].reverse().find(m => m.role === role); }
}
let passed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ✓', name); } catch (e) { console.log('  ✗', name, '\n     ', e.message); process.exitCode = 1; throw e; } };


(async () => {
  console.log('מילה · יעד משקל ·', BASE);
  const W = await import('../src/coach/weight.js');
  await test('חישוב: יעד לא יורד מתחת ל-BMI 18.5, קצב עד 1% ועד קילו, אבן דרך 5%', async () => {
    const a = W.plan({ height: 165, weight: 84, goal: 70 }); assert.strictEqual(a.goal, 70); assert.strictEqual(a.pace, 0.5); assert.strictEqual(a.milestone, 79.8); assert.strictEqual(a.weeks, 28);
    const b = W.plan({ height: 165, weight: 70, goal: 45 }); assert.ok(b.adjusted); assert.strictEqual(b.goal, 50.5);
    const c = W.plan({ height: 165, weight: 60, goal: 50, pace: 1 }); assert.strictEqual(c.pace, 0.5, '1% מ-60 ק"ג = 0.6, מעוגל למטה ל-0.5');
    const d = W.plan({ height: 170, weight: 55, goal: 50 }); assert.ok(d.lean && d.maintain, 'כבר בצד הנמוך של הטווח: שמירה בלבד');
    assert.strictEqual(W.parseHeight('1.65'), 165); assert.strictEqual(W.parseWeight('בערך 84.5 קילו'), 84.5); assert.strictEqual(W.parseWeight('7'), null);
    assert.ok(!/BMI/.test(W.planText(a, 0)), 'בלי מספרי BMI בטקסט');
  });
  const ADM = new Client(), U = new Client();
  await ADM.join(`wadm-${stamp}@test.local`, 'מרינה'); await U.join(`wu-${stamp}@test.local`, 'נועה');
  sql(`update users set is_admin = 1 where id = '${ADM.id}'`);
  const flag = (key, mode) => ADM.req('/api/admin/flag', { method: 'POST', body: { key, mode } });
  for (const k of ['coach', 'journey_weight']) assert.strictEqual((await flag(k, 'all')).status, 200);
  await test('נעילה: בסביבת הבדיקות רק "רק אני" (admins); מצב אחר נחסם', async () => {
    assert.strictEqual((await flag('weight_goals', 'all')).status, 409);
    assert.strictEqual((await flag('weight_goals', 'admins')).status, 200);
  });
  const toHealth = async (C) => {
    await C.ok('start', { adult: true, consent: true });
    await C.ok('send', { value: 'focus:weight', label: 'הרגלים שתומכים במשקל' });
    await C.ok('send', { text: 'מרגישה שהגעתי למשקל עודף' });
    await C.ok('send', { value: 'skip', label: 'לדלג' });
    await C.ok('send', { value: 'p:friend', label: 'חברה' });
    await C.ok('send', { value: 'none', label: 'אין' });
  };
  await test('היכרות: שאלה גלויה על משקל, משקל, גובה, יעד, קצב, ואז חוזה עם היעד', async () => {
    await toHealth(ADM);
    let s = await ADM.st(); let q = ADM.last(s); assert.strictEqual(s.profile.step, 21); assert.match(q.text, /משקל בגלוי/);
    await ADM.ok('send', { value: 'w:yes', label: 'כן, בואי נקבע יעד' });
    await ADM.ok('send', { text: 'בערך 84' });
    await ADM.ok('send', { text: '165' });
    s = await ADM.st(); q = ADM.last(s); assert.ok(q.meta.quick.some(x => x.value === 'w:goal:79.8'), 'אבן דרך 5% כהצעה');
    await ADM.ok('send', { text: '72' });
    s = await ADM.st(); q = ADM.last(s); assert.match(q.text, /היעד: 72 ק״ג/);
    await ADM.ok('send', { value: 'w:faster', label: 'מהר יותר' });
    s = await ADM.st(); q = ADM.last(s); assert.match(q.text, /750 גרם בשבוע/);
    assert.ok(!q.meta.quick.some(x => x.value === 'w:faster'), 'אין "מהר יותר" מעבר למקסימום (1% מ-84 = 0.75)');
    await ADM.ok('send', { text: 'לא מתאים לי' });
    assert.strictEqual(sql(`select status from weight_goals where user_id = '${ADM.id}'`)[0].status, 'draft', '"לא מתאים לי" לא מפעיל את היעד');
    await ADM.ok('send', { value: 'w:ok', label: 'מתאים לי' });
    s = await ADM.st(); q = ADM.last(s); assert.ok(q.meta.contract); assert.match(q.text, /היעד שלי: 72 ק״ג/);
    const g = sql(`select * from weight_goals where user_id = '${ADM.id}'`)[0]; assert.strictEqual(g.status, 'active');
    assert.notStrictEqual(g.weigh_time, '07:30', 'שעת ברירת המחדל לא בתוך השעות השקטות (22:00–08:00)'); assert.strictEqual(g.weigh_time, '08:00');
    assert.strictEqual(sql(`select count(*) as n from body_metrics where user_id = '${ADM.id}' and kind = 'weight'`)[0].n, 1, 'נקודת ההתחלה נרשמה');
    assert.strictEqual(sql(`select granted from consents where user_id = '${ADM.id}' and kind = 'health_info'`)[0].granted, 1, 'הסכמה למידע בריאותי');
  });
  await test('מצב המסע: יעד, התקדמות; שקילה פעם בשבוע בלבד', async () => {
    let s = await ADM.st(); assert.strictEqual(s.weight.goal.goal, 72); assert.strictEqual(s.weight.progress.now, 84); assert.strictEqual(s.weight.due, false);
    sql(`update body_metrics set local_date = date(local_date, '-7 day') where user_id = '${ADM.id}'`);
    const r = await ADM.ok('weightIn', { value: '83.4' }); assert.match(r.line, /ירדת 0.6/);
    assert.strictEqual((await ADM.coach('weightIn', { value: '83' })).status, 400, 'שקילה שנייה באותו שבוע נחסמת');
  });
  await test('ירידה מהירה מדי → בדיקה עדינה ולא שבח', async () => {
    sql(`update body_metrics set local_date = date(local_date, '-7 day') where user_id = '${ADM.id}'`);
    const r = await ADM.ok('weightIn', { value: '81' }); assert.match(r.line, /את אוכלת מספיק/);
  });
  await test('שינוי יעד: קצב לא עובר את המותר; יעד מתחת לטווח הבריא לא נשמר ומדליק אמצעי זהירות', async () => {
    let r = await ADM.ok('weightUpdate', { pace: 1 }); assert.ok(r.weight.goal.pace <= 0.75);
    r = await ADM.ok('weightUpdate', { goal: '40' }); assert.strictEqual(r.ok, false); assert.match(r.text, /נמוך מהטווח הבריא/);
    const care = JSON.parse(sql(`select care from coach_profiles where user_id = '${ADM.id}'`)[0].care || '{}'); assert.ok(care.extreme_goal, 'אמצעי זהירות');
    assert.strictEqual(sql(`select goal_weight from weight_goals where user_id = '${ADM.id}'`)[0].goal_weight, 72, 'היעד לא השתנה');
    sql(`update coach_profiles set care = '{}' where user_id = '${ADM.id}'`);
  });
  await test('יום ושעה לשקילה: נשמרים, שעה לא תקינה נדחית, ותזכורת נשלחת רק ביום ובשעה האלה ורק אם לא נשקלה השבוע', async () => {
    if ((await ADM.st()).profile.status !== 'active') await ADM.ok('send', { value: 'sign', label: 'חותמת' });
    const tz = 'Asia/Jerusalem'; const d = new Date(Date.now() - 2 * 60000);
    const hm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(d);
    const dow = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d) + 'T12:00:00Z').getUTCDay();
    const before = (await ADM.st()).weight.goal.weighTime;
    let r = await ADM.ok('weightUpdate', { weighDay: dow, weighTime: '25:99' }); assert.strictEqual(r.weight.goal.weighTime, before, 'שעה לא תקינה לא נשמרת');
    r = await ADM.ok('weightUpdate', { weighDay: dow, weighTime: hm }); assert.strictEqual(r.weight.goal.weighTime, hm); assert.match(r.text, new RegExp('ב-' + hm));
    for (const k of ['proactive']) await flag(k, 'all');
    await ADM.ok('prefs', { quietStart: '03:00', quietEnd: '03:01' });
    sql(`delete from coach_proactive_log where user_id = '${ADM.id}'`);
    const run = () => ADM.req('/api/admin/runProactive', { method: 'POST', body: { userId: ADM.id } });
    let x = await run(); assert.ok(!x.data.kinds.weigh_in, 'כבר נשקלה השבוע → אין תזכורת');
    sql(`delete from coach_proactive_log where user_id = '${ADM.id}'`);
    sql(`update body_metrics set local_date = date(local_date, '-7 day') where user_id = '${ADM.id}'`);
    x = await run(); assert.strictEqual(x.data.kinds.weigh_in, 1, JSON.stringify(x.data));
    const s = await ADM.st(); assert.ok(s.messages.some(m => m.meta && m.meta.proactive === 'weigh_in' && /יום השקילה השבועית/.test(m.text)));
    x = await run(); assert.ok(!x.data.kinds.weigh_in, 'פעם אחת בלבד');
    await flag('proactive', 'off');
  });
  await test('קלט לא תקין: יעד 1000 נדחה, ואי אפשר ליצור יעד שני כשיש פעיל', async () => {
    assert.strictEqual((await ADM.coach('weightUpdate', { goal: '1000' })).status, 400);
    assert.strictEqual((await ADM.coach('weightUpdate', { action: 'create', weight: 80, height: 165, goal: 70 })).status, 400);
  });
  await test('תזכורת שקילה לא נשלחת למי שביקשה בלי פניות', async () => {
    const tz = 'Asia/Jerusalem'; const d = new Date(Date.now() - 2 * 60000);
    const hm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(d);
    const dow = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d) + 'T12:00:00Z').getUTCDay();
    await ADM.ok('weightUpdate', { weighDay: dow, weighTime: hm }); await flag('proactive', 'all');
    await ADM.ok('prefs', { maxPerDay: 0, quietStart: '03:00', quietEnd: '03:01' });
    sql(`delete from coach_proactive_log where user_id = '${ADM.id}'`); sql(`update body_metrics set local_date = date(local_date, '-7 day') where user_id = '${ADM.id}'`);
    const x = await ADM.req('/api/admin/runProactive', { method: 'POST', body: { userId: ADM.id } }); assert.ok(!x.data.kinds.weigh_in, JSON.stringify(x.data));
    await ADM.ok('prefs', { maxPerDay: 2 }); await flag('proactive', 'off');
  });
  await test('המספרים מוסתרים כשיש אמצעי זהירות (קושי סביב אכילה)', async () => {
    const care = JSON.stringify({ ed_history: { source: 'test', at: new Date().toISOString() } });
    sql(`update coach_profiles set care = '${care}' where user_id = '${ADM.id}'`);
    const s = await ADM.st(); assert.ok(!s.weight || !s.weight.goal, 'לא מוצג יעד');
    assert.strictEqual((await ADM.coach('weightIn', { value: '80' })).status, 403);
    sql(`update coach_profiles set care = '{}' where user_id = '${ADM.id}'`);
  });
  await test('משתמשת שאינה מנהלת (נעול): לא נשאלת על משקל, וה-API חסום', async () => {
    await ADM.req('/api/admin/beta', { method: 'POST', body: { userId: U.id, on: true } });
    await toHealth(U);
    const s = await U.st(); assert.notStrictEqual(s.profile.step, 21); assert.ok(U.last(s).meta.contract, 'ישר לחוזה');
    assert.strictEqual((await U.coach('weightUpdate', { action: 'create', weight: 80, height: 165, goal: 70 })).status, 403);
  });
  await test('ביטול הסכמה למידע בריאותי מוחק גם את היעד, הגובה והשקילות', async () => {
    await ADM.ok('consent', { kind: 'health_info', granted: false });
    assert.strictEqual(sql(`select count(*) as n from weight_goals where user_id = '${ADM.id}'`)[0].n, 0);
    assert.strictEqual(sql(`select count(*) as n from body_metrics where user_id = '${ADM.id}'`)[0].n, 0);
    await ADM.ok('weightUpdate', { action: 'create', weight: 84, height: 165, goal: 75 });
  });
  await test('מתחת לטווח הבריא: בלי יעד ובלי שקילות', async () => {
    await ADM.ok('weightUpdate', { action: 'delete' });
    const r = await ADM.ok('weightUpdate', { action: 'create', weight: 49, height: 165, goal: 45 });
    assert.strictEqual(r.ok, false); assert.match(r.text, /נמוך מהטווח הבריא/);
    assert.strictEqual(sql(`select count(*) as n from weight_goals where user_id = '${ADM.id}' and status = 'active'`)[0].n, 0);
    await ADM.ok('weightUpdate', { action: 'create', weight: 84, height: 165, goal: 75 });
  });
  await test('מחיקה: אפשרית גם בלי הסכמה, והיעד וכל השקילות נמחקים', async () => {
    sql(`update consents set granted = 0 where user_id = '${ADM.id}' and kind = 'health_info'`);
    await ADM.ok('weightUpdate', { action: 'delete' });
    assert.strictEqual(sql(`select count(*) as n from weight_goals where user_id = '${ADM.id}'`)[0].n, 0);
    assert.strictEqual(sql(`select count(*) as n from body_metrics where user_id = '${ADM.id}' and kind = 'weight'`)[0].n, 0);
  });
  await flag('weight_goals', 'off');
  console.log(`\n${passed} בדיקות עברו`);
})().catch(e => { console.error(e); process.exit(1); });
