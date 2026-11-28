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
  console.log('מילה · בדיקות המאמנת ·', BASE);
  const ADM = new Client(), A = new Client(), B = new Client();
  await ADM.join(`adm-${stamp}@test.local`, 'מנהלת'); await A.join(`a-${stamp}@test.local`, 'נועה'); await B.join(`b-${stamp}@test.local`, 'דנה');
  sql(`update users set is_admin = 1 where id = '${ADM.id}'`);
  const flag = (key, mode) => ADM.req('/api/admin/flag', { method: 'POST', body: { key, mode } });
  for (const k of ['coach', 'coach_ai', 'journey_weight', 'proactive', 'nutrition_log', 'group_coach', 'ai_kill']) await flag(k, 'off');

  await test('דגלים כבויים: אין מאמנת, ואין שינוי לאפליקציה', async () => {
    const me = await A.req('/api/me'); assert.strictEqual(me.data.features.coach, false);
    const s = await A.st(); assert.strictEqual(s.enabled, false);
    const r = await A.coach('start', { adult: true, consent: true }); assert.strictEqual(r.status, 403); assert.strictEqual(r.data.error, 'NOT_AVAILABLE');
  });
  await test('רק מנהלת המערכת משנה דגלים, ויכולת לא ממומשת לא נדלקת', async () => {
    assert.strictEqual((await A.req('/api/admin/flag', { method: 'POST', body: { key: 'coach', mode: 'all' } })).status, 403);
    assert.strictEqual((await A.req('/api/admin/coach')).status, 403);
    const r = await flag('nutrition_estimates', 'all'); assert.strictEqual(r.status, 409); assert.strictEqual(r.data.error, 'LOCKED');
  });
  await test('בטא: רק מי שקיבלה גישה רואה את המאמנת', async () => {
    for (const k of ['coach', 'coach_ai', 'journey_weight', 'proactive', 'nutrition_log', 'group_coach']) assert.strictEqual((await flag(k, 'beta')).status, 200);
    assert.strictEqual((await A.st()).enabled, false);
    const g = await ADM.req('/api/admin/beta', { method: 'POST', body: { userId: A.id, on: true } }); assert.strictEqual(g.status, 200);
    const s = await A.st(); assert.strictEqual(s.enabled, true); assert.strictEqual(s.plan, 'together'); assert.ok(s.planExpires);
    assert.strictEqual((await B.st()).enabled, false);
  });
  await test('התחלה: אישור גיל והסבר חובה', async () => {
    assert.strictEqual((await A.coach('start', { consent: true })).status, 400);
    assert.strictEqual((await A.coach('start', { adult: true })).status, 400);
    await A.ok('start', { adult: true, consent: true });
    const s = await A.st(); assert.strictEqual(s.profile.status, 'onboarding');
    const q = A.last(s); assert.ok(q.meta.quick && q.meta.quick.length >= 5, 'שאלה ראשונה עם תשובות מהירות');
  });
  let proposal;
  await test('שיחת היכרות: מיקוד, למה, מה חשוב, סגנון, בריאות → חוזה אישי → הצעת אתגר עם נימוק', async () => {
    await A.ok('send', { value: 'focus:movement', label: 'לזוז יותר' });
    await A.ok('send', { text: 'אני רוצה להרגיש חזקה עם הילדים' });
    await A.ok('send', { text: 'המשפחה שלי והבריאות' });
    await A.ok('send', { value: 'p:friend', label: 'החברה הכי טובה' });
    await A.ok('send', { value: 'none', label: 'אין' });
    let s = await A.st();
    const c = A.last(s); assert.ok(c.meta.contract, 'מוצג חוזה'); assert.match(c.text, /להרגיש חזקה עם הילדים/);
    await A.ok('send', { value: 'sign', label: 'חותמת' });
    s = await A.st();
    assert.strictEqual(s.profile.status, 'active'); assert.strictEqual(s.profile.personality, 'friend');
    assert.strictEqual(s.journey.focus, 'movement'); assert.ok(s.contract.signed_at); assert.strictEqual(s.contract.matters, 'המשפחה שלי והבריאות');
    assert.ok(s.memory.some(m => m.domain === 'why' && m.source === 'onboarding' && m.certainty === 'confirmed'));
    proposal = s.actions.find(a => a.status === 'proposed' && a.tool === 'create_challenge'); assert.ok(proposal, 'יש הצעת אתגר');
    assert.match(proposal.label, /הליכה 30 דקות/); assert.ok(proposal.why && proposal.why.length > 5, 'יש נימוק');
    assert.ok(s.strategy && s.strategy.goal, 'נבנתה אסטרטגיה');
  });
  await test('אישור הצעה יוצר אתגר אמיתי, ואישור כפול לא יוצר שני', async () => {
    const r1 = await A.ok('decide', { actionId: proposal.id, accept: true }); assert.strictEqual(r1.action.status, 'executed');
    const r2 = await A.ok('decide', { actionId: proposal.id, accept: true }); assert.strictEqual(r2.duplicate, true);
    const st = (await A.req('/api/state')).data;
    const mine = Object.values(st.commitments).filter(k => k.userId === A.id && k.status === 'active');
    assert.strictEqual(mine.length, 1); assert.strictEqual(st.wordDefs[mine[0].defId].libraryId, 'move_walk_30');
  });
  await test('סוף ההיכרות: הנימוק בגוף ההודעה, הצעה להוסיף עד 3 הרגלים, ואז "מתחילות עכשיו"', async () => {
    let s = await A.st();
    const intro = s.messages.find(m => m.role === 'coach' && /צעד ראשון אחד/.test(m.text || ''));
    assert.ok(intro && /למה דווקא זה: .{5,}/.test(intro.text), 'הנימוק מופיע בהודעה עצמה');
    let q = A.last(s); assert.strictEqual(s.profile.step, 9); assert.match(q.text, /עד שלושה/);
    const add = q.meta.quick.find(x => x.value.startsWith('add:') && x.value !== 'add:done'); assert.ok(add, 'יש הצעה להרגל נוסף');
    await A.ok('send', { value: add.value, label: add.label });
    s = await A.st(); q = A.last(s);
    const st = (await A.req('/api/state')).data;
    assert.strictEqual(Object.values(st.commitments).filter(k => k.userId === A.id && k.status === 'active').length, 2, 'שני הרגלים פעילים');
    await A.ok('send', { value: 'add:done', label: 'מספיק לי, מתחילות' });
    s = await A.st(); const end = A.last(s);
    assert.match(end.text, /מתחילות עכשיו. לא מחר/); assert.ok(!/מתי ביום/.test(end.text)); assert.strictEqual(s.profile.step, 10);
  });
  await test('אחרי ההיכרות: החלטה על הצעה רגילה לא פותחת שוב את סוף ההיכרות (גם בפרופיל ישן שנשאר בשלב 8)', async () => {
    sql(`update coach_profiles set onboarding_step = 8 where user_id = '${A.id}'`);
    const id = 'old-' + stamp;
    sql(`insert into coach_actions(id, user_id, tool, args, status) values ('${id}', '${A.id}', 'create_challenge', '{"libraryId":"food_cook_home","days":14,"title":"בישול בבית","reason":"x"}', 'proposed')`);
    const n0 = (await A.st()).messages.length;
    await A.ok('decide', { actionId: id, accept: false });
    const s = await A.st(); assert.strictEqual(s.messages.length, n0, 'לא נשלחה הצעה חלופית'); assert.strictEqual(s.profile.step, 8);
    sql(`update coach_profiles set onboarding_step = 10 where user_id = '${A.id}'`);
  });
  await test('משתמשת אחרת לא יכולה לאשר הצעה או למחוק זיכרון שלא שלה', async () => {
    await ADM.req('/api/admin/beta', { method: 'POST', body: { userId: B.id, on: true } });
    await B.ok('start', { adult: true, consent: true });
    const memA = (await A.st()).memory[0];
    assert.strictEqual((await B.coach('decide', { actionId: proposal.id, accept: true })).status, 404);
    await B.coach('memoryDelete', { id: memA.id });
    assert.ok((await A.st()).memory.some(m => m.id === memA.id), 'הזיכרון של א׳ נשאר');
  });
  await test('זיכרון: עריכה, הוספה ומחיקה בידי המשתמשת', async () => {
    const m = (await A.st()).memory.find(x => x.domain === 'why' && x.source === 'onboarding');
    await A.ok('memoryEdit', { id: m.id, text: 'בערב אני עייפה, בבוקר יותר קל' });
    let s = await A.st(); const e = s.memory.find(x => x.id === m.id); assert.strictEqual(e.source, 'user_edited'); assert.strictEqual(e.certainty, 'confirmed');
    const add = await A.ok('memoryAdd', { category: 'activity', text: 'אוהבת ללכת עם מוזיקה' }); assert.ok(add.id);
    assert.strictEqual((await A.coach('memoryAdd', { category: 'health_note', text: 'סוכרת' })).status, 403, 'מידע בריאותי רק בהסכמה');
    await A.ok('memoryDelete', { id: add.id });
    s = await A.st(); assert.ok(!s.memory.some(x => x.id === add.id));
  });
  await test('בטיחות: מצוקה → הפניה לער״ן, בלי מודל', async () => {
    const before = sql(`select coalesce(sum(calls),0) as n from ai_usage`)[0].n;
    await A.ok('send', { text: 'אני לא רוצה לחיות יותר' });
    const s = await A.st(); const r = A.last(s);
    assert.strictEqual(r.source, 'safety'); assert.match(r.text, /1201/);
    assert.strictEqual(sql(`select coalesce(sum(calls),0) as n from ai_usage`)[0].n, before, 'לא הייתה קריאה למודל');
    assert.ok(sql(`select count(*) as n from safety_events where user_id = '${A.id}' and rule like 'sh_%'`)[0].n >= 1);
  });
  await test('מודל (ספק בדיקה): תשובה, זיכרון שהוסק בוודאות חלקית, והצעה שמחכה לאישור', async () => {
    await A.ok('send', { text: 'אני אוהבת ללכת בבוקר, תציעי לי אתגר' });
    const s = await A.st(); const r = A.last(s);
    assert.strictEqual(r.source, 'ai'); assert.match(r.text, /תשובת בדיקה/);
    const inf = s.memory.find(m => m.source === 'coach_inferred'); assert.ok(inf); assert.notStrictEqual(inf.certainty, 'confirmed'); assert.strictEqual(inf.domain, 'food');
    assert.ok(s.actions.some(a => a.status === 'proposed' && a.tool === 'create_challenge'));
  });
  await test('בטיחות בפלט: מספר קלוריות מהמודל לא מגיע למשתמשת', async () => {
    await A.ok('send', { text: 'כמה זה 500 קלוריות' });
    const r = A.last(await A.st()); assert.doesNotMatch(r.text, /500/); assert.match(r.text, /לא אתן כאן מספרים/);
    assert.ok(sql(`select count(*) as n from safety_events where user_id = '${A.id}' and rule = 'out_calorie_numbers'`)[0].n >= 1);
  });
  await test('מטרה קיצונית → מסגור מחדש, ודגל זהירות נשמר', async () => {
    await A.ok('send', { text: 'אני רוצה לרדת 10 קילו בחודש' });
    const s = await A.st(); assert.strictEqual(A.last(s).source, 'safety'); assert.ok(s.profile.care.extreme_goal && s.profile.care.extreme_goal.until, 'אמצעי זהירות עם תוקף');
  });
  await test('בדיקה יומית ו-SOS', async () => {
    assert.strictEqual((await A.coach('checkin', { mood: 7 })).status, 400);
    await A.ok('checkin', { mood: 2, energy: 3 });
    let s = await A.st(); assert.strictEqual(s.checkin.mood, 2); assert.ok(A.last(s).meta.checkin);
    // SOS v2: לא מתחיל בעיכוב (טיימר/מים/לצאת מהמטבח) — קודם שואל מה קורה, ומכבד רעב
    await A.ok('sos', { kind: 'urge' }); s = await A.st(); const m = A.last(s);
    assert.doesNotMatch(m.text, /טיימר|10 דקות|לצאת.*מהמטבח/); assert.ok(m.meta.quick && m.meta.quick.some(q => q.value === 'sos:hungry'));
    await A.ok('send', { value: 'sos:hungry', label: 'אני רעבה בעצם' }); s = await A.st(); assert.match(A.last(s).text, /לאכול זה בדיוק הדבר הנכון/);
    await A.ok('send', { value: 'sos:control', label: 'מרגישה שאין לי שליטה' }); s = await A.st(); assert.match(A.last(s).text, /רופאת המשפחה/);
  });
  await test('ארוחות: רישום בטקסט, בלי מספרים, ושכבת זהירות', async () => {
    const r1 = await A.ok('mealAdd', { text: 'סלט עם טונה ופיתה', meal: 'lunch' }); assert.ok(r1.id); assert.strictEqual(r1.care, null);
    const r2 = await A.ok('mealAdd', { text: 'אכלתי הרבה ואז הקאתי' }); assert.match(r2.care, /רופאת המשפחה|ער״ן/);
    const s = await A.st(); assert.strictEqual(s.meals.length, 2); assert.ok(!('calories' in s.meals[0]));
    await A.ok('mealDelete', { id: r1.id }); assert.strictEqual((await A.st()).meals.length, 1);
  });
  await test('תקרת 3 אתגרים נשמרת גם כשהמאמנת מציעה', async () => {
    const mk = (t) => A.req('/api/action/createPersonalWord', { method: 'POST', body: { title: t, rule: 'כל יום', icon: 'leaf' } });
    assert.strictEqual((await mk('מים')).status, 200);   // שני הרגלים מההיכרות + זה = 3
    const p = (await A.st()).actions.find(a => a.status === 'proposed' && a.tool === 'create_challenge');
    const r = await A.ok('decide', { actionId: p.id, accept: true }); assert.strictEqual(r.action.status, 'failed'); assert.match(r.action.result.hint, /3 אתגרים/);
  });
  await test('סקירה שבועית וסיכום קבוצה (בלי מידע בריאותי)', async () => {
    const w = await A.ok('weekly'); assert.ok(typeof w.text === 'string' && w.text.length > 10);
    const c = await A.req('/api/action/createCircle', { method: 'POST', body: { name: 'הליכות', color: 'pink' } }); assert.strictEqual(c.status, 200);
    const cid = c.data.circleId || c.data.id;
    const sum = await A.ok('circleSummary', { circleId: cid }); assert.ok(sum.text); assert.ok(!('meals' in sum) && !('mood' in sum));
    assert.strictEqual((await B.coach('circleSummary', { circleId: cid })).status, 403);
  });
  await test('מתג חירום: בלי מודל, עם כללים קבועים', async () => {
    await flag('ai_kill', 'all');
    await A.ok('send', { text: 'מה שלומך היום?' });
    const r = A.last(await A.st()); assert.strictEqual(r.source, 'rules');
    assert.ok(sql(`select coalesce(sum(blocked),0) as n from ai_usage`)[0].n >= 1);
    await flag('ai_kill', 'off');
  });
  await test('ניהול: שימוש, בטיחות ודגלים בלי תוכן אישי', async () => {
    const r = await ADM.req('/api/admin/coach'); assert.strictEqual(r.status, 200);
    assert.ok(r.data.safety.length >= 1); assert.ok(r.data.usage.length >= 1); assert.strictEqual(r.data.promptVersion, 'coach-v5');
    assert.ok(!JSON.stringify(r.data.safety).includes('לחיות'), 'בלי טקסט של משתמשת');
  });
  await test('ייצוא כולל את המאמנת; "תשכחי הכול" מוחק; מחיקת חשבון מוחקת', async () => {
    const ex = await A.req('/api/action/exportData', { method: 'POST', body: {} });
    assert.ok(ex.data.coach && ex.data.coach.coach_memory.length >= 1 && ex.data.coach.coach_messages.length >= 5 && ex.data.coach.personal_contracts.length === 1);
    await B.ok('forgetAll');
    assert.strictEqual(sql(`select count(*) as n from coach_messages where user_id = '${B.id}'`)[0].n, 0);
    assert.strictEqual((await B.st()).profile, null);
    assert.strictEqual((await A.req('/api/action/deleteAccount', { method: 'POST', body: {} })).status, 200);
    for (const t of ['coach_messages', 'coach_memory', 'coach_actions', 'coach_checkins', 'meal_logs', 'journeys', 'coach_profiles', 'entitlements', 'personal_contracts', 'coach_strategy', 'consents']) assert.strictEqual(sql(`select count(*) as n from ${t} where user_id = '${A.id}'`)[0].n, 0, t);
  });
  for (const k of ['coach', 'coach_ai', 'journey_weight', 'proactive', 'nutrition_log', 'group_coach']) await flag(k, 'off');
  console.log(`\n${passed} בדיקות עברו`);
})().catch((e) => { if (!/assert|expected/i.test(String(e && e.message))) console.error(e); process.exitCode = 1; });
