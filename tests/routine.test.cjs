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
  console.log('מילה · שגרת אימונים ·', BASE);
  const ADM = new Client(), U = new Client();
  await ADM.join(`radm-${stamp}@test.local`, 'מנהלת'); await U.join(`ru-${stamp}@test.local`, 'נועה');
  sql(`update users set is_admin = 1 where id = '${ADM.id}'`);
  const tz = 'Asia/Jerusalem'; const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  const dow = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
  const todayDow = dow(today); const other = [(todayDow + 2) % 7, (todayDow + 4) % 7];
  let kid;
  await test('שגרה: ימים בשבוע נוצרים רק בימים שנבחרו, ושאר הימים לא נספרים', async () => {
    const r = await U.req('/api/action/createPersonalWord', { method: 'POST', body: { title: 'פילאטיס', rule: 'שלושה ימים בשבוע, 45 דקות', icon: 'muscle', days: 30, weekdays: [todayDow, ...other], remindTime: '07:00' } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); kid = r.data.commitmentId;
    const obs = sql(`select local_date from daily_obligations where commitment_id = '${kid}'`);
    assert.ok(obs.length >= 12 && obs.length <= 14, `בערך 13 אימונים בחודש, היו ${obs.length}`);
    assert.ok(obs.every(o => [todayDow, ...other].includes(dow(o.local_date))), 'רק בימים שנבחרו');
    const st = (await U.req('/api/state')).data; const k = st.commitments[kid];
    assert.deepStrictEqual(k.weekdays, [todayDow, ...other].sort()); assert.strictEqual(k.remindTime, '07:00');
  });
  await test('ימי מנוחה לא תופסים מקום: אפשר עוד שני הרגלים יומיים, והשלישי נחסם רק בימי השגרה', async () => {
    const mk = (t, extra = {}) => U.req('/api/action/createPersonalWord', { method: 'POST', body: { title: t, rule: 'כל יום', icon: 'leaf', ...extra } });
    assert.strictEqual((await mk('מים')).status, 200); assert.strictEqual((await mk('ירקות')).status, 200);
    assert.strictEqual((await mk('שינה')).status, 409, 'ביום של אימון כבר יש 3');
    const rest = [0, 1, 2, 3, 4, 5, 6].filter(d => ![todayDow, ...other].includes(d));
    assert.strictEqual((await mk('מתיחות', { weekdays: [rest[0]], days: 14 })).status, 200, 'ביום מנוחה יש מקום');
  });
  await test('קלט לא תקין: בלי ימים, או ימים שלא קיימים בתקופה', async () => {
    const r = await U.req('/api/action/createPersonalWord', { method: 'POST', body: { title: 'ריצה', rule: 'x', icon: 'run', weekdays: [9] } });
    assert.strictEqual(r.status, 400);
    const r2 = await U.req('/api/action/createPersonalWord', { method: 'POST', body: { title: 'ריצה', rule: 'x', icon: 'run', days: 1, weekdays: [(todayDow + 1) % 7] } });
    assert.strictEqual(r2.status, 400);
  });
  await test('תזכורת לאימון: בשעה שנקבעה, פעם אחת, ולא אחרי שסימנה', async () => {
    for (const [k, m] of [['coach', 'all'], ['proactive', 'all']]) await ADM.req('/api/admin/flag', { method: 'POST', body: { key: k, mode: m } });
    await ADM.req('/api/admin/beta', { method: 'POST', body: { userId: U.id, on: true } });
    await U.coach('start', { adult: true, consent: true });
    sql(`update coach_profiles set status = 'active', onboarding_step = 10, quiet_start = '03:00', quiet_end = '03:01', max_per_day = 2 where user_id = '${U.id}'`);
    const hm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(new Date(Date.now() - 2 * 60000));
    sql(`update word_commitments set remind_time = '${hm}' where id = '${kid}'`);
    const run = () => ADM.req('/api/admin/runProactive', { method: 'POST', body: { userId: U.id } });
    let x = await run(); assert.strictEqual(x.data.kinds.workout, 1, JSON.stringify(x.data));
    const s = await U.st(); assert.ok(s.messages.some(m => m.meta && m.meta.proactive === 'workout' && /פילאטיס/.test(m.text)));
    x = await run(); assert.ok(!x.data.kinds.workout, 'פעם אחת');
    sql(`delete from coach_proactive_log where user_id = '${U.id}'`);
    const ob = sql(`select id from daily_obligations where commitment_id = '${kid}' and local_date = '${today}'`)[0];
    const rep = await U.req('/api/action/report', { method: 'POST', body: { obligationId: ob.id, outcome: 'success' } }); assert.strictEqual(rep.status, 200, JSON.stringify(rep.data));
    x = await run(); assert.ok(!x.data.kinds.workout, 'כבר סימנה → בלי תזכורת');
    for (const k of ['coach', 'proactive']) await ADM.req('/api/admin/flag', { method: 'POST', body: { key: k, mode: 'off' } });
  });
  await test('עריכת שגרה: ימים ושעה; מה שסומן נשאר, ימים פתוחים שיצאו נמחקים, ימים חדשים נוספים', async () => {
    const before = sql(`select local_date, outcome from daily_obligations where commitment_id = '${kid}'`);
    const done = before.filter(o => o.outcome).length;
    const restAll = [0, 1, 2, 3, 4, 5, 6].filter(d => ![todayDow, ...other].includes(d));   // restAll[0] = יום המתיחות (כבר 3 הרגלים)
    const newDays = [other[0], restAll[1]];
    const r = await U.req('/api/action/updateRoutine', { method: 'POST', body: { commitmentId: kid, weekdays: newDays, remindTime: '19:30', rule: 'x, ב-19:30, 45 דקות' } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    const after = sql(`select local_date, outcome from daily_obligations where commitment_id = '${kid}'`);
    assert.strictEqual(after.filter(o => o.outcome).length, done, 'מה שסומן נשאר');
    assert.ok(after.filter(o => !o.outcome).every(o => newDays.includes(dow(o.local_date))), 'ימים פתוחים רק בימים החדשים');
    const k = sql(`select weekdays, remind_time from word_commitments where id = '${kid}'`)[0];
    assert.strictEqual(k.weekdays, newDays.slice().sort().join(',')); assert.strictEqual(k.remind_time, '19:30');
    assert.strictEqual(sql(`select rule from word_definitions d join word_commitments k on k.definition_id = d.id where k.id = '${kid}'`)[0].rule, 'x, ב-19:30, 45 דקות');
  });
  await test('עריכת שגרה: אחרת לא יכולה, הרגל יומי לא נערך כשגרה, ובלי ימים נדחה', async () => {
    assert.strictEqual((await ADM.req('/api/action/updateRoutine', { method: 'POST', body: { commitmentId: kid, weekdays: [1], remindTime: '08:00' } })).status, 403);
    const daily = sql(`select k.id from word_commitments k join word_definitions d on d.id = k.definition_id where k.user_id = '${U.id}' and k.weekdays is null and k.status = 'active' limit 1`)[0];
    assert.strictEqual((await U.req('/api/action/updateRoutine', { method: 'POST', body: { commitmentId: daily.id, weekdays: [1], remindTime: '08:00' } })).status, 400);
    assert.strictEqual((await U.req('/api/action/updateRoutine', { method: 'POST', body: { commitmentId: kid, weekdays: [], remindTime: '08:00' } })).status, 400);
  });
  await test('עריכת שגרה נחסמת כשיום חדש כבר מלא ב-3 הרגלים', async () => {
    const restAll = [0, 1, 2, 3, 4, 5, 6].filter(d => ![todayDow, ...other].includes(d));
    const r = await U.req('/api/action/updateRoutine', { method: 'POST', body: { commitmentId: kid, weekdays: [other[0], restAll[0]], remindTime: '08:00' } });
    assert.strictEqual(r.status, 409, JSON.stringify(r.data)); assert.match(r.data.hint || '', /כבר יש לך 3 הרגלים/);
  });
  console.log(`\n${passed} בדיקות עברו`);
})().catch(e => { console.error(e); process.exit(1); });
