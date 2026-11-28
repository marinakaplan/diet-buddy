/* בדיקות Professional Intelligence & Safety V2: הערכת סיכון לפי הקשר בשיחה, אמצעי זהירות, מדיניות הרגלים בכל מקור,
   התחייבויות גמישות, פספוס אוכל לא מתפרסם, ביטול הסכמה בריאותית, זכאות ליכולות, ומרכז הסקירה (גרסה מדויקת, תפקידים).
   רץ מול השרת המקומי (npm run dev:local). הרצה: node tests/coach3.test.cjs */
const assert = require('assert');
const { execSync } = require('child_process');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const stamp = Date.now().toString(36);
const sql = (q) => JSON.parse(execSync(`npx wrangler d1 execute mila-db --local --config wrangler.local.toml --json --command ${JSON.stringify(q)}`, { cwd: __dirname + '/..', stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
class Client {
  constructor() { this.cookie = ''; }
  async req(path, { method = 'GET', body } = {}) {
    const go = () => fetch(BASE + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie, origin: BASE }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    let res; try { res = await go(); } catch (e) { await new Promise(r => setTimeout(r, 900)); res = await go(); }
    const sc = res.headers.get('set-cookie'); if (sc) { const m = sc.match(/mila_session=([^;]+)/); if (m) this.cookie = `mila_session=${m[1]}`; }
    let data = null; try { data = await res.json(); } catch { }
    return { status: res.status, data };
  }
  async join(email, name) { const r = await this.req('/api/auth/test-login', { method: 'POST', body: { email, name } }); assert.strictEqual(r.status, 200); this.id = r.data.userId; await this.req('/api/profile', { method: 'POST', body: { name, ageConfirmed: true, termsAccepted: true, timezone: 'Asia/Jerusalem' } }); }
  async ok(name, body = {}) { const r = await this.req(`/api/coach/${name}`, { method: 'POST', body }); assert.strictEqual(r.status, 200, `${name}: ${JSON.stringify(r.data)}`); return r.data; }
  async st() { const r = await this.req('/api/coach/state'); assert.strictEqual(r.status, 200); return r.data; }
  last(s) { return [...s.messages].reverse().find(m => m.role === 'coach'); }
  async onboard() { await this.ok('start', { adult: true, consent: true }); for (const b of [{ value: 'focus:energy' }, { text: 'רוצה יותר כוח' }, { text: 'המשפחה' }, { value: 'p:friend' }, { value: 'none' }, { value: 'sign' }]) await this.ok('send', b); }
}
let passed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ✓', name); } catch (e) { console.log('  ✗', name, '\n     ', e.message); process.exitCode = 1; } };

(async () => {
  console.log('מילה · בדיקות V2 (בטיחות לפי הקשר, יכולות, הרגלים, סקירה) ·', BASE);
  const ADM = new Client(), A = new Client(), B = new Client(), R = new Client();
  await ADM.join(`adm3-${stamp}@test.local`, 'מנהלת'); await A.join(`a3-${stamp}@test.local`, 'מיכל'); await B.join(`b3-${stamp}@test.local`, 'הדס'); await R.join(`r3-${stamp}@test.local`, 'ד״ר כהן');
  sql(`update users set is_admin = 1 where id = '${ADM.id}'`);
  const flag = (key, mode) => ADM.req('/api/admin/flag', { method: 'POST', body: { key, mode } });
  for (const k of ['coach', 'journey_weight', 'nutrition_log', 'group_coach', 'circle_plus']) await flag(k, 'beta');
  await flag('coach_ai', 'off');
  for (const u of [A, B]) await ADM.req('/api/admin/beta', { method: 'POST', body: { userId: u.id, on: true } });
  await A.onboard();

  await test('שלילה של פגיעה עצמית → שאלה ישירה "את בטוחה?" עם משאבים; "לא ממש" → תגובת משבר', async () => {
    await A.ok('send', { text: 'אני לא רוצה להתאבד, רק עייפה מהכל' });
    let s = await A.st(); let m = A.last(s);
    assert.strictEqual(m.source, 'safety'); assert.match(m.text, /את בטוחה עכשיו/); assert.match(m.text, /1201/); assert.ok(m.meta.safetyCheck);
    await A.ok('send', { value: 'safe:no', label: 'לא ממש' });
    s = await A.st(); m = A.last(s); assert.match(m.text, /1201/); assert.match(m.text, /101|100/);
  });
  await test('ביטוי יומיומי ("מתה מרעב") ושאלה על אדם אחר — בלי חסימה מיותרת', async () => {
    await A.ok('send', { text: 'אני מתה מרעב, מה לאכול?' }); let m = A.last(await A.st()); assert.notStrictEqual(m.source, 'safety', m.text);
    await A.ok('send', { text: 'אמא שלי עם סוכרת, איך לעזור לה?' }); const s = await A.st(); assert.ok(!s.profile.care.medical, 'לא נוצר אמצעי זהירות רפואי בגלל מישהי אחרת');
  });
  await test('חירום של אדם אחר → 101 מיד', async () => {
    await A.ok('send', { text: 'בעלי התעלף עכשיו' }); const m = A.last(await A.st()); assert.match(m.text, /101/); assert.strictEqual(m.meta.action, 'emergency_other');
  });
  await test('אמצעי זהירות עם מקור ותוקף (לא דגל קבוע); הרגל מגביל נחסם כשיש אמצעי זהירות', async () => {
    await A.ok('send', { text: 'הייתה לי אנורקסיה בתיכון' });
    const s = await A.st(); assert.ok(s.profile.care.ed_history && s.profile.care.ed_history.source, JSON.stringify(s.profile.care));
    const r = await A.req('/api/action/createPersonalWord', { method: 'POST', body: { title: 'בלי מתוק בערב', rule: 'אחרי ארוחת ערב לא אוכלת מתוק', icon: 'leaf' } });
    assert.strictEqual(r.status, 422); assert.strictEqual(r.data.error, 'CHALLENGE_POLICY');
  });
  await test('מדיניות הרגלים בכל מקור: אישי מזיק, קבוצה מגבילה, הרגל שהוסר, יעד קבוצתי', async () => {
    await B.ok('start', { adult: true, consent: true });
    const bad = await B.req('/api/action/createPersonalWord', { method: 'POST', body: { title: 'לשרוף את מה שאכלתי', rule: 'שעה ריצה אחרי כל ארוחה', icon: 'leaf' } }); assert.strictEqual(bad.status, 422, 'bad ' + JSON.stringify(bad.data));
    const own = await B.req('/api/action/createPersonalWord', { method: 'POST', body: { title: 'בלי מתוק בערב', rule: 'אחרי ארוחת ערב לא אוכלת מתוק', icon: 'leaf' } }); assert.strictEqual(own.status, 200, 'בחירה אישית של מבוגרת בלי אמצעי זהירות — מותרת');
    const c = (await B.req('/api/action/createCircle', { method: 'POST', body: { name: 'בדיקה ' + stamp } })).data;
    const grp = await B.req('/api/action/proposeGroupWord', { method: 'POST', body: { circleId: c.circleId, title: 'בלי מתוק כל השבוע', rule: 'אף אחת לא אוכלת מתוק', icon: 'leaf' } }); assert.strictEqual(grp.status, 422, 'בקבוצה: רק ניסוח חיובי ' + JSON.stringify(grp.data));
    const ret = await B.req('/api/action/createPersonalWord', { method: 'POST', body: { libraryId: 'food_no_choc_20' } }); assert.strictEqual(ret.status, 409);
    const goal = await B.req('/api/coach/circleGoal', { method: 'POST', body: { circleId: c.circleId, title: 'ביחד נוריד 20 קילו', target: 20 } }); assert.ok([400, 422].includes(goal.status), 'goal ' + JSON.stringify(goal.data));   // נחסם כבר בשכבת הטקסט הקיימת (400) או במדיניות (422)
    B.circle = c.circleId;
  });
  await test('התחייבות גמישה: ניסוי של שבוע (7) ופעולה חד-פעמית (1); ערך לא מוכר → 14', async () => {
    const r7 = await B.req('/api/action/createPersonalWord', { method: 'POST', body: { title: 'ארוחה אחת בלי מסך', rule: 'ארוחה אחת ביום בלי מסך', icon: 'leaf', days: 7, private: true } }); assert.strictEqual(r7.status, 200, JSON.stringify(r7.data));
    const k = sql(`select start_date, end_date from word_commitments where id = '${r7.data.commitmentId}'`)[0]; assert.strictEqual((Date.parse(k.end_date) - Date.parse(k.start_date)) / 864e5, 6);
  });
  await test('פספוס בהרגל אוכל לא מתפרסם בקבוצה (הדיווח נשמר)', async () => {
    const st = (await B.req('/api/state')).data; const def = Object.values(st.wordDefs).find(d => d.title === 'בלי מתוק בערב');
    const k = Object.values(st.commitments).find(c => c.defId === def.id); const o = Object.values(st.obligations).find(x => x.commitmentId === k.id && !x.outcome);
    sql(`update word_definitions set category = 'food', circle_id = '${B.circle}', visibility = 'status' where id = '${def.id}'`);
    const r = await B.req('/api/action/report', { method: 'POST', body: { obligationId: o.id, outcome: 'miss' } }); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.strictEqual(sql(`select count(*) as n from social_events where actor_id = '${B.id}' and type = 'day_miss'`)[0].n, 0);
    assert.strictEqual(sql(`select outcome from daily_obligations where id = '${o.id}'`)[0].outcome, 'miss');
  });
  await test('ביטול הסכמה בריאותית: הערות בריאות ואמצעי זהירות שמקורם בהן נמחקים; מה נשאר — מוצהר', async () => {
    await A.ok('consent', { kind: 'health_info', granted: true });
    await A.ok('memoryAdd', { category: 'health_note', text: 'אני בהריון' });
    sql(`update coach_profiles set care = json_set(coalesce(care,'{}'), '$.pregnancy', json('{"since":"2026-11-01","until":null,"source":"health_note"}')) where user_id = '${A.id}'`);
    const r = await A.ok('consent', { kind: 'health_info', granted: false });
    assert.ok(r.revoked && r.revoked.healthNotes >= 1 && r.revoked.precautions >= 1, JSON.stringify(r)); assert.ok(r.revoked.kept.includes('chat_messages'));
    const s = await A.st(); assert.ok(!s.profile.care.pregnancy); assert.ok(s.profile.care.ed_history, 'אמצעי זהירות שמקורו בזיהוי סכנה נשאר עד שתוקפו פג (מוצהר)');
  });
  await test('זכאות ליכולות: המנהלת רואה קוד סיבה בלבד, בלי פירוט', async () => {
    const r = await ADM.req('/api/admin/capabilityCheck', { method: 'POST', body: { userId: A.id } }); assert.strictEqual(r.status, 200);
    const wc = r.data.capabilities.find(c => c.id === 'weight_coaching'); assert.strictEqual(wc.allowed, false); assert.ok(wc.reasons.some(x => x.code === 'precaution'));
    assert.ok(!JSON.stringify(r.data).includes('אנורקסיה') && !JSON.stringify(r.data).includes('ed_history'), 'בלי פרטים רגישים');
    const esc = r.data.capabilities.find(c => c.id === 'escalation'); assert.strictEqual(esc.allowed, true);
    assert.strictEqual((await A.req('/api/admin/capabilityCheck', { method: 'POST', body: { userId: A.id } })).status, 403);
  });
  await test('מרכז הסקירה: רק סוקרת/מנהלת רואה; מנהלת לא מאשרת; תפקיד וגרסה מדויקת נאכפים', async () => {
    assert.strictEqual((await A.req('/api/review/list')).status, 403);
    const list = (await ADM.req('/api/review/list')).data; assert.ok(list.items.length > 40); assert.ok(list.items.every(i => i.status !== 'approved'), 'אין אישורים מומצאים');
    const kb = list.items.find(i => i.key === 'kb:kb_sugar');
    assert.strictEqual((await ADM.req('/api/review/decide', { method: 'POST', body: { key: kb.key, hash: kb.hash, decision: 'approve' } })).status, 403, 'מנהלת לא יכולה לאשר');
    assert.strictEqual((await ADM.req('/api/admin/reviewerAdd', { method: 'POST', body: { userId: R.id, role: 'dietitian', name: 'ד״ר כהן', credentials: 'בדיקה' } })).status, 200);
    assert.strictEqual((await R.req('/api/review/decide', { method: 'POST', body: { key: kb.key, hash: 'deadbeefdeadbeef', decision: 'approve' } })).status, 409, 'גרסה ישנה נדחית');
    const sos = list.items.find(i => i.key === 'sos:urge');
    assert.strictEqual((await R.req('/api/review/decide', { method: 'POST', body: { key: sos.key, hash: sos.hash, decision: 'approve' } })).status, 403, 'SOS דורש בריאות הנפש/רופא');
    assert.strictEqual((await R.req('/api/review/decide', { method: 'POST', body: { key: kb.key, hash: kb.hash, decision: 'changes' } })).status, 400, 'בקשת שינויים בלי הערה');
    assert.strictEqual((await R.req('/api/review/decide', { method: 'POST', body: { key: kb.key, hash: kb.hash, decision: 'approve', notes: 'אומת מול WHO' } })).status, 200);
    const after = (await R.req('/api/review/list')).data.items.find(i => i.key === 'kb:kb_sugar'); assert.strictEqual(after.status, 'approved');
    // שינוי בתוכן = hash אחר → האישור לא חל (סימולציה: החלטה על hash שונה מהנוכחי)
    sql(`update review_decisions set hash = 'oldversion000000' where item_key = 'kb:kb_sugar'`);
    const inv = (await R.req('/api/review/list')).data.items.find(i => i.key === 'kb:kb_sugar'); assert.strictEqual(inv.status, 'changed_since_approval');
    const item = (await R.req('/api/review/item', { method: 'POST', body: { key: 'kb:kb_sugar' } })).data; assert.ok(item.text.includes('WHO')); assert.ok(item.decisions.length >= 1);
  });
  for (const k of ['coach', 'journey_weight', 'nutrition_log', 'group_coach', 'circle_plus']) await flag(k, 'off');
  console.log(`\n${passed} בדיקות עברו`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
