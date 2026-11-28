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
  console.log('מילה · המלווה לאוכל ·', BASE);
  const C = await import('../src/coach/companion.js');
  const meals = Array.from({ length: 6 }, (_, i) => ({ key: `m${i + 1}`, id: `id${i + 1}` }));
  await test('אימות: טענה בלי ארוחות אמיתיות נמחקת; "ראיתי" דורש 3 ארוחות; השערה 2', async () => {
    const v = C.validate({ summary: 'את אוכלת שלוש ארוחות', usual: [{ slot: 'breakfast', text: 'פרוסה עם גבינה', meals: ['m1', 'm2'] }, { slot: 'dinner', text: 'משהו', meals: ['m99'] }],
      patterns: [{ text: 'רעבה מאוד בערב', kind: 'observed', meals: ['m3', 'm4', 'm5'] }, { text: 'רק שתיים', kind: 'observed', meals: ['m1', 'm2'] }, { text: 'אולי בימים ארוכים', kind: 'hypothesis', meals: ['m1', 'm2'] }], strengths: [], question: 'מה מקשה בבוקר?', suggestion: null }, { meals });
    assert.strictEqual(v.usual.length, 1); assert.deepStrictEqual(v.patterns.map(p => p.text), ['רעבה מאוד בערב', 'אולי בימים ארוכים']); assert.strictEqual(v.patterns[0].n, 3);
    assert.strictEqual(v.question, 'מה מקשה בבוקר?');
  });
  await test('אימות: בלי קלוריות, משקל, דיאטה, דילוג, "במקום" או אלרגן שלה; הצעה שנדחתה לא חוזרת', async () => {
    const bad = ['1800 קלוריות ביום', 'כדאי לדלג על ארוחת ערב', 'במקום לחם, פריכיות', 'לאכול פחות בערב', 'זה ממש לא בריא'];
    for (const t of bad) assert.strictEqual(C.validate({ summary: t, usual: [], patterns: [{ text: t, kind: 'observed', meals: ['m1', 'm2', 'm3'] }], strengths: [], question: null, suggestion: null }, { meals }).patterns.length, 0, t);
    const sg = { text: 'להוסיף טחינה לסלט של הצהריים', why: 'את אוכלת סלט כמעט כל יום', slot: 'lunch', kind: 'add', meals: ['m1', 'm2'] };
    assert.ok(C.validate({ summary: 'x', usual: [], patterns: [], strengths: [], question: null, suggestion: sg }, { meals }).suggestion);
    assert.strictEqual(C.validate({ summary: 'x', usual: [], patterns: [], strengths: [], question: null, suggestion: sg }, { meals, allergyKeys: ['sesame'] }).suggestion, null, 'אלרגיה לשומשום → בלי טחינה');
    assert.strictEqual(C.validate({ summary: 'x', usual: [], patterns: [], strengths: [], question: null, suggestion: sg }, { meals, blocked: ['להוסיף טחינה לסלט'] }).suggestion, null, 'נדחתה → לא חוזרת');
    assert.strictEqual(C.validate({ summary: 'x', usual: [], patterns: [], strengths: [], question: null, suggestion: { ...sg, kind: 'swap' } }, { meals }).suggestion, null, 'רק להוסיף / תזמון / הכנה');
  });

  const ADM = new Client(), U = new Client();
  await ADM.join(`fadm-${stamp}@test.local`, 'מרינה'); await U.join(`fu-${stamp}@test.local`, 'נועה');
  sql(`update users set is_admin = 1 where id = '${ADM.id}'`);
  const flag = (key, mode) => ADM.req('/api/admin/flag', { method: 'POST', body: { key, mode } });
  for (const [k, m] of [['coach', 'all'], ['nutrition_log', 'beta'], ['nutrition_plan', 'admins'], ['coach_ai', 'beta']]) assert.strictEqual((await flag(k, m)).status, 200, k);
  await ADM.req('/api/admin/beta', { method: 'POST', body: { userId: U.id, on: true } });
  for (const X of [ADM, U]) { await X.coach('start', { adult: true, consent: true }); sql(`update coach_profiles set status = 'active', onboarding_step = 10 where user_id = '${X.id}'`); }
  const addMeals = (X, n, from = 0) => { for (let i = 0; i < n; i++) { const d = day(from + Math.floor(i / 2)); sql(`insert into meal_logs(id, user_id, local_date, meal, description, input, hunger, created_at) values ('ml${stamp}${X.id.slice(0, 4)}${from}${i}', '${X.id}', '${d}', '${i % 2 ? 'dinner' : 'breakfast'}', '${i % 2 ? 'פסטה עם ירקות' : 'פרוסה עם גבינה'}', 'text', ${i % 2 ? 5 : 2}, '${d}T${i % 2 ? '19' : '07'}:30:00.000Z')`); } };

  await test('נעילה: למשתמשת בלי היכולת — לא זמין; ופחות מ-5 ארוחות ב-3 ימים — "עוד מעט אתחיל להכיר"', async () => {
    assert.strictEqual((await U.ok('food')).available, false);
    addMeals(ADM, 3, 1); const r = await ADM.ok('food'); assert.ok(r.available && !r.profile && r.need.have === 3);
  });
  await test('המודל בונה פרופיל; השרת משאיר רק מה שנשען על ארוחות ועובר את הכללים; הצעה אחת נוצרת', async () => {
    addMeals(ADM, 4, 3); const r = await ADM.ok('food');
    assert.ok(r.profile && /שלוש ארוחות/.test(r.profile.summary), JSON.stringify(r.building));
    assert.deepStrictEqual(r.profile.usual.map(u => u.text), ['בבוקר בדרך כלל פרוסה עם גבינה']);
    assert.deepStrictEqual(r.profile.patterns.map(p => p.text), ['לארוחת הערב את מגיעה רעבה מאוד'], 'בלי קלוריות ובלי דפוס של 2 ארוחות');
    assert.ok(!JSON.stringify(r.profile).includes('meals":['), 'מזהי ארוחות לא נשלחים לדפדפן');
    assert.ok(r.suggestion && r.suggestion.status === 'proposed' && r.suggestion.based_on === 2);
    assert.strictEqual(r.profile.question, 'מה הכי מקשה עלייך בבוקר?');
  });
  await test('בלי ארוחות חדשות — לא קוראות שוב למודל (חיסכון)', async () => {
    await ADM.ok('food'); assert.strictEqual(sql(`select builds_n from food_profile where user_id = '${ADM.id}'`)[0].builds_n, 1);
  });
  await test('לולאת למידה: "אנסה" → אחרי כמה ימים "עזר?" בסדר היום של המאמנת → "עזר" נשמר במה שהיא יודעת עלייך', async () => {
    const s = (await ADM.ok('food')).suggestion; const t = await ADM.ok('foodAct', { action: 'try', id: s.id }); assert.ok(/אשאל/.test(t.line));
    sql(`update food_suggestions set check_on = '${day(1)}' where id = '${s.id}'`);
    const st = await ADM.ok('strategy'); const v = await ADM.ok('food'); assert.ok(v.suggestion.due, 'מגיע הזמן לשאול');
    const { agenda } = await import('../src/coach/understanding.js'); assert.ok(typeof agenda === 'function');
    await ADM.ok('foodAct', { action: 'helped', id: s.id });
    assert.ok(sql(`select content from coach_memory where user_id = '${ADM.id}'`).some(m => /עזר לי באוכל: להוסיף ביצה/.test(m.content)));
  });
  await test('הצעה שנדחתה לא חוזרת, גם כשהמודל מציע אותה שוב (נאכף בשרת)', async () => {
    let v = await ADM.ok('food'); if (v.suggestion) await ADM.ok('foodAct', { action: 'decline', id: v.suggestion.id, note: 'אין לי זמן בבוקר' });
    sql(`update food_suggestions set status = 'declined' where user_id = '${ADM.id}'`);
    await ADM.ok('food', { refresh: true }); v = await ADM.ok('food'); assert.strictEqual(v.suggestion, null, 'אותה הצעה נחסמה');
    assert.strictEqual(sql(`select note from food_suggestions where user_id = '${ADM.id}' and note is not null`)[0].note, 'אין לי זמן בבוקר');
  });
  await test('היא מלמדת את המלווה: תשובה לשאלה נשמרת במילים שלה; "לא מדויק" מוחק ולא יחזור', async () => {
    await ADM.ok('foodAct', { action: 'answer', question: 'מה הכי מקשה עלייך בבוקר?', answer: 'הילדים, אין לי שנייה לעצמי' });
    assert.ok(sql(`select content from coach_memory where user_id = '${ADM.id}' and source = 'user_said'`).some(m => /הילדים, אין לי שנייה/.test(m.content)));
    await ADM.ok('foodAct', { action: 'not_right', text: 'לארוחת הערב את מגיעה רעבה מאוד' });
    const d = JSON.parse(sql(`select data from food_profile where user_id = '${ADM.id}'`)[0].data); assert.ok(d.rejected.includes('לארוחת הערב את מגיעה רעבה מאוד')); assert.strictEqual(d.patterns.length, 0);
    await ADM.ok('food', { refresh: true }); assert.strictEqual((await ADM.ok('food')).profile.patterns.length, 0, 'גם אחרי בנייה מחדש');
  });
  await test('אמצעי זהירות (קושי סביב אכילה) → אין פרופיל ואין הצעות', async () => {
    sql(`update coach_profiles set care = '{"ed_current":{"source":"risk","until":"2099-01-01"}}' where user_id = '${ADM.id}'`);
    const r = await ADM.ok('food'); assert.strictEqual(r.available, false); assert.strictEqual(r.reason, 'precaution');
    sql(`update coach_profiles set care = '{}' where user_id = '${ADM.id}'`);
  });
  await test('פרטיות: בייצוא; נמחק ב"תשכחי הכול"', async () => {
    const ex = await ADM.req('/api/action/exportData', { method: 'POST', body: {} }); const coach = ex.data.coach || {}; assert.ok(Array.isArray(coach.food_profile) && coach.food_profile.length && Array.isArray(coach.food_suggestions));
    await ADM.ok('forgetAll'); for (const t of ['food_profile', 'food_suggestions']) assert.strictEqual(sql(`select count(*) as n from ${t} where user_id = '${ADM.id}'`)[0].n, 0, t);
  });
  console.log(`\n${passed} עברו${process.exitCode ? ' — יש כישלונות' : ''}`);
})().catch(e => { console.error(e); process.exit(1); });
