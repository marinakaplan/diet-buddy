/* בדיקות המאמנת, שלב 2: פרופיל הדרגתי, חוזה אישי, אסטרטגיה, אחריות אחרי פספוסים, מנוע יוזמה, מסך היום,
   סיכום שבועי מבוסס עובדות, תזונה (כולל נעילות), מעגל חברות, הפרדת פרטיות, הסכמות ושמירת מידע.
   רץ מול השרת המקומי עם ספק AI לבדיקות (npm run dev:local). הרצה: node tests/coach2.test.cjs */
const assert = require('assert');
const { execSync } = require('child_process');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const stamp = Date.now().toString(36);
const sql = (q) => JSON.parse(execSync(`npx wrangler d1 execute mila-db --local --config wrangler.local.toml --json --command ${JSON.stringify(q)}`, { cwd: __dirname + '/..', stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const addDays = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const nowHM = (plusMin = 0) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(new Date(Date.now() + plusMin * 60000));

class Client {
  constructor() { this.cookie = ''; }
  async req(path, { method = 'GET', body } = {}) {
    const go = () => fetch(BASE + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie, origin: BASE }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    let res; try { res = await go(); } catch (e) { await new Promise(r => setTimeout(r, 900)); res = await go(); }
    const sc = res.headers.get('set-cookie'); if (sc) { const m = sc.match(/mila_session=([^;]+)/); if (m) this.cookie = `mila_session=${m[1]}`; }
    let data = null; try { data = await res.json(); } catch { }
    return { status: res.status, data };
  }
  async join(email, name) {
    const r = await this.req('/api/auth/test-login', { method: 'POST', body: { email, name } }); assert.strictEqual(r.status, 200); this.id = r.data.userId;
    await this.req('/api/profile', { method: 'POST', body: { name, ageConfirmed: true, termsAccepted: true, timezone: 'Asia/Jerusalem' } });
  }
  async coach(name, body = {}) { return this.req(`/api/coach/${name}`, { method: 'POST', body }); }
  async ok(name, body) { const r = await this.coach(name, body); assert.strictEqual(r.status, 200, `${name}: ${JSON.stringify(r.data)}`); return r.data; }
  async act(name, body) { const r = await this.req(`/api/action/${name}`, { method: 'POST', body }); assert.strictEqual(r.status, 200, `${name}: ${JSON.stringify(r.data)}`); return r.data; }
  async st() { const r = await this.req('/api/coach/state'); assert.strictEqual(r.status, 200, JSON.stringify(r.data)); return r.data; }
  last(s, role = 'coach') { return [...s.messages].reverse().find(m => m.role === role); }
  async onboard({ focus = 'energy', why = 'רוצה יותר כוח לילדים', matters = 'המשפחה', style = 'boss' } = {}) {
    await this.ok('start', { adult: true, consent: true });
    await this.ok('send', { value: 'focus:' + focus }); await this.ok('send', { text: why }); await this.ok('send', { text: matters });
    await this.ok('send', { value: 'p:' + style }); await this.ok('send', { value: 'none' }); await this.ok('send', { value: 'sign' });
  }
}
let passed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ✓', name); } catch (e) { console.log('  ✗', name, '\n     ', e.message); process.exitCode = 1; throw e; } };

(async () => {
  console.log('מילה · בדיקות המאמנת, שלב 2 ·', BASE);
  const ADM = new Client(), A = new Client(), B = new Client(), C = new Client();
  await ADM.join(`adm2-${stamp}@test.local`, 'מנהלת'); await A.join(`a2-${stamp}@test.local`, 'רוני'); await B.join(`b2-${stamp}@test.local`, 'שירה'); await C.join(`c2-${stamp}@test.local`, 'טל');
  sql(`update users set is_admin = 1 where id = '${ADM.id}'`);
  const flag = (key, mode) => ADM.req('/api/admin/flag', { method: 'POST', body: { key, mode } });
  for (const k of ['coach', 'coach_ai', 'journey_weight', 'proactive', 'nutrition_log', 'group_coach', 'circle_plus']) await flag(k, 'beta');
  for (const k of ['ai_kill', 'ai_external']) await flag(k, 'off');
  for (const u of [A, B]) await ADM.req('/api/admin/beta', { method: 'POST', body: { userId: u.id, on: true } });

  await test('יכולות נעולות: בסביבת הבדיקות רק "רק אני", ולעולם לא בטא או כולן', async () => {
    assert.strictEqual((await flag('nutrition_photo', 'beta')).status, 409);
    assert.strictEqual((await flag('body_metrics', 'all')).status, 409);
    assert.strictEqual((await flag('cycle_context', 'admins')).status, 409, 'לא ממומש — נעול גם לבדיקה');
    assert.strictEqual((await flag('nutrition_estimates', 'beta')).status, 409, 'הערכת קלוריות (החלטת המייסדת): רק "רק אני"');
    assert.strictEqual((await flag('nutrition_photo', 'admins')).status, 200);
    assert.strictEqual((await flag('nutrition_plan', 'admins')).status, 200);
    assert.strictEqual((await flag('body_metrics', 'admins')).status, 200);
    const me = await A.req('/api/me'); assert.strictEqual(me.data.features.nutrition_photo, false, 'משתמשת בטא לא רואה יכולת נעולה');
  });
  await test('ייצור: יכולת נעולה כבויה תמיד (בדיקת יחידה על can)', async () => {
    const { can } = await import('../src/flags.js');
    const env = { APP_ENV: 'production', __flags: { nutrition_photo: 'admins', coach: 'all' }, DB: { prepare: () => ({ bind: () => ({ first: async () => null }) }) } };
    assert.strictEqual(await can(env, { id: 'x', is_admin: 1 }, 'nutrition_photo'), false);
    assert.strictEqual(await can({ ...env, APP_ENV: 'staging' }, { id: 'x', is_admin: 1 }, 'nutrition_photo'), true);
  });

  await test('היכרות → חוזה חתום, אסטרטגיה עם מטרה, מיקוד ונימוק לכל פעולה', async () => {
    await A.onboard({ focus: 'energy', why: 'אני גמורה כל יום ורוצה יותר כוח', matters: 'להיות נוכחת עם הילדים' });
    const s = await A.st();
    assert.ok(s.contract.signed_at); assert.strictEqual(s.strategy.goal, 'אני גמורה כל יום ורוצה יותר כוח');
    assert.strictEqual(s.strategy.focus.key, 'energy'); assert.ok(s.strategy.actions.length >= 1 && s.strategy.actions.every(a => a.why));
    assert.ok(s.strategyLog.length >= 1);
  });
  await test('פרופיל הדרגתי: שאלה אחת בכל פעם, והתשובה נשמרת בתחום הנכון', async () => {
    await flag('coach_ai', 'off');
    await A.ok('send', { text: 'היי' });
    let s = await A.st(); const q = A.last(s); assert.ok(q.meta.ask, 'נשאלה שאלת היכרות'); const domain = q.meta.ask;
    await A.ok('send', { text: 'בערב הכי קשה לי, אחרי העבודה' });
    s = await A.st(); const it = s.memory.find(m => m.domain === domain && /בערב/.test(m.text));
    assert.ok(it, 'נשמר בתחום ' + domain); assert.strictEqual(it.source, 'user_said'); assert.strictEqual(it.certainty, 'confirmed');
    assert.ok(s.profileView.coverage > 0);
    await flag('coach_ai', 'beta');
  });
  await test('המלצה מתחשבת במה שסיפרה: ערב קשה → בלי הרגלי ערב, עם נימוק שמצטט אותה', async () => {
    await A.ok('memoryAdd', { category: 'challenge', text: 'בערב הכי קשה לי, אין לי כוח' });
    const s = await A.ok('strategy');
    assert.ok(!s.actions.some(a => ['move_bed_22', 'food_no_sweets_evening', 'food_no_tv_snacks', 'move_no_phone_bed', 'food_cook_home'].includes(a.libraryId)), JSON.stringify(s.actions.map(a => a.libraryId)));
    assert.ok(s.actions.some(a => /בערב|ערב/.test(a.why)), 'הנימוק מתייחס לערב');
  });
  await test('הצעה שנדחתה לא חוזרת', async () => {
    await flag('coach_ai', 'off');
    let s = await A.st(); const p = s.actions.find(a => a.status === 'proposed' && a.tool === 'create_challenge');
    await A.ok('decide', { actionId: p.id, accept: false });
    await A.ok('send', { text: 'תציעי לי הרגל' });
    s = await A.st(); const p2 = s.actions.find(a => a.status === 'proposed' && a.tool === 'create_challenge');
    assert.ok(p2, 'יש הצעה חדשה'); assert.notStrictEqual(p2.label, p.label);
    await A.ok('decide', { actionId: p2.id, accept: true });
    await flag('coach_ai', 'beta');
  });
  let kid;
  await test('אחריות: 3 פספוסים באותו הרגל → בירור למה → גרסה קטנה + סיום, והישן לא יוצע שוב', async () => {
    const st = (await A.req('/api/state')).data; const k = Object.values(st.commitments).find(x => x.userId === A.id && x.status === 'active'); kid = k.id;
    const t = today(); const days = [addDays(t, -3), addDays(t, -2), addDays(t, -1)];
    sql(`update word_commitments set start_date = '${addDays(t, -3)}' where id = '${kid}'`);
    for (const d of days) sql(`insert or ignore into daily_obligations(id, commitment_id, user_id, local_date, status) values ('ob-${d}-${kid.slice(0, 6)}', '${kid}', '${A.id}', '${d}', 'open')`);
    sql(`update daily_obligations set outcome = 'miss', status = 'confirmed_miss', resolution_no = 1, resolved_at = '${new Date().toISOString()}' where commitment_id = '${kid}' and local_date in ('${days.join("','")}')`);
    sql(`delete from coach_proactive_log where user_id = '${A.id}' and kind = 'review'`);
    let s = await A.st(); const m = A.last(s); assert.ok(m.meta.review, 'נפתח בירור'); assert.match(m.text, /לא נמשיך לנסות את אותו דבר/);
    const big = m.meta.quick.find(q => q.value.endsWith(':big'));
    await A.ok('send', { value: big.value, label: big.label });
    s = await A.st(); const props = s.actions.filter(a => a.status === 'proposed');
    assert.ok(props.some(a => a.tool === 'create_challenge' && /גרסה קטנה|10 דקות|5,000|4 כוסות|3 דקות|ארוחה אחת|ירק בארוחה|23:00|מתוק אחד/.test(a.label + a.detail)), JSON.stringify(props.map(a => a.label)));
    assert.ok(props.some(a => a.tool === 'end_commitment'));
    assert.ok(sql(`select count(*) as n from coach_avoid where user_id = '${A.id}' and reason = 'failed_3'`)[0].n >= 1);
    assert.ok((await A.st()).strategy.barriers.some(b => /גדול מדי/.test(b)), 'הסיבה נכנסה לחסמים באסטרטגיה');
  });
  await test('חוזה אישי: עריכה, ושימוש בו ביום קשה — בלי האשמה', async () => {
    await A.ok('contract', { hardDay: 'גם צעד קטן הוא צעד' });
    await A.ok('checkin', { mood: 1 });
    const s = await A.st(); assert.match(A.last(s).text, /גם צעד קטן הוא צעד/); assert.doesNotMatch(A.last(s).text, /נכשלת|אכזבת/);
  });
  await test('מנוע יוזמה: פתיחת יום בשעה שבחרה, פעם אחת בלבד, לא בשעות שקטות ולא בהפסקה', async () => {
    sql(`delete from coach_proactive_log where user_id = '${A.id}'`);
    sql(`delete from coach_checkins where user_id = '${A.id}' and local_date = '${today()}'`);
    await A.ok('prefs', { checkinTime: nowHM(-2), quietStart: '03:00', quietEnd: '03:01', maxPerDay: 2 });
    const run = () => ADM.req('/api/admin/runProactive', { method: 'POST', body: { userId: A.id } });
    sql(`update coach_messages set created_at = '${new Date(Date.now() - 5 * 3600000).toISOString()}' where user_id = '${A.id}' and role = 'user'`);   // לא באמצע שיחה
    let r = await run(); assert.strictEqual(r.data.sent, 1, JSON.stringify(r.data)); assert.ok(['plan', 'follow_up', 'adjust', 'prepare', 'reconnect'].some(k => r.data.kinds[k]), JSON.stringify(r.data));
    assert.ok(sql(`select count(*) as n from proactive_decisions where user_id = '${A.id}' and decision = 'send' and purpose is not null`)[0].n >= 1, 'ההחלטה נרשמה עם מטרה');
    let s = await A.st(); const m = A.last(s); assert.strictEqual(m.source, 'proactive'); assert.doesNotMatch(m.text, /קלוריות|ק"ג|משקל/); assert.ok(m.meta.why, 'יש הסבר למה נשלח');
    r = await run(); assert.ok(!r.data.sent, 'לא שולחות פעמיים');
    sql(`delete from coach_proactive_log where user_id = '${A.id}'`);
    await A.ok('prefs', { quietStart: '00:00', quietEnd: '23:59' }); r = await run(); assert.ok(!r.data.sent, 'שעות שקטות'); assert.ok(r.data.reasons['שעות שקטות'], JSON.stringify(r.data));
    await A.ok('prefs', { quietStart: '03:00', quietEnd: '03:01', pauseDays: 2 }); r = await run(); assert.ok(!r.data.sent, 'הפסקה');
    await A.ok('prefs', { resume: true, proactive: { morning: false } }); r = await run(); assert.ok(!r.data.sent, 'סוג כבוי');
    await A.ok('prefs', { proactive: { morning: true } });
  });
  await test('האטה: 3 פניות בלי תשובה → לא שולחות פתיחת יום', async () => {
    sql(`delete from coach_proactive_log where user_id = '${A.id}'`);
    for (const d of [-3, -2, -1]) sql(`insert into coach_proactive_log(user_id, local_date, kind, responded, created_at) values ('${A.id}', '${addDays(today(), d)}', 'morning', 0, '${new Date(Date.now() + d * 86400000).toISOString()}')`);
    const r = await ADM.req('/api/admin/runProactive', { method: 'POST', body: { userId: A.id } }); assert.ok(!r.data.sent, JSON.stringify(r.data));
    sql(`delete from coach_proactive_log where user_id = '${A.id}'`);
  });
  await test('מסך היום: כרטיס לפי השעה והמצב, וחזרה אחרי הפסקה', async () => {
    let r = await A.req('/api/coach/today'); assert.strictEqual(r.status, 200); assert.ok(['morning', 'midday', 'evening'].includes(r.data.phase), r.data.phase); assert.ok(r.data.title && r.data.actions.length);
    sql(`update coach_profiles set last_active_date = '${addDays(today(), -5)}' where user_id = '${A.id}'`);
    r = await A.req('/api/coach/today'); assert.strictEqual(r.data.phase, 'return'); assert.match(r.data.text, /טוב שחזרת/);
    r = await A.req('/api/coach/today'); assert.notStrictEqual(r.data.phase, 'return', 'אחרי שחזרה — חוזר לרגיל');
  });
  await test('סיכום שבועי: כל תובנה נשענת על עובדה אמיתית; מזהים מומצאים נזרקים', async () => {
    const w = await A.ok('weekly', { force: true });
    if (!w.enough) { assert.match(w.text, /אין לי מספיק מידע/); return; }
    const ids = new Set(w.facts.map(f => f.id));
    for (const [k, v] of Object.entries(w.sections)) for (const it of (Array.isArray(v) ? v : v ? [v] : [])) { assert.ok(it.facts.length && it.facts.every(id => ids.has(id)), `${k}: ${JSON.stringify(it)}`); assert.doesNotMatch(it.text, /בדיקה: דפוס/); }
  });
  await test('סיכום שבועי בלי מספיק נתונים — אומרת את זה', async () => {
    await B.onboard({ style: 'friend' });
    const w = await B.ok('weekly', { force: true }); assert.strictEqual(w.enough, false); assert.match(w.text, /אין לי מספיק מידע/);
  });
  await test('תזונה: ארוחה שמורה ורישום מהיר', async () => {
    const r = await A.ok('savedAdd', { name: 'בוקר רגיל', description: 'יוגורט, גרנולה ופרי', meal: 'breakfast' });
    await A.ok('savedUse', { id: r.id }); const s = await A.st(); assert.ok(s.meals.some(m => m.source === 'saved' && /גרנולה/.test(m.text)));
  });
  await test('תמונת ארוחה (נעול): רק מנהלת בסביבת הבדיקות, רק בהסכמה, ובלי ערכים תזונתיים', async () => {
    const img = { mime: 'image/jpeg', b64: Buffer.from('fake-image').toString('base64') };
    assert.strictEqual((await A.coach('mealPhoto', img)).status, 403, 'משתמשת בטא חסומה');
    await ADM.onboard();
    assert.strictEqual((await ADM.coach('mealPhoto', img)).data.error, 'CONSENT');
    await ADM.ok('consent', { kind: 'meal_photos', granted: true });
    const r = await ADM.ok('mealPhoto', img); assert.deepStrictEqual(r.items, ['ביצים', 'רוטב עגבניות', 'לחם']);
    await ADM.ok('mealFromItems', { items: [...r.items, 'סלט'], meal: 'lunch', fromPhoto: true });
    const s = await ADM.st(); assert.ok(s.meals.some(m => m.source === 'photo_ai' && /סלט/.test(m.text)));
    assert.ok(!JSON.stringify(s.meals).match(/calor|קלורי/));
  });
  await test('מדדי גוף (נעול): גם לבדיקה דורש אישור מקצועי לכל משתמשת, ופעם בשבוע לכל היותר', async () => {
    assert.strictEqual((await ADM.coach('metricAdd', { kind: 'weight', value: 70 })).data.error, 'NOT_CLEARED');
    await ADM.req('/api/admin/metricsClear', { method: 'POST', body: { userId: ADM.id, by: 'דיאטנית קלינית (בדיקה)' } });
    await ADM.ok('metricAdd', { kind: 'weight', value: 70 });
    assert.strictEqual((await ADM.coach('metricAdd', { kind: 'weight', value: 69 })).status, 400);
    assert.strictEqual((await A.coach('metrics')).status, 403);
  });
  let cid;
  await test('מעגל: פוסטים, תמיכה, תגובות, תיאום עם "אני באה", ובלי מספרי משקל', async () => {
    const c = await A.act('createCircle', { name: 'הבנות' }); cid = c.circleId;
    await B.act('acceptInvite', { token: c.inviteToken });
    const bad = await A.coach('circlePost', { circleId: cid, kind: 'win', text: 'ירדתי 2 קילו השבוע!' }); assert.strictEqual(bad.status, 400);
    await A.ok('circlePost', { circleId: cid, kind: 'win', text: 'הלכתי 4 ימים ברצף' });
    const sup = await A.ok('circlePost', { circleId: cid, kind: 'support', text: 'קשה לי היום, צריכה חיזוק' });
    assert.ok(sql(`select count(*) as n from notifications where user_id = '${B.id}' and type = 'circle_support'`)[0].n >= 1, 'שירה קיבלה התראה');
    await B.ok('circleReply', { postId: sup.postId, text: 'את מדהימה, יאללה הליכה קצרה' });
    assert.ok(sql(`select count(*) as n from notifications where user_id = '${A.id}' and type = 'circle_reply'`)[0].n >= 1);
    const plan = await B.ok('circlePost', { circleId: cid, kind: 'plan', text: 'הליכה ביום שלישי בפארק?', when: 'שלישי 19:00' });
    await A.ok('circleRsvp', { postId: plan.postId, status: 'in' });
    const f = await A.ok('circleFeed', { circleId: cid });
    const pp = f.posts.find(p => p.id === plan.postId); assert.strictEqual(pp.rsvps[0].status, 'in'); assert.strictEqual(pp.meta.when, 'שלישי 19:00');
    assert.strictEqual(f.posts.find(p => p.id === sup.postId).replies.length, 1);
    assert.strictEqual((await C.coach('circleFeed', { circleId: cid })).status, 403, 'מי שלא בקבוצה לא רואה');
  });
  await test('המאמנת של הקבוצה: עונה לשאלה, מסכמת שבוע ומציעה הרגל משותף שאפשר להצטרף אליו', async () => {
    const q = await A.ok('circlePost', { circleId: cid, kind: 'question', text: 'איך נשמור על המומנטום בסופ"ש?' });
    let f = await B.ok('circleFeed', { circleId: cid });
    const qp = f.posts.find(p => p.id === q.postId); assert.ok(qp.replies.some(r => r.coach), 'המאמנת ענתה');
    const sum = f.posts.find(p => p.coach && p.kind === 'coach'); assert.ok(sum, 'יש סיכום שבועי'); assert.ok(sum.meta.suggest);
    f = await A.ok('circleFeed', { circleId: cid }); assert.strictEqual(f.posts.filter(p => p.coach && p.kind === 'coach').length, 1, 'סיכום אחד בשבוע');
    const j = await B.ok('circleJoin', { postId: sum.id }); assert.ok(j.defId || j.commitmentId);
  });
  await test('שותפת מחויבות בהסכמה הדדית, והתחייבות זוגית שנכנסת לשתיהן', async () => {
    const r = await A.ok('buddyRequest', { circleId: cid, userId: B.id });
    let f = await B.ok('circleFeed', { circleId: cid }); assert.strictEqual(f.buddies[0].status, 'pending');
    await B.ok('buddyRespond', { id: r.id, accept: true });
    f = await A.ok('circleFeed', { circleId: cid }); assert.strictEqual(f.buddies[0].status, 'active'); assert.strictEqual(f.buddies[0].partner, 'שירה');
    const before = (await B.req('/api/state')).data; const nB = Object.values(before.commitments).filter(k => k.userId === B.id && k.status === 'active').length;
    const p = await A.ok('pairPropose', { buddyId: r.id, libraryId: 'food_8_water', days: 14 });
    const res = await B.ok('pairRespond', { id: p.id, accept: true });
    const after = (await B.req('/api/state')).data; const nB2 = Object.values(after.commitments).filter(k => k.userId === B.id && k.status === 'active').length;
    assert.strictEqual(nB2, nB + 1, JSON.stringify(res));
  });
  await test('הפרדה מוחלטת: שום דבר מהמאמנת האישית לא מגיע לקבוצה', async () => {
    await A.ok('memoryAdd', { category: 'family', text: 'סוד-פרטי-בפרופיל' });
    await A.ok('mealAdd', { text: 'ארוחה-פרטית-מאוד' });
    await A.ok('checkin', { mood: 3, note: 'הערה-פרטית-בבדיקה' });
    const f = JSON.stringify(await B.ok('circleFeed', { circleId: cid })); const st = JSON.stringify((await B.req('/api/state')).data);
    for (const s of ['סוד-פרטי-בפרופיל', 'ארוחה-פרטית-מאוד', 'הערה-פרטית-בבדיקה', 'אני גמורה כל יום']) { assert.ok(!f.includes(s), 'פיד: ' + s); assert.ok(!st.includes(s), 'מצב: ' + s); }
  });
  await test('הסכמה: ביטול "מידע בריאותי" מוחק את מה שנשמר בתחום הזה', async () => {
    await A.ok('consent', { kind: 'health_info', granted: true });
    await A.ok('memoryAdd', { category: 'health_note', text: 'לוקחת תרופה לבלוטת התריס' });
    assert.ok((await A.st()).memory.some(m => m.domain === 'health_note'));
    await A.ok('consent', { kind: 'health_info', granted: false });
    assert.ok(!(await A.st()).memory.some(m => m.domain === 'health_note'));
  });
  await test('שמירת מידע: הודעות ישנות מ-180 יום נמחקות אוטומטית', async () => {
    sql(`insert into coach_messages(id, user_id, role, content, source, created_at) values ('old-${stamp}', '${A.id}', 'coach', 'ישן', 'rules', '${new Date(Date.now() - 200 * 86400000).toISOString()}')`);
    const r = await ADM.req('/api/admin/retention', { method: 'POST', body: {} }); assert.ok(r.data.coach_messages >= 1);
    assert.strictEqual(sql(`select count(*) as n from coach_messages where id = 'old-${stamp}'`)[0].n, 0);
  });
  await test('איכות AI בניהול: כל קריאה נרשמת בלי תוכן', async () => {
    const r = await ADM.req('/api/admin/coach'); assert.ok(r.data.quality.length >= 1); assert.ok(!JSON.stringify(r.data.quality).includes('סוד'));
  });
  await test('כללים: רגע רגשי מקבל הכרה, לא שאלת היכרות ולא נושא לבדיקה', async () => {
    await flag('coach_ai', 'off');
    await A.ok('send', { text: 'יום מחורבן. מטופלת נפטרה לי במשמרת.' });
    const r = A.last(await A.st());
    assert.match(r.text, /קשה|איתך/); assert.ok(!/כדי להכיר אותך|לבדוק אם השינוי/.test(r.text), r.text);
  });
  await test('כללים: אירוע מתקרב → הצעה לרשום אותו (כלי מאומת, לא רק מילים)', async () => {
    await A.ok('send', { text: 'בשישי יש לנו ארוחת ערב גדולה אצל ההורים' });
    const s = await A.st(); assert.ok(s.actions.some(a => a.tool === 'add_plan' && a.status === 'proposed'), JSON.stringify(s.actions.map(a => a.tool)));
  });
  await test('נימוק להצעה: דוגמה מההנחיות ("למה עכשיו") לא נחשבת נימוק — המנוע ממלא נימוק אמיתי', async () => {
    await flag('coach_ai', 'beta');
    sql(`delete from coach_actions where user_id = '${A.id}' and status = 'proposed'`);
    await A.ok('send', { text: 'תציעי לי הרגל, reason-placeholder' });
    const row = sql(`select args from coach_actions where user_id = '${A.id}' and tool = 'create_challenge' order by created_at desc limit 1`)[0];
    assert.ok(row, 'אין הצעה'); const a = JSON.parse(row.args); assert.ok(a.reason && a.reason !== 'למה עכשיו' && a.reason.length >= 6, a.reason);
  });
  await test('מה שהיא אמרה במפורש נשמר כ"אמרת לי", לא כניחוש של המאמנת', async () => {
    await A.ok('send', { text: 'אני אוהבת לקום מוקדם' });
    const mem = (await A.st()).memory; const inf = mem.filter(m => m.source === 'coach_inferred');
    assert.ok(!inf.some(m => /אוהבת לקום מוקדם/.test(m.text)), JSON.stringify(inf));
  });
  for (const k of ['coach', 'coach_ai', 'journey_weight', 'proactive', 'nutrition_log', 'group_coach', 'circle_plus', 'nutrition_photo', 'nutrition_plan', 'body_metrics']) await flag(k, 'off');
  console.log(`\n${passed} בדיקות עברו`);
})().catch((e) => { if (!/assert|expected|!==|==/i.test(String(e && e.message))) console.error(e); process.exitCode = 1; });
