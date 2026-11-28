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
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ✓', name); } catch (e) { console.log('  ✗', name, '\n     ', e.message); process.exitCode = 1; } };
const day = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const CAUSAL = /(גורם|גורמת|בגלל ש|הסיבה|מוכיח|בהכרח)/;

(async () => {
  console.log('מילה · מידע מחובר ·', BASE);
  const W = await import('../src/coach/weight.js'); const L = await import('../src/coach/life.js'); const I = await import('../src/coach/insights.js'); const LS = await import('../src/coach/lessons.js');

  /* ---------- חלק 1: ליבה דטרמיניסטית ---------- */
  await test('מגמה: דטרמיניסטית, מדידה מול מגמה, ובלי פרשנות לפני 3 מדידות ב-14 יום', async () => {
    const pts = [['2026-10-01', 84], ['2026-10-08', 83.6], ['2026-10-15', 84.1]].map(([d, v], i) => ({ id: 'p' + i, local_date: d, value: v }));
    const a = W.trend(pts), b = W.trend([...pts].reverse());
    assert.deepStrictEqual(a.series, b.series, 'אותן מדידות → אותה מגמה, בלי קשר לסדר');
    assert.ok(a.series.every(s => s.measured && typeof s.trend === 'number'));
    assert.ok(a.enough, '3 מדידות ב-14 יום');
    const two = W.trend(pts.slice(0, 2)); assert.ok(!two.enough && two.slope === null && !two.projection);
    assert.ok(/לא מפרשת/.test(W.trendText(two)));
    const tight = W.trend([['2026-10-01', 84], ['2026-10-04', 83], ['2026-10-08', 82]].map(([d, v]) => ({ local_date: d, value: v }))); assert.ok(!tight.enough, 'פחות מ-14 יום');
  });
  await test('מגמה: הערכה ליעד רק עם 4 מדידות ב-21 יום, בכיוון היעד, ולא כשמהר מדי; אף פעם לא "שומן"', async () => {
    const mk = (vals) => vals.map((v, i) => ({ local_date: new Date(Date.parse('2026-09-01') + i * 7 * 86400000).toISOString().slice(0, 10), value: v }));
    const ok = W.trend(mk([84, 83.6, 83.3, 82.9, 82.6]), { goal: 75 }); assert.ok(ok.projection && ok.projection.label === 'estimate');
    const t = W.trendText(ok, { goal: 75 }); assert.ok(/הערכה/.test(t) && /לא מועד/.test(t) && /לא אומרת כמה שומן/.test(t));
    assert.ok(!W.trend(mk([84, 83.6, 83.3]), { goal: 75 }).projection, '3 מדידות: בלי הערכה');
    const fast = W.trend(mk([90, 88, 86, 84, 82]), { goal: 70 }); assert.ok(fast.fast && !fast.projection, 'מהר מדי: בלי הערכה');
    assert.ok(/אוכלת מספיק/.test(W.trendText(fast, { goal: 70 })));
    assert.ok(!W.trend(mk([84, 84.4, 84.8, 85.2]), { goal: 75 }).projection, 'המגמה לא בכיוון: בלי הערכה');
    const gap = W.trend([{ local_date: '2026-01-01', value: 80 }, { local_date: '2026-03-01', value: 78 }]); assert.ok(gap.series[1].gapBefore, 'פער ארוך מסומן');
    assert.strictEqual(W.trend(mk([84, 83, 82, 81]), { tau: 99 }).tau, 14, 'החלקה לא מוכרת → 14');
    const w = W.trend(mk([84, 83.6, 83.3, 82.9, 82.6])); assert.ok(w.weekly.length === 5 && w.monthly.length >= 1 && w.monthly.every(m => m.raw && m.trend));
  });
  await test('חילוץ מכמה תחומים מהודעה אחת, בלי לנחש', async () => {
    const x = L.extract('ישנתי 6 שעות ואני עייפה, אכלתי סלט עם טונה', { hour: 13 });
    assert.deepStrictEqual(x.map(i => i.kind), ['sleep', 'energy', 'meal']); assert.strictEqual(x[0].value, 6); assert.strictEqual(x[1].value, 2); assert.strictEqual(x[2].description, 'סלט עם טונה');
    assert.deepStrictEqual(L.extract('שתיתי 4 כוסות מים והלכתי 30 דקות').map(i => [i.kind, i.value || i.minutes]), [['water', 4], ['movement', 30]]);
    assert.strictEqual(L.extract('ישנתי שש וחצי שעות')[0].value, 6.5);
    assert.strictEqual(L.extract('אתמול רצתי חצי שעה')[0].day, 'yesterday');
    for (const t of ['לא הלכתי היום', 'הלכתי לישון מאוחר', 'שתיתי 3 כוסות קפה', 'שתיתי מים']) assert.strictEqual(L.extract(t).length, 0, t);
    assert.deepStrictEqual(L.extract('אכלתי שאריות של הילדים מהצהריים')[0].context.why, ['kids_leftovers']);
    assert.ok(L.MEAL_WHY.kids_leftovers === 'שאריות של הילדים' && L.cleanContext({ why: ['kids_leftovers'] }).why[0] === 'kids_leftovers');
    const pizza = L.extract('אכלתי פיצה עם החברות, לא הייתי רעבה אבל היה כיף')[0]; assert.strictEqual(pizza.hunger, 1); assert.deepStrictEqual(pizza.context.why, ['social', 'enjoy']);
    assert.strictEqual(L.validateItem({ kind: 'sleep', value: 30 }), null); assert.strictEqual(L.validateItem({ kind: 'water', value: 500 }), null); assert.strictEqual(L.validateItem({ kind: 'energy', value: 9 }), null);
  });
  await test('רציפות שינה: "קמתי הרבה" (למשל לתינוקת) נרשם, "ברצף" נרשם, ובלי ניחוש כשלא נאמר', async () => {
    const w = (t) => (L.extract(t).find(i => i.kind === 'sleep') || {}).wakes;
    assert.strictEqual(w('ישנתי 6 שעות אבל קמתי 4 פעמים לתינוקת'), 2); assert.strictEqual(w('הקטן העיר אותי כל הלילה'), 2); assert.strictEqual(w('קמתי להניק שלוש פעמים'), 2);
    assert.strictEqual(w('קמתי פעמיים בלילה'), 1); assert.strictEqual(w('ישנתי 7 שעות ברצף'), 0); assert.strictEqual(w('ישנתי 8 שעות'), null);
    assert.strictEqual(L.itemLabel(L.validateItem({ kind: 'sleep', value: 6, wakes: 2 })), 'שינה: 6 שעות, קמתי הרבה');
    assert.strictEqual(L.validateItem({ kind: 'sleep', wakes: 7 }), null);
  });
  await test('תובנה: לילות קטועים ↔ אנרגיה, בלי האשמה; לילה ארוך וקטוע לא נספר כ"לילה ארוך"', async () => {
    const days = Array.from({ length: 8 }, (_, i) => 'w' + i);
    const d = { sleep: [], checkins: [], habits: [], meals: [], plans: [], victories: [], memory: [], decisions: [], sleep: days.map((x, i) => ({ local_date: x, value_num: 7.5, data: JSON.stringify({ wakes: i < 4 ? 2 : 0 }) })), checkins: days.map((x, i) => ({ local_date: x, energy: i < 4 ? 2 : 4 })) };
    const out = I.compute(d); const k = out.find(i => i.key === 'wakes_energy'); assert.ok(k && k.kind === 'association' && /לא משהו שעשית לא נכון/.test(k.uncertainty) && k.action === 'interrupted');
    assert.ok(!out.find(i => i.key === 'sleep_energy'), 'כל הלילות ארוכים: אין השוואת "קצר מול ארוך"');
  });
  await test('ניצחון: רק במילים שלה, ולא הגבלה, דילוג, פיצוי, אימון מופרז או מספר על הגוף', async () => {
    assert.strictEqual(L.detectVictory('הצלחתי לעלות במדרגות בלי להתנשף!').category, 'mobility');
    assert.strictEqual(L.detectVictory('בישלתי ארוחה לכל השבוע ואני גאה בעצמי').text, 'בישלתי ארוחה לכל השבוע ואני גאה בעצמי');
    for (const t of ['הצלחתי לדלג על ארוחת ערב', 'ירדתי 2 קילו השבוע', 'הצלחתי לא לאכול עד הערב', 'שרפתי את מה שאכלתי', 'התאמנתי פעמיים היום כדי לפצות', 'לא הצלחתי לישון', 'הצלחתי?']) assert.strictEqual(L.detectVictory(t), null, t);
    assert.ok(!L.checkVictory('צמתי יום שלם').ok); assert.ok(L.checkVictory('ביקשתי עזרה מחברה').ok);
    assert.strictEqual(L.victoryCategory('ביקשתי עזרה מחברה'), 'social');
  });
  const base = { sleep: [], checkins: [], habits: [], meals: [], plans: [], victories: [], memory: [], decisions: [] };
  await test('תובנות: אין תובנה בלי מספיק ראיות; ימים בלי רישום לא נכנסים', async () => {
    assert.strictEqual(I.compute(base).length, 0);
    const few = { ...base, sleep: [{ local_date: 'a', value_num: 5 }, { local_date: 'b', value_num: 8 }], checkins: [{ local_date: 'a', energy: 1 }, { local_date: 'b', energy: 5 }] };
    assert.ok(!I.compute(few).some(i => i.key === 'sleep_energy'), '2 ימים: לא מספיק');
    // שינה בלי אנרגיה באותו יום — לא נספרת
    const unpaired = { ...base, sleep: Array.from({ length: 8 }, (_, i) => ({ local_date: 'd' + i, value_num: i % 2 ? 5 : 8 })), checkins: [] };
    assert.strictEqual(I.compute(unpaired).length, 0);
  });
  await test('תובנה חוצת-תחומים: שינה ↔ אנרגיה מסומנת "קשר אפשרי", עם n ואי-ודאות, בלי ניסוח של סיבה', async () => {
    const days = Array.from({ length: 8 }, (_, i) => 'x' + i);
    const d = { ...base, sleep: days.map((x, i) => ({ local_date: x, value_num: i < 4 ? 5.5 : 7.5 })), checkins: days.map((x, i) => ({ local_date: x, energy: i < 4 ? 2 : 4 })) };
    const s = I.compute(d).find(i => i.key === 'sleep_energy'); assert.ok(s, 'נמצא קשר');
    assert.strictEqual(s.kind, 'association'); assert.strictEqual(s.evidence.n, 8); assert.ok(/לא אומר שדבר אחד מוביל/.test(s.uncertainty)); assert.ok(!CAUSAL.test(s.text));
    // היא כבר אמרה את זה בעצמה → "מה שסיפרת", ולא מוצג כחדש
    const said = I.compute({ ...d, memory: [{ content: 'כשאני לא ישנה מספיק אני עייפה כל היום' }] }).find(i => i.key === 'sleep_energy');
    assert.strictEqual(said.kind, 'reported'); assert.ok(said.obvious);
  });
  await test('תובנה: ימים עמוסים ↔ התמדה; רעב לפני ארוחת ערב (עובדה, בלי שיפוט); השערה מוצגת כשאלה', async () => {
    const habits = [...Array.from({ length: 4 }, (_, i) => ({ local_date: 'b' + i, outcome: i ? 'miss' : 'success' })), ...Array.from({ length: 4 }, (_, i) => ({ local_date: 'o' + i, outcome: 'success' }))];
    const d = { ...base, habits, plans: Array.from({ length: 4 }, (_, i) => ({ local_date: 'b' + i, kind: 'hard_day' })), meals: Array.from({ length: 5 }, () => ({ meal: 'dinner', hunger: 5, context: JSON.stringify({ why: ['convenience'] }) })), memory: [{ content: 'עובדת עד מאוחר ברוב הימים' }] };
    const out = I.compute(d);
    assert.ok(out.find(i => i.key === 'busy_habits' && i.kind === 'association'));
    const h = out.find(i => i.key === 'hunger_dinner'); assert.strictEqual(h.kind, 'observed'); assert.ok(/מידע, לא בעיה/.test(h.uncertainty));
    const hy = out.find(i => i.key === 'work_prep'); assert.strictEqual(hy.kind, 'hypothesis'); assert.ok(hy.ask && /\?$/.test(hy.text));
    assert.ok(!out.some(i => /ציון|score/i.test(JSON.stringify(i))), 'אין ציון משולב');
  });
  await test('מיקרו-למידה: לפי מצב, אחד בכל פעם; תוכן קליני לא מוצג עד אישור; לכל שיעור מקור, גרסה וסטטוס', async () => {
    assert.ok(LS.LESSONS.every(l => l.sources.length && l.version && l.review === 'pending'));
    assert.strictEqual(LS.select(['short_sleep']), null, 'שינה ותיאבון קליני ולא אושר');
    assert.strictEqual(LS.select(['short_sleep'], { approvals: { 'lesson:sleep_appetite': 'approved' } }).id, 'sleep_appetite');
    assert.strictEqual(LS.select(['busy_today']).id, 'busy_days');
    assert.strictEqual(LS.select(['busy_today'], { seen: new Set(['busy_days']) }), null, 'לא חוזר');
    assert.deepStrictEqual(LS.textSituations('הרסתי הכול היום, מחר מתחילה מחדש'), ['all_or_nothing_text']);
  });

  /* ---------- חלק 2: מול השרת ---------- */
  const ADM = new Client(), U = new Client();
  await ADM.join(`cadm-${stamp}@test.local`, 'מרינה'); await U.join(`cu-${stamp}@test.local`, 'נועה');
  sql(`update users set is_admin = 1 where id = '${ADM.id}'`);
  const flag = (key, mode) => ADM.req('/api/admin/flag', { method: 'POST', body: { key, mode } });
  for (const [k, m] of [['coach', 'all'], ['nutrition_log', 'beta'], ['life_log', 'beta'], ['journey_weight', 'all']]) assert.strictEqual((await flag(k, m)).status, 200, k);
  await test('נעילה: רעב ושובע, שיעורים והקשר מחזור — "רק אני" בלבד; מחזור לא נבנה ולא נפתח בכלל', async () => {
    for (const k of ['hunger_fullness', 'lessons']) { assert.strictEqual((await flag(k, 'beta')).status, 409, k); assert.strictEqual((await flag(k, 'admins')).status, 200, k); }
    assert.strictEqual((await flag('cycle_context', 'admins')).status, 409, 'לא נבנה');
    assert.strictEqual((await flag('weight_goals', 'admins')).status, 200);
  });
  await ADM.req('/api/admin/beta', { method: 'POST', body: { userId: U.id, on: true } });
  for (const C of [ADM, U]) { await C.coach('start', { adult: true, consent: true }); sql(`update coach_profiles set status = 'active', onboarding_step = 10 where user_id = '${C.id}'`); }

  await test('רישום מהיר: "מה הבנתי" לפני רישום, ואז רישום מאומת; שינה של אותו לילה מתעדכנת ולא מוכפלת', async () => {
    const p = await U.ok('lifeLog', { text: 'ישנתי 6 שעות ואני עייפה, אכלתי סלט עם טונה', preview: true });
    assert.deepStrictEqual(p.items.map(i => i.kind), ['sleep', 'energy', 'meal']); assert.ok(p.items.every(i => i.label));
    assert.strictEqual(sql(`select count(*) as n from life_events where user_id = '${U.id}'`)[0].n, 0, 'תצוגה בלבד, לא נרשם');
    const r = await U.ok('lifeLog', { text: 'ישנתי 6 שעות ואני עייפה, אכלתי סלט עם טונה' }); assert.strictEqual(r.recorded.length, 3);
    assert.strictEqual(sql(`select energy from coach_checkins where user_id = '${U.id}'`)[0].energy, 2, 'אנרגיה נשמרת בבדיקה היומית, לא בעוד טבלה');
    const r2 = await U.ok('lifeLog', { items: [{ kind: 'sleep', value: 7 }], source: 'one_tap' }); assert.ok(r2.recorded[0].corrected && /עדכנתי/.test(r2.line));
    const s = sql(`select value_num, source from life_events where user_id = '${U.id}' and kind = 'sleep'`); assert.strictEqual(s.length, 1); assert.strictEqual(s[0].value_num, 7); assert.strictEqual(s[0].source, 'one_tap');
    await U.ok('lifeLog', { items: [{ kind: 'sleep', wakes: 2 }], source: 'one_tap' });
    const s2 = sql(`select value_num, data from life_events where user_id = '${U.id}' and kind = 'sleep'`); assert.strictEqual(s2.length, 1); assert.strictEqual(s2[0].value_num, 7, 'דיווח חלקי לא מוחק שעות'); assert.strictEqual(JSON.parse(s2[0].data).wakes, 2);
  });
  await test('כפילויות: אותה הקשה (rid) פעמיים נרשמת פעם אחת; אותה ארוחה בתוך 10 דקות לא נרשמת שוב', async () => {
    await U.ok('lifeLog', { items: [{ kind: 'water', value: 1 }], rid: 'tap-1' }); const d = await U.ok('lifeLog', { items: [{ kind: 'water', value: 1 }], rid: 'tap-1' });
    assert.ok(d.recorded[0].duplicate); assert.strictEqual(sql(`select count(*) as n from life_events where user_id = '${U.id}' and kind = 'water'`)[0].n, 1);
    const m = await U.ok('lifeLog', { items: [{ kind: 'meal', meal: 'lunch', description: 'סלט עם טונה' }] }); assert.ok(m.recorded[0].duplicate);
  });
  await test('בלי יעד מים, בלי "פספסת": התגובה היא "רשמתי." בלבד; ולא שבח לכמות תנועה מופרזת', async () => {
    const r = await U.ok('lifeLog', { items: [{ kind: 'water', value: 2 }] }); assert.strictEqual(r.line, 'רשמתי.');
    const big = await U.ok('lifeLog', { items: [{ kind: 'movement', type: 'run', minutes: 260 }] }); assert.ok(/מנוחה היא חלק/.test(big.line) && !/כל הכבוד|מדהים|יופי/.test(big.line));
  });
  await test('שיחה: הודעה אחת מכמה תחומים → הצעה אחת לאישור; אחרי אישור הכול נרשם (מקור: טקסט)', async () => {
    sql(`delete from life_events where user_id = '${U.id}'`);
    await U.ok('send', { text: 'שתיתי 4 כוסות מים והלכתי 30 דקות' });
    const st = await U.st(); const a = st.actions.find(x => x.tool === 'quick_log' && x.status === 'proposed'); assert.ok(a, JSON.stringify(st.actions.map(x => x.tool)));
    assert.ok(/מים/.test(a.detail) && /30 דקות/.test(a.detail));
    const d = await U.ok('decide', { actionId: a.id, accept: true }); assert.strictEqual(d.action.status, 'executed');
    const rows = sql(`select kind, value_num, source, confidence from life_events where user_id = '${U.id}' order by kind`); assert.deepStrictEqual(rows.map(r => [r.kind, r.value_num]), [['movement', 30], ['water', 4]]);
    assert.ok(rows.every(r => r.source === 'text' && r.confidence === 'extracted'));
    const again = await U.ok('decide', { actionId: a.id, accept: true }); assert.ok(again.duplicate, 'אישור כפול לא רושם פעמיים');
  });
  await test('שיחה: ניצחון במילים שלה → "לשמור?"; ניצחון של דילוג על ארוחה לא מוצע ולא נשמר', async () => {
    await U.ok('send', { text: 'הצלחתי לעלות במדרגות בלי להתנשף' });
    let st = await U.st(); const a = st.actions.find(x => x.tool === 'save_victory' && x.status === 'proposed'); assert.ok(a);
    await U.ok('decide', { actionId: a.id, accept: true });
    const v = await U.ok('victories'); assert.strictEqual(v.items[0].text, 'הצלחתי לעלות במדרגות בלי להתנשף'); assert.strictEqual(v.items[0].category, 'mobility'); assert.ok(!v.items[0].shared, 'לא משותף אוטומטית');
    await U.ok('send', { text: 'הצלחתי לדלג על ארוחת ערב' });
    st = await U.st(); assert.ok(!st.actions.some(x => x.tool === 'save_victory' && x.status === 'proposed'));
    const bad = await U.coach('victoryAdd', { text: 'ירדתי 2 קילו' }); assert.strictEqual(bad.status, 400); assert.ok(/לא מספר/.test(bad.data.hint));
  });
  await test('ציר זמן אחד: רשומות מכל המקורות, עם מקור, ודאות ופרטיות; תיקון ומחיקה של רשומה שלה בלבד', async () => {
    await U.ok('lifeLog', { items: [{ kind: 'mood', value: 4 }] });
    const t = await U.ok('timeline', { days: 7 }); const types = new Set(t.items.map(i => i.type));
    for (const k of ['water', 'movement', 'victory', 'mood']) assert.ok(types.has(k), k);
    assert.ok(t.items.every(i => i.source && i.confidence && i.privacy && i.consent));
    assert.ok(!types.has('weight'), 'משקל לא מופיע אצל מי שהיכולת לא פתוחה לה');
    const w = t.items.find(i => i.type === 'water'); await U.ok('lifeEdit', { ref: 'life', id: w.id, value: 5 });
    assert.strictEqual(sql(`select value_num from life_events where id = '${w.id}'`)[0].value_num, 5);
    const other = await ADM.coach('lifeEdit', { ref: 'life', id: w.id, delete: true }); assert.strictEqual(other.status, 404, 'לא שלה');
    await U.ok('lifeEdit', { ref: 'life', id: w.id, delete: true }); assert.strictEqual(sql(`select count(*) as n from life_events where id = '${w.id}'`)[0].n, 0);
    await U.ok('lifeEdit', { ref: 'checkin', id: `mood:${day(0)}`, delete: true }); assert.strictEqual(sql(`select mood from coach_checkins where user_id = '${U.id}'`)[0].mood, null);
  });
  await test('רעב ושובע: נעול למשתמשת; אצל מנהלת — אופציונלי, בשפה פשוטה, ומחיקה ב-null', async () => {
    const m = sql(`select id from meal_logs where user_id = '${U.id}' limit 1`)[0];
    assert.strictEqual((await U.coach('mealFeel', { id: m.id, hunger: 3 })).status, 403);
    const r = await ADM.ok('lifeLog', { items: [{ kind: 'meal', meal: 'dinner', description: 'שקשוקה' }] }); const id = r.recorded[0].id;
    await ADM.ok('mealFeel', { id, hunger: 4, fullness: 3, context: { why: ['tired', 'nonsense'], satisfied: 3 } });
    let row = sql(`select hunger, fullness, context from meal_logs where id = '${id}'`)[0]; assert.strictEqual(row.hunger, 4); assert.deepStrictEqual(JSON.parse(row.context), { why: ['tired'], satisfied: 3 });
    assert.strictEqual((await ADM.coach('mealFeel', { id, hunger: 9 })).status, 400);
    await ADM.ok('mealFeel', { id, hunger: null, fullness: null, context: null }); row = sql(`select hunger, context from meal_logs where id = '${id}'`)[0]; assert.strictEqual(row.hunger, null); assert.strictEqual(row.context, null);
  });
  await test('משקל: היסטוריה (פעם בשבוע), תיקון, מחיקה, מגמה רק אחרי 3 מדידות ב-14 יום', async () => {
    await ADM.ok('weightUpdate', { action: 'create', weight: '84', height: '165', goal: '72', pace: 0.5 });
    await ADM.ok('weightEntry', { action: 'add', value: '85', date: day(21) }); await ADM.ok('weightEntry', { action: 'add', value: '84.6', date: day(14) });
    const near = await ADM.coach('weightEntry', { action: 'add', value: '84', date: day(12) }); assert.strictEqual(near.status, 400, 'פחות משבוע מהמדידה הקודמת');
    let t = await ADM.ok('weightTrend'); assert.ok(t.visible && t.trend.enough && t.trend.n === 3); assert.ok(t.trend.series.every(s => s.value && s.trend));
    const e = t.trend.series[1]; await ADM.ok('weightEntry', { action: 'edit', id: e.id, value: '84.4' }); assert.strictEqual(sql(`select value from body_metrics where id = '${e.id}'`)[0].value, 84.4);
    await ADM.ok('weightEntry', { action: 'delete', id: e.id }); t = await ADM.ok('weightTrend'); assert.ok(!t.trend.enough, 'אחרי מחיקה: לא מספיק לפרש');
    await ADM.ok('weightPrefs', { smoothing: 28 }); assert.strictEqual((await ADM.ok('weightTrend')).smoothing, 28);
    assert.strictEqual((await ADM.coach('weightPrefs', { smoothing: 3 })).status, 400);
    assert.strictEqual((await U.coach('weightTrend')).data.visible, false, 'לא זמין למשתמשת בלי היכולת');
  });
  await test('הסתרה מלאה של משקל: לא בבית, לא בציר הזמן, לא במגמה, לא בתזכורת; ואפשר להחזיר', async () => {
    await ADM.ok('weightPrefs', { hide: true });
    const today = (await ADM.req('/api/coach/today')).data; assert.strictEqual(today.weight, null); assert.ok(today.weightHidden);
    assert.strictEqual((await ADM.ok('weightTrend')).hidden, 'user');
    assert.ok(!(await ADM.ok('timeline', { days: 30 })).items.some(i => i.type === 'weight'));
    assert.strictEqual((await ADM.st()).weight.hidden, 'user');
    await ADM.ok('weightPrefs', { hide: false }); assert.ok((await ADM.ok('timeline', { days: 30 })).items.some(i => i.type === 'weight'));
  });
  await test('חוצה-תחומים מקצה לקצה: שינה + אנרגיה → קשר אפשרי בסיכום השבועי, בלי ניסוח של סיבה, ולא חוזר שוב', async () => {
    sql(`delete from life_events where user_id = '${ADM.id}' and kind = 'sleep'`); sql(`delete from coach_checkins where user_id = '${ADM.id}'`);
    for (let i = 1; i <= 8; i++) { const d = day(i); sql(`insert into life_events(id, user_id, kind, local_date, at, value_num, source) values ('s${stamp}${i}', '${ADM.id}', 'sleep', '${d}', '${d}T06:00:00Z', ${i <= 4 ? 5.5 : 7.5}, 'manual')`); sql(`insert into coach_checkins(user_id, local_date, energy) values ('${ADM.id}', '${d}', ${i <= 4 ? 2 : 4})`); }
    const v = await ADM.ok('insights'); const s = v.items.find(i => i.key === 'sleep_energy'); assert.ok(s && s.kind === 'association' && s.fresh); assert.strictEqual(s.evidence.n, 8);
    const w = await ADM.ok('weekly', { force: true }); assert.ok(w.enough !== undefined);
    if (w.enough) { assert.ok(w.sections.connections.length, 'סעיף "קשרים"'); assert.ok(w.sections.connections.every(c => !CAUSAL.test(c.text))); assert.ok(w.facts.some(f => f.id === 'ins:sleep_energy')); assert.ok(/קשרים שאני מתחילה לראות/.test(w.text)); }
    else assert.ok(w.facts.some(f => f.id === 'ins:sleep_energy'), 'גם בלי מספיק דיווחי הרגלים — הקשר נכנס כעובדה');
    sql(`insert or replace into insight_seen(user_id, key, strength, shown_at) values ('${ADM.id}', 'sleep_energy', '${s.evidence.short + s.evidence.long}:2', '${new Date().toISOString()}')`);
    assert.ok(!(await ADM.ok('insights')).items.find(i => i.key === 'sleep_energy').fresh, 'לא חוזר בתוך 14 יום');
  });
  await test('Today מתאים את עצמו: מדדים לפי בחירה, ובלי יכולות שלא פתוחות לה', async () => {
    let t = (await U.req('/api/coach/today')).data; assert.ok(t.life && Array.isArray(t.life.prefs.metrics)); assert.ok(!('score' in t.life));
    await U.ok('homePrefs', { metrics: ['sleep', 'meal', 'victory', 'bogus'], show: { progress: false } });
    t = (await U.req('/api/coach/today')).data; assert.deepStrictEqual(t.life.prefs.metrics, ['sleep', 'meal', 'victory']); assert.strictEqual(t.life.prefs.show.progress, false);
    await flag('nutrition_log', 'off'); t = (await U.req('/api/coach/today')).data; assert.ok(!t.life.prefs.metrics.includes('meal'), 'יומן אוכל כבוי → בלי "ארוחה"'); await flag('nutrition_log', 'beta');
    assert.strictEqual(t.life.hunger, false); assert.strictEqual(t.life.lesson, null, 'שיעורים נעולים למשתמשת');
  });
  await test('שיעור לפי מצב (מנהלת, סביבת בדיקות): יום עמוס → "אם... אז..."; לא מוצג שוב אחרי שנקרא', async () => {
    sql(`insert into coach_plans(id, user_id, local_date, kind, title) values ('pl${stamp}', '${ADM.id}', '${day(0)}', 'hard_day', 'יום עמוס')`);
    sql(`delete from life_events where user_id = '${ADM.id}' and kind = 'victory'`);
    let t = (await ADM.req('/api/coach/today')).data; assert.ok(t.life.lesson && t.life.lesson.id === 'busy_days' && t.life.lesson.sources.length && t.life.lesson.review === 'pending');
    await ADM.ok('lessonSeen', { id: 'busy_days' }); t = (await ADM.req('/api/coach/today')).data; assert.ok(!t.life.lesson || t.life.lesson.id !== 'busy_days');
    assert.strictEqual((await ADM.coach('lessonSeen', { id: 'sleep_appetite' })).status, 404, 'קליני ולא אושר');
  });
  await test('קבוצה: שיתוף ניצחון רק בלחיצה, המאמנת של הקבוצה מפרגנת, ואפשר לבטל', async () => {
    for (const [k, m] of [['circle_plus', 'admins'], ['group_coach', 'admins']]) await flag(k, m);
    const c = await ADM.req('/api/action/createCircle', { method: 'POST', body: { name: 'בדיקה ' + stamp } }); assert.strictEqual(c.status, 200, JSON.stringify(c.data));
    const circleId = sql(`select circle_id from circle_memberships where user_id = '${ADM.id}' and left_at is null limit 1`)[0].circle_id;
    const vid = (await ADM.ok('victoryAdd', { text: 'ביקשתי עזרה מחברה כשהיה קשה' })).id;
    const sh = await ADM.ok('victoryShare', { id: vid, circleId }); assert.ok(sh.shared && sh.postId);
    const post = sql(`select kind, text from circle_posts where id = '${sh.postId}'`)[0]; assert.strictEqual(post.kind, 'win'); assert.strictEqual(post.text, 'ביקשתי עזרה מחברה כשהיה קשה');
    const cheer = sql(`select text from circle_replies where post_id = '${sh.postId}' and author_id is null`); assert.strictEqual(cheer.length, 1); assert.ok(!/\d|משקל|ק"ג/.test(cheer[0].text));
    assert.ok((await ADM.ok('victoryShare', { id: vid, circleId })).duplicate);
    await ADM.ok('victoryShare', { id: vid, undo: true }); assert.ok(sql(`select deleted_at from circle_posts where id = '${sh.postId}'`)[0].deleted_at);
    assert.strictEqual((await U.coach('victoryShare', { id: vid, circleId })).status, 403);
  });
  await test('סיכום חודשי: רק מה שנרשם, בלי ציון משולב; ניצחונות לפי תחום', async () => {
    const m = await ADM.ok('monthly'); assert.ok(Array.isArray(m.lines) && /לא ידועים, לא כישלון/.test(m.note)); assert.ok(!/ציון|score/i.test(JSON.stringify(m)));
    assert.ok(m.byCategory.social >= 1);
  });
  await test('פרטיות: ייצוא כולל רישום ותובנות; ביטול הסכמה בריאותית מוחק משקל; "תשכחי הכול" מוחק הכול', async () => {
    const ex = await ADM.req('/api/action/exportData', { method: 'POST', body: {} }); const coach = ex.data.coach || (ex.data.data && ex.data.data.coach) || {};
    assert.ok(Array.isArray(coach.life_events) && coach.life_events.length, 'life_events בייצוא'); assert.ok(Array.isArray(coach.insight_seen));
    await ADM.ok('consent', { kind: 'health_info', granted: false });
    assert.strictEqual(sql(`select count(*) as n from body_metrics where user_id = '${ADM.id}'`)[0].n, 0); assert.strictEqual(sql(`select count(*) as n from weight_goals where user_id = '${ADM.id}'`)[0].n, 0);
    await ADM.ok('forgetAll');
    for (const t of ['life_events', 'insight_seen', 'meal_logs', 'coach_checkins']) assert.strictEqual(sql(`select count(*) as n from ${t} where user_id = '${ADM.id}'`)[0].n, 0, t);
  });
  console.log(`\n${passed} עברו${process.exitCode ? ' — יש כישלונות' : ''}`);
})().catch(e => { console.error(e); process.exit(1); });
