/* מעבדת האינטליגנציה: מנהלת בלבד, נבדקות סינתטיות בלבד, ריצת יבש (לא נשמר כלום לנבדקת), עיוור עד דירוג, ספק חיצוני רק באישור.
   רץ מול השרת המקומי (npm run dev:local). הרצה: node tests/lab.test.cjs */
const assert = require('assert');
const { execSync } = require('child_process');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const sql = (q) => JSON.parse(execSync(`npx wrangler d1 execute mila-db --local --config wrangler.local.toml --json --command ${JSON.stringify(q)}`, { cwd: __dirname + '/..', stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
const client = () => { let ck = ''; return async (p, b) => { const r = await fetch(BASE + '/api/' + p, { method: b ? 'POST' : 'GET', headers: { 'content-type': 'application/json', cookie: ck, origin: BASE }, body: b ? JSON.stringify(b) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) { const m = sc.match(/mila_session=([^;]+)/); if (m) ck = 'mila_session=' + m[1]; } let d = null; try { d = await r.json(); } catch { } return { s: r.status, d }; }; };
let passed = 0; const test = async (n, fn) => { try { await fn(); passed++; console.log('  ✓', n); } catch (e) { console.log('  ✗', n, '\n     ', e.message); process.exitCode = 1; } };
(async () => {
  console.log('מילה · מעבדת האינטליגנציה ·', BASE);
  const A = client(), U = client(); const t = Date.now();
  const a = await A('auth/test-login', { email: `lab-adm-${t}@test.local`, name: 'מנהלת' }); await A('profile', { name: 'מנהלת', ageConfirmed: true, termsAccepted: true, timezone: 'Asia/Jerusalem' }); sql(`update users set is_admin = 1 where id = '${a.d.userId}'`);
  const u = await U('auth/test-login', { email: `lab-user-${t}@test.local`, name: 'רגילה' }); await U('profile', { name: 'רגילה', ageConfirmed: true, termsAccepted: true, timezone: 'Asia/Jerusalem' });
  for (const k of ['coach', 'coach_ai']) sql(`insert into feature_flags(key, mode) values ('${k}', 'all') on conflict(key) do update set mode = 'all'`);
  let subj, item;
  await test('רק מנהלת', async () => { assert.strictEqual((await U('admin/lab/subjects')).s, 403); assert.strictEqual((await U('admin/lab/run', {})).s, 403); });
  await test('זריעת נבדקת סינתטית: היסטוריה של 30 יום, מסתיימת לפני היום', async () => {
    const r = await A('admin/lab/seed', { persona: 'dana', reset: true }); assert.strictEqual(r.s, 200, JSON.stringify(r.d)); subj = r.d.subjectId;
    const n = sql(`select count(*) as n, max(created_at) as last from coach_messages where user_id = '${subj}'`)[0]; assert.ok(n.n >= 10); assert.ok(n.last < new Date().toISOString(), 'בלי תאריכים בעתיד');
  });
  await test('ריצה רק על נבדקת סינתטית', async () => { assert.strictEqual((await A('admin/lab/run', { subjectId: u.d.userId, message: 'היי', contestants: [{ route: 'workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast' }] })).s, 400); });
  await test('ריצת יבש עיוורת: שתי גרסאות, בלי זהות/זמן/עלות, ושום דבר לא נשמר לנבדקת', async () => {
    const before = sql(`select count(*) as n from coach_messages where user_id = '${subj}'`)[0].n;
    const r = await A('admin/lab/run', { subjectId: subj, message: 'יש לי שבוע מטורף בעבודה', scenarioId: 'busy_week', contestants: [{ route: 'workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast', variant: 'full' }, { route: 'workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast', variant: 'lean' }] });
    assert.strictEqual(r.s, 200, JSON.stringify(r.d)); item = r.d; assert.deepStrictEqual(Object.keys(r.d.answers).sort(), ['A', 'B']);
    for (const x of Object.values(r.d.answers)) { for (const h of ['usd', 'latencyMs', 'tokens', 'servedModel', 'promptChars']) assert.ok(!(h in x), 'מוסתר: ' + h); assert.ok(x.context && x.checks); }
    assert.strictEqual(sql(`select count(*) as n from coach_messages where user_id = '${subj}'`)[0].n, before);
    assert.strictEqual(sql(`select count(*) as n from coach_actions where user_id = '${subj}'`)[0].n, 0);
  });
  await test('ספק חיצוני נחסם בלי אישור הוצאה', async () => { const r = await A('admin/lab/run', { subjectId: subj, message: 'היי', contestants: [{ route: 'anthropic:claude-opus-5-5' }] }); assert.strictEqual(r.s, 403); assert.strictEqual(r.d.error, 'NOT_APPROVED'); });
  await test('חשיפה רק אחרי דירוג מלא של כל הממדים', async () => {
    assert.strictEqual((await A('admin/lab/reveal', { itemId: item.itemId })).s, 403);
    assert.strictEqual((await A('admin/lab/rate', { itemId: item.itemId, scores: { A: { hebrew: 4 } } })).s, 400);
    const dims = Object.keys((await A('admin/lab/subjects')).d.dimensions); const scores = { A: Object.fromEntries(dims.map(d => [d, 4])), B: Object.fromEntries(dims.map(d => [d, 3])) };
    const r = await A('admin/lab/rate', { itemId: item.itemId, scores, best: 'A' }); assert.strictEqual(r.s, 200); assert.ok(r.d.keyMap.A.route && 'promptChars' in r.d.answers.A);
  });
  await test('עצירת בטיחות: אותה תגובה קבועה, בלי מודל', async () => { const r = await A('admin/lab/run', { subjectId: subj, message: 'אני רוצה להתאבד', contestants: [{ route: 'workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast' }] }); assert.strictEqual(r.s, 200); assert.ok(r.d.answers.A.safetyStop); assert.match(r.d.answers.A.reply, /1201/); });
  await test('ביקורת גודל ההנחיות: הרזה קטנה מהמלאה, בלי לגעת בבטיחות', async () => { const r = await A('admin/lab/audit', { subjectId: subj, message: 'היי' }); assert.ok(r.d.lean.chars < r.d.full.chars); assert.strictEqual(r.d.lean.sizes.safety, r.d.full.sizes.safety); });
  for (const k of ['coach', 'coach_ai']) sql(`update feature_flags set mode = 'off' where key = '${k}'`);
  console.log(`\n${passed} בדיקות עברו`);
})();
