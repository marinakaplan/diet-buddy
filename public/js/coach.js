/* ============================================================
   מילה — המאמנת האישית (coach.js)
   מסכים: המאמנת (שיחה), המסע, מה המאמנת יודעת עליי, הגדרות המאמנת, ולשונית "מאמנת" בניהול.
   מופיע רק למי שהיכולת coach פתוחה אצלה (דגל + מסלול, נבדק בשרת). כל השאר רואות את האפליקציה כמו היום.
   כל פעולה נאכפת בשרת; כאן רק תצוגה.
   ============================================================ */
const MilaCoach = (() => {
  'use strict';
  const U = () => App.ui;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nl = (s) => esc(s).replace(/\n/g, '<br>');
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const CAT = { goal: 'מטרה', motivation: 'מה מניע אותי', barrier: 'מה מפריע', routine: 'שגרה', preference: 'מה אני אוהבת', constraint: 'מגבלה', health_note: 'בריאות', context: 'עוד עליי' };
  const SRC = { user_said: 'אמרת', onboarding: 'מההיכרות', coach_inferred: 'המאמנת הבינה', user_edited: 'ערכת' };
  const CERT = { confirmed: '', likely: 'כנראה', uncertain: 'לא בטוח' };
  const MEAL = { breakfast: 'בוקר', lunch: 'צהריים', dinner: 'ערב', snack: 'נשנוש', other: 'אחר' };
  const FACES = [[1, 'oops', 'קשה'], [2, 'sleepy', 'לא משהו'], [3, 'wink', 'בסדר'], [4, 'smile', 'טוב'], [5, 'happy', 'מעולה']];

  let st = null, loading = false, loadErr = null, sending = false, start = { adult: false, consent: false }, review = null, memEdit = null, meal = { meal: null, input: 'text' };
  let admin = null, adminLoading = false;
  const gc = {};   // סיכומי קבוצה לפי מזהה

  const on = () => !!(Api.isCloud() && Api.features && Api.features.coach);
  function boot() { document.body.classList.toggle('coach-on', on()); }
  const cur = () => (U().current() || {}).name;
  const mine = ['coach', 'journey', 'coachSettings', 'coachMemory'];
  async function load({ quiet = false } = {}) {
    if (loading) return; loading = true; loadErr = null;
    try { st = await Api.call('coach/state'); }
    catch (e) { loadErr = e.userMessage || 'לא הצלחנו לטעון'; }
    finally { loading = false; }
    if (!quiet && mine.includes(cur()) && !U().sheetOpen()) U().render({ keepSheet: true });
  }
  async function post(name, body) {
    try { const r = await Api.call('coach/' + name, { method: 'POST', body: body || {} }); await load({ quiet: true }); return r; }
    catch (e) { U().fail(e); throw e; }
  }
  const needLoad = () => { if (!st && !loading && !loadErr) setTimeout(() => load(), 0); return !st; };
  const loadingHtml = (title) => `${U().topbar({ title, back: false })}<div class="empty" style="padding-top:30vh"><div class="muted small">${loadErr ? esc(loadErr) : 'טוען…'}</div>${loadErr ? '<button class="btn soft mt" onclick="MilaCoach.reload()">לנסות שוב</button>' : ''}</div>`;
  function reload() { loadErr = null; st = null; load(); }

  /* ---------- המאמנת: שיחה ---------- */
  function intro() {
    return `${U().topbar({ title: 'המאמנת', back: false })}
      <div class="card co-intro">
        <div class="co-hi">${icon('sparkle', 26)}</div>
        <div class="t">מאמנת אישית להרגלים</div>
        <p class="m">אני עוזרת לך לבחור צעדים קטנים, בודקת איתך כל יום, ומציעה אתגרים שמתאימים לך. כל אתגר נכנס רק אחרי שתאשרי.</p>
        <ul class="co-list">
          <li>אני לא רופאה ולא דיאטנית. אין אצלי ספירת קלוריות ואין שקילה.</li>
          <li>מה שתספרי לי נשמר רק אצלך. אפשר לראות, לערוך ולמחוק הכול בכל רגע.</li>
          <li>החברות בקבוצות לא רואות את השיחה שלנו.</li>
          <li>אם יהיה לך קשה באמת, אפנה אותך לעזרה אנושית (ער״ן 1201).</li>
        </ul>
        <button class="co-check ${start.adult ? 'on' : ''}" role="checkbox" aria-checked="${start.adult}" onclick="MilaCoach.startSet('adult')"><span class="box">${start.adult ? icon('check', 14) : ''}</span>אני בת 18 ומעלה</button>
        <button class="co-check ${start.consent ? 'on' : ''}" role="checkbox" aria-checked="${start.consent}" onclick="MilaCoach.startSet('consent')"><span class="box">${start.consent ? icon('check', 14) : ''}</span>קראתי, ואני מסכימה שהמאמנת תשמור את מה שאספר לה</button>
        <button class="btn primary block mt" ${start.adult && start.consent ? '' : 'disabled'} onclick="MilaCoach.begin()">מתחילות</button>
      </div>`;
  }
  function startSet(k) { start[k] = !start[k]; U().render(); }
  async function begin() { try { await post('start', { adult: start.adult, consent: start.consent }); U().render(); } catch (e) { /* הודעה כבר הוצגה */ } }

  function bubble(m) {
    const crisis = (m.meta && (m.meta.rule === 'crisis_self_harm' || m.meta.sos === 'crisis'));
    const emergency = m.meta && m.meta.rule === 'medical_emergency';
    return `<div class="co-msg ${m.role === 'user' ? 'me' : 'her'} ${m.source === 'safety' ? 'safe' : ''}"><div class="co-b">${nl(m.text)}</div>
      ${crisis ? `<div class="co-help"><a class="btn soft xs" href="tel:1201">${icon('call', 14)} ער״ן 1201</a><a class="btn soft xs" href="https://sahar.org.il" target="_blank" rel="noopener">סה״ר בצ׳אט</a></div>` : ''}
      ${emergency ? `<div class="co-help"><a class="btn soft xs" href="tel:101">${icon('call', 14)} מד״א 101</a></div>` : ''}</div>`;
  }
  function actionCard(a) {
    if (a.status === 'proposed') return `<div class="co-act"><div class="t">${esc(a.label)}</div>${a.detail ? `<div class="m">${esc(a.detail)}</div>` : ''}<div class="btn-row"><button class="btn soft" onclick="MilaCoach.decide('${a.id}', false)">לא עכשיו</button><button class="btn primary" onclick="MilaCoach.decide('${a.id}', true)">כן, יאללה</button></div></div>`;
    if (a.status === 'executed') return `<div class="co-act done">${icon('check', 16)} ${esc(a.label)}</div>`;
    if (a.status === 'failed') return `<div class="co-act done">${esc((a.result && a.result.hint) || 'זה לא הצליח')}</div>`;
    return '';
  }
  function chat() {
    const p = st.profile; const pers = (st.catalog.personalities[p.personality] || {}).name || '';
    const msgs = st.messages; const last = msgs[msgs.length - 1];
    const quick = last && last.role === 'coach' && last.meta && last.meta.quick ? last.meta.quick : null;
    const lastAt = last && last.at ? last.at : '';
    // הצעה פתוחה תמיד למטה; הצעה שאושרה או נכשלה רק אם לא נכתב משהו אחריה (אחרת היא כבר חלק מהעבר)
    const cards = st.actions.filter(a => a.status === 'proposed' || ((a.status === 'executed' || a.status === 'failed') && (a.decidedAt || '') >= lastAt)).reverse();
    const checkin = p.status === 'active' && !st.checkin;
    return `${U().topbar({ title: 'המאמנת', subtitle: pers, back: false, end: `<button class="icon-btn" aria-label="הגדרות המאמנת" onclick="App.ui.go('coachSettings')">${icon('settings', 20)}</button>` })}
      <button class="co-sos" onclick="MilaCoach.sosSheet()">אני צריכה אותך עכשיו</button>
      ${checkin ? `<div class="co-checkin"><div class="t">איך את היום?</div><div class="co-faces">${FACES.map(([v, f, l]) => `<button aria-label="${l}" onclick="MilaCoach.checkin(${v})">${moodFace(f, 34)}<span>${l}</span></button>`).join('')}</div></div>` : ''}
      <div class="co-thread" id="co-thread">${msgs.map(bubble).join('')}
        ${cards.map(actionCard).join('')}
        ${sending ? '<div class="co-msg her"><div class="co-b co-typing"><i></i><i></i><i></i></div></div>' : ''}
        ${quick && !sending ? `<div class="co-quick">${quick.map((q, i) => `<button class="chip select" onclick="MilaCoach.quick(${i})">${esc(q.label)}${q.sub ? `<small>${esc(q.sub)}</small>` : ''}</button>`).join('')}</div>` : ''}
      </div>
      ${p.status === 'active' && !(st.ai && st.ai.on) ? '<div class="co-mode tiny muted">כרגע אני עונה לפי כללים קבועים</div>' : ''}
      <div class="co-compose">
        <textarea id="co-in" class="input" rows="1" maxlength="1000" placeholder="${p.status === 'onboarding' ? 'אפשר גם לכתוב במילים שלך' : 'כתבי לי'}" oninput="MilaCoach.grow(this)"></textarea>
        ${SR ? `<button class="icon-btn" aria-label="הקלטה" onclick="MilaCoach.listen('co-in')">${icon('mic', 20)}</button>` : ''}
        <button class="icon-btn co-send" aria-label="שליחה" ${sending ? 'disabled' : ''} onclick="MilaCoach.send()">${icon('send', 22)}</button>
      </div>`;
  }
  function screenCoach() {
    if (!on()) return `${U().topbar({ title: 'המאמנת', back: false })}${U().emptyState({ title: 'המאמנת עוד לא פתוחה אצלך' })}`;
    if (needLoad()) return loadingHtml('המאמנת');
    if (!st.enabled) return `${U().topbar({ title: 'המאמנת', back: false })}${U().emptyState({ title: 'המאמנת עוד לא פתוחה אצלך' })}`;
    return st.profile ? chat() : intro();
  }
  function afterCoach() { const t = document.getElementById('co-thread'); if (t) window.scrollTo({ top: document.body.scrollHeight }); }
  function grow(el) { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 140) + 'px'; }
  async function sendRaw(body) {
    if (sending) return; sending = true;
    st.messages.push({ id: 'tmp', role: 'user', text: body.text || body.label || '', meta: {} }); U().render(); afterCoach();
    try { await Api.call('coach/send', { method: 'POST', body }); } catch (e) { U().fail(e); }
    sending = false; await load({ quiet: true }); U().render(); afterCoach();
  }
  function send() { const el = document.getElementById('co-in'); const text = (el && el.value || '').trim(); if (!text) return; sendRaw({ text }); }
  function quick(i) { const m = st.messages[st.messages.length - 1]; const q = m && m.meta && m.meta.quick && m.meta.quick[i]; if (q) sendRaw({ value: q.value, label: q.label }); }
  async function decide(id, accept) {
    try { const r = await post('decide', { actionId: id, accept }); if (accept && r.action && r.action.status === 'executed') { U().toast('נוסף. הוא מחכה לך בהיום.', 'lime'); if (Api.isCloud()) Api.sync().catch(() => {}); } U().render(); afterCoach(); } catch (e) { /* הוצג */ }
  }
  async function checkin(mood) { try { await post('checkin', { mood }); U().render(); afterCoach(); } catch (e) { /* הוצג */ } }
  function sosSheet() {
    const o = st.catalog.sos;
    U().sheet(`<div class="sheet-title">אני כאן. מה קורה?</div>
      <div class="co-sos-list">${Object.entries(o).map(([k, l]) => `<button class="list-row clickable" onclick="MilaCoach.sos('${k}')"><div class="body"><div class="t">${esc(l)}</div></div>${icon('chev', 18)}</button>`).join('')}</div>
      <div class="tiny muted mt">בסכנה מיידית: מד״א 101 · משטרה 100 · ער״ן 1201</div>`);
  }
  async function sos(kind) { U().closeSheet(true); if (cur() !== 'coach') U().tab('coach'); try { await post('sos', { kind }); U().render(); afterCoach(); } catch (e) { /* הוצג */ } }

  /* הכתבה בקול: הדפדפן הופך דיבור לטקסט (אין שליחה של הקלטה לשרת שלנו) */
  function listen(inputId, after) {
    if (!SR) return; const r = new SR(); r.lang = 'he-IL'; r.interimResults = false; r.maxAlternatives = 1;
    U().toast('מקשיבה…');
    r.onresult = (e) => { const t = e.results[0][0].transcript; const el = document.getElementById(inputId); if (el) { el.value = (el.value ? el.value + ' ' : '') + t; el.focus(); } if (after) after(); };
    r.onerror = () => U().toast('לא הצלחתי לשמוע. אפשר לכתוב.');
    try { r.start(); } catch (e) { /* כבר מקשיבה */ }
  }

  /* ---------- המסע ---------- */
  function screenJourney() {
    if (!on()) return `${U().topbar({ title: 'המסע', back: false })}${U().emptyState({ title: 'המסע עוד לא פתוח אצלך' })}`;
    if (needLoad()) return loadingHtml('המסע');
    const f = st.features; const j = st.journey; const cat = st.catalog.journeys.healthy_weight;
    if (!st.profile) return `${U().topbar({ title: 'המסע', back: false })}${U().emptyState({ mood: 'wink', title: 'מתחילות אצל המאמנת', text: 'כמה שאלות קצרות, ואז המסע שלך יופיע כאן.', actions: `<button class="btn primary" onclick="App.tab('coach')">למאמנת</button>` })}`;
    const journey = !f.journey_weight ? '' : j ? `<div class="card">
        <div class="co-rb"><div><div class="bold">${esc(j.name)}</div><div class="tiny muted">מיקוד: ${esc(cat.focus[j.focus] || '')}</div></div><span class="tile sm lime">${icon('sprout', 20)}</span></div>
        <div class="chips mt">${Object.entries(cat.focus).map(([k, l]) => `<button class="chip select ${k === j.focus ? 'on' : ''}" onclick="MilaCoach.focus('${k}')">${esc(l)}</button>`).join('')}</div>
      </div>` : `<div class="card"><div class="bold">${esc(cat.name)}</div><p class="small muted">${esc(cat.intro)}</p><div class="chips mt">${Object.entries(cat.focus).map(([k, l]) => `<button class="chip select" onclick="MilaCoach.focus('${k}')">${esc(l)}</button>`).join('')}</div></div>`;
    const rv = review ? `<div class="card co-review">${nl(review.text)}</div>` : `<button class="list-row clickable card" onclick="MilaCoach.weekly()"><span class="tile sm lav">${icon('chart', 18)}</span><div class="body"><div class="t">השבוע שלי</div><div class="m">מה עבד, מה פחות, ומה כדאי לשנות</div></div>${icon('chev', 18)}</button>`;
    const meals = f.nutrition_log ? mealsBlock() : '';
    return `${U().topbar({ title: 'המסע', back: false })}
      ${journey}
      <div class="section-title">השבוע</div>${rv}
      ${meals}
      <div class="section-title">מה המאמנת יודעת עליי</div>
      <button class="list-row clickable card" onclick="App.ui.go('coachMemory')"><span class="tile sm mint">${icon('eye', 18)}</span><div class="body"><div class="t">${st.memory.length ? `${st.memory.length} דברים` : 'עוד כלום'}</div><div class="m">אפשר לראות, לתקן ולמחוק</div></div>${icon('chev', 18)}</button>
      <details class="co-kb card"><summary>על מה זה מבוסס</summary>${st.catalog.knowledge.map(k => `<div class="co-kb-i"><div class="bold small">${esc(k.title)}</div><div class="small">${esc(k.text)}</div><a class="tiny" href="${esc(k.source.url)}" target="_blank" rel="noopener">${esc(k.source.name)}</a></div>`).join('')}<div class="tiny muted mt">מידע כללי ממקורות ציבוריים. הוא לא מחליף ייעוץ אישי של רופאה או דיאטנית.</div></details>`;
  }
  async function focus(k) { try { await post('journeyStart', { key: 'healthy_weight', focus: k }); U().render(); } catch (e) { /* הוצג */ } }
  async function weekly() { try { review = await Api.call('coach/weekly', { method: 'POST', body: {} }); U().render(); } catch (e) { U().fail(e); } }

  function mealsBlock() {
    const today = st.today; const list = st.meals.filter(m => m.date === today);
    return `<div class="section-title">מה אכלתי היום <small class="muted">בלי מספרים</small></div>
      <div class="card">
        <div class="chips mb">${Object.entries(MEAL).map(([k, l]) => `<button class="chip select ${meal.meal === k ? 'on' : ''}" onclick="MilaCoach.mealPick('${k}')">${l}</button>`).join('')}</div>
        <div class="input-row co-row"><input id="co-meal" class="input" maxlength="300" placeholder="מה היה בצלחת?">${SR ? `<button class="icon-btn" aria-label="הקלטה" onclick="MilaCoach.listen('co-meal', MilaCoach.mealVoice)">${icon('mic', 20)}</button>` : ''}<button class="btn primary" onclick="MilaCoach.mealAdd()">רישום</button></div>
        ${list.length ? `<div class="mt">${list.map(m => `<div class="list-row"><div class="body"><div class="t">${esc(m.text)}</div><div class="m">${MEAL[m.meal] || ''}</div></div><button class="icon-btn" aria-label="מחיקה" onclick="MilaCoach.mealDelete('${m.id}')">${icon('trash', 16)}</button></div>`).join('')}</div>` : ''}
      </div>`;
  }
  function mealPick(k) { meal.meal = meal.meal === k ? null : k; U().render(); }
  function mealVoice() { meal.input = 'voice'; }
  async function mealAdd() {
    const el = document.getElementById('co-meal'); const text = (el && el.value || '').trim(); if (!text) return;
    try { const r = await post('mealAdd', { text, meal: meal.meal, input: meal.input }); meal = { meal: null, input: 'text' }; U().render(); if (r.care) U().sheet(`<div class="sheet-title">תודה שכתבת</div><div class="sheet-sub">${nl(r.care)}</div><button class="btn soft block" onclick="App.closeSheet()">סגירה</button>`); else U().toast('נרשם'); } catch (e) { /* הוצג */ }
  }
  async function mealDelete(id) { try { await post('mealDelete', { id }); U().render(); } catch (e) { /* הוצג */ } }

  /* ---------- מה המאמנת יודעת עליי ---------- */
  function screenMemory() {
    if (needLoad()) return loadingHtml('מה המאמנת יודעת');
    const groups = {}; for (const m of st.memory) (groups[m.category] = groups[m.category] || []).push(m);
    return `${U().topbar({ title: 'מה המאמנת יודעת עליי' })}
      <p class="small muted">כל מה שהמאמנת זוכרת. רק את רואה את זה. אפשר לתקן או למחוק כל שורה.</p>
      ${st.memory.length ? Object.entries(groups).map(([c, items]) => `<div class="section-title">${CAT[c] || c}</div><div class="card tight">${items.map(m => memEdit === m.id
        ? `<div class="co-mem-edit"><textarea id="co-mem" class="input" rows="2" maxlength="300">${esc(m.text)}</textarea><div class="btn-row"><button class="btn soft" onclick="MilaCoach.memCancel()">ביטול</button><button class="btn primary" onclick="MilaCoach.memSave('${m.id}')">שמירה</button></div></div>`
        : `<div class="list-row"><div class="body"><div class="t">${esc(m.text)}</div><div class="m">${SRC[m.source] || ''}${CERT[m.certainty] ? ' · ' + CERT[m.certainty] : ''}</div></div>
          ${m.certainty !== 'confirmed' ? `<button class="btn text xs" onclick="MilaCoach.memConfirm('${m.id}')">נכון</button>` : ''}
          <button class="icon-btn" aria-label="עריכה" onclick="MilaCoach.memEditOpen('${m.id}')">${icon('edit', 16)}</button><button class="icon-btn" aria-label="מחיקה" onclick="MilaCoach.memDelete('${m.id}')">${icon('trash', 16)}</button></div>`).join('')}</div>`).join('')
      : U().emptyState({ title: 'עוד לא שמרתי כלום', text: 'כשתספרי לי משהו חשוב, הוא יופיע כאן.', card: true })}
      <div class="section-title">להוסיף משהו שחשוב שאדע</div>
      <div class="card"><div class="input-row co-row"><input id="co-mem-new" class="input" maxlength="300" placeholder="למשל: אני עובדת במשמרות"><button class="btn primary" onclick="MilaCoach.memAdd()">הוספה</button></div></div>`;
  }
  function memEditOpen(id) { memEdit = id; U().render(); }
  function memCancel() { memEdit = null; U().render(); }
  async function memSave(id) { const v = (document.getElementById('co-mem') || {}).value || ''; try { await post('memoryEdit', { id, text: v }); memEdit = null; U().render(); } catch (e) { /* הוצג */ } }
  async function memConfirm(id) { try { await post('memoryConfirm', { id }); U().render(); } catch (e) { /* הוצג */ } }
  function memDelete(id) { U().confirmSheet({ title: 'למחוק את זה?', sub: 'המאמנת לא תזכור את זה יותר.', okText: 'מחיקה', okClass: 'pink', onOk: async () => { await post('memoryDelete', { id }); U().closeSheet(true); U().render(); } }); }
  async function memAdd() { const el = document.getElementById('co-mem-new'); const v = (el && el.value || '').trim(); if (!v) return; try { await post('memoryAdd', { text: v, category: 'context' }); U().render(); } catch (e) { /* הוצג */ } }

  /* ---------- הגדרות המאמנת ---------- */
  function screenSettings() {
    if (needLoad()) return loadingHtml('הגדרות המאמנת');
    const p = st.profile; if (!p) return `${U().topbar({ title: 'הגדרות המאמנת' })}${U().emptyState({ title: 'עוד לא התחלנו' })}`;
    const P = st.catalog.personalities;
    return `${U().topbar({ title: 'הגדרות המאמנת' })}
      <div class="section-title">איך לדבר איתך</div>
      <div class="card tight">${Object.entries(P).map(([k, v]) => `<button class="list-row clickable" onclick="MilaCoach.pref({personality:'${k}'})"><div class="body"><div class="t">${esc(v.name)}</div><div class="m">${esc(v.desc)}</div></div>${p.personality === k ? icon('check', 18) : ''}</button>`).join('')}</div>
      <div class="section-title">הודעות ממני</div>
      <div class="card">
        <div class="field"><label>שעת בדיקה בבוקר</label><input class="input ltr" type="time" value="${esc(p.checkinTime)}" onchange="MilaCoach.pref({checkinTime:this.value})"></div>
        <div class="field"><label>שעות שקטות</label><div class="input-row"><input class="input ltr" type="time" value="${esc(p.quietStart)}" onchange="MilaCoach.pref({quietStart:this.value})"><input class="input ltr" type="time" value="${esc(p.quietEnd)}" onchange="MilaCoach.pref({quietEnd:this.value})"></div></div>
        <div class="field"><label>כמה הודעות ביום, לכל היותר</label><div class="seg">${[0, 1, 2, 3].map(n => `<button class="${p.maxPerDay === n ? 'on' : ''}" onclick="MilaCoach.pref({maxPerDay:${n}})">${n === 0 ? 'בלי' : n}</button>`).join('')}</div></div>
        ${p.pausedUntil ? `<div class="co-rb"><span class="small">בהפסקה עד ${esc(Mila.fmtDate(p.pausedUntil))}</span><button class="btn soft xs" onclick="MilaCoach.pref({resume:true})">לחזור</button></div>`
          : `<div class="field"><label>הפסקה</label><div class="seg">${[1, 3, 7].map(n => `<button onclick="MilaCoach.pref({pauseDays:${n}})">${n === 1 ? 'יום' : n + ' ימים'}</button>`).join('')}</div></div>`}
        <div class="tiny muted">ההודעות מגיעות כהתראה, רק אם ההתראות פעילות במכשיר.</div>
      </div>
      <div class="section-title">פרטיות</div>
      <div class="card tight">
        <button class="list-row clickable" onclick="App.ui.go('coachMemory')"><div class="body"><div class="t">מה המאמנת יודעת עליי</div></div>${icon('chev', 18)}</button>
        <button class="list-row clickable" onclick="MilaCoach.forget()"><div class="body"><div class="t" style="color:var(--pink-ink)">למחוק את כל מה שהמאמנת שמרה</div><div class="m">שיחות, זיכרון, בדיקות וארוחות. האתגרים והנקודות נשארים.</div></div></button>
      </div>
      ${st.planExpires ? `<div class="tiny muted mt">את בבטא עד ${esc(Mila.fmtDate(st.planExpires.slice(0, 10)))}.</div>` : ''}`;
  }
  async function pref(patch) { try { await post('prefs', patch); U().render(); U().toast('נשמר'); } catch (e) { /* הוצג */ } }
  function forget() { U().confirmSheet({ title: 'למחוק הכול?', sub: 'המאמנת תשכח את כל מה שסיפרת לה, ונתחיל מההתחלה. אי אפשר לבטל.', okText: 'למחוק הכול', okClass: 'danger', onOk: async () => { await post('forgetAll'); U().closeSheet(true); review = null; U().tab('coach'); } }); }

  /* ---------- המאמנת של הקבוצה (בתוך מסך קבוצה) ---------- */
  function circleCard(cid) {
    if (!on() || !Api.features.group_coach) return '';
    const s = gc[cid];
    if (!s) { setTimeout(() => loadCircle(cid), 0); return `<div class="card co-gc" id="co-gc"><div class="tiny muted">המאמנת של הקבוצה…</div></div>`; }
    return `<div class="card co-gc" id="co-gc"><div class="co-rb"><span class="bold small">${icon('sparkle', 16)} המאמנת של הקבוצה</span></div><div class="small">${esc(s.text)}</div></div>`;
  }
  async function loadCircle(cid) {
    if (gc[cid] === 0) return; gc[cid] = 0;
    try { gc[cid] = await Api.call('coach/circleSummary', { method: 'POST', body: { circleId: cid } }); } catch (e) { gc[cid] = { text: 'לא הצלחתי לסכם כרגע.' }; }
    const el = document.getElementById('co-gc'); if (el && U().current().name === 'circle' && U().current().params.id === cid) el.outerHTML = circleCard(cid);
  }

  /* ---------- ניהול ---------- */
  const MODE = { off: 'כבוי', admins: 'רק אני', beta: 'בטא', all: 'כולן' };
  const FLAG_HE = { coach: 'המאמנת', coach_ai: 'מודל שפה', journey_weight: 'מסע משקל ואורח חיים', proactive: 'הודעות יזומות', nutrition_log: 'רישום ארוחות', nutrition_estimates: 'הערכת קלוריות', nutrition_photo: 'ארוחה מתמונה', group_coach: 'המאמנת של הקבוצה', ai_kill: 'מתג חירום למודל' };
  const LOCKED = ['nutrition_estimates', 'nutrition_photo'];
  async function adminLoad() { if (adminLoading) return; adminLoading = true; try { admin = await Api.call('admin/coach'); } catch (e) { admin = { error: e.userMessage || 'שגיאה' }; } adminLoading = false; if (cur() === 'admin') U().render(); }
  function adminBody() {
    if (!admin) { adminLoad(); return '<div class="empty"><div class="muted small">טוענות…</div></div>'; }
    if (admin.error) return `<div class="card empty"><div class="t">${esc(admin.error)}</div></div>`;
    const fm = Object.fromEntries((admin.flags || []).map(f => [f.key, f.mode]));
    const beta = new Set((admin.beta || []).map(b => b.user_id));
    const c = admin.counts || {};
    const killed = (fm.ai_kill || 'off') !== 'off';
    return `<div class="card ${killed ? 'co-kill-on' : ''}"><div class="co-rb"><div><div class="bold">מתג חירום למודל</div><div class="tiny muted">${killed ? 'המודל חסום. המאמנת עונה בכללים קבועים.' : 'המודל פעיל (למי שהיכולת פתוחה אצלה).'}</div></div><button class="btn ${killed ? 'soft' : 'danger'} xs" onclick="MilaCoach.adFlag('ai_kill','${killed ? 'off' : 'all'}')">${killed ? 'לשחרר' : 'לעצור הכול'}</button></div></div>
      <div class="section-title">דגלים</div>
      <div class="card tight">${Object.keys(FLAG_HE).filter(k => k !== 'ai_kill').map(k => `<div class="co-flag"><div class="t small">${FLAG_HE[k]}${LOCKED.includes(k) ? ' <span class="tiny muted">(דורש בדיקה מקצועית)</span>' : ''}</div><div class="seg">${Object.entries(MODE).map(([m, l]) => `<button class="${(fm[k] || 'off') === m ? 'on' : ''}" ${LOCKED.includes(k) && m !== 'off' ? 'disabled' : ''} onclick="MilaCoach.adFlag('${k}','${m}')">${l}</button>`).join('')}</div></div>`).join('')}</div>
      <div class="section-title">בטא (30 יום, כל היכולות)</div>
      ${(() => { const row = (u) => `<div class="list-row"><div class="body"><div class="t">${esc(u.name)}</div>${beta.has(u.id) ? `<div class="m">עד ${esc(((admin.beta.find(b => b.user_id === u.id) || {}).expires_at || '').slice(0, 10))}</div>` : ''}</div><button class="switch ${beta.has(u.id) ? 'on' : ''}" role="switch" aria-checked="${beta.has(u.id)}" aria-label="בטא ל${esc(u.name)}" onclick="MilaCoach.adBeta('${u.id}', ${!beta.has(u.id)})"></button></div>`;
        const inB = (admin.users || []).filter(u => beta.has(u.id)), rest = (admin.users || []).filter(u => !beta.has(u.id));
        return `<div class="card tight co-beta">${inB.length ? inB.map(row).join('') : '<div class="small muted" style="padding:12px">עוד אין אף אחת בבטא.</div>'}</div>
        <details class="card co-kb"><summary>להוסיף לבטא (${rest.length})</summary>${rest.map(row).join('')}</details>`; })()}
      <div class="section-title">שימוש</div>
      <div class="ad-grid"><div class="ad-kpi"><div class="v">${c.active || 0}</div><div class="l">פעילות עם מאמנת</div></div><div class="ad-kpi"><div class="v">${c.messages || 0}</div><div class="l">הודעות ב-14 יום</div></div><div class="ad-kpi"><div class="v">${c.executed || 0}</div><div class="l">הצעות שאושרו</div></div><div class="ad-kpi"><div class="v">${c.meals || 0}</div><div class="l">ארוחות שנרשמו</div></div></div>
      <div class="section-title">מודל שפה (14 יום) <small class="muted">גרסת הנחיות ${esc(admin.promptVersion)}</small></div>
      <div class="card tight">${(admin.usage || []).length ? `<table class="ad-tbl"><thead><tr><th>יום</th><th>קריאות</th><th>טוקנים</th><th>שגיאות</th><th>נחסמו</th></tr></thead><tbody>${admin.usage.map(u => `<tr><td>${esc(u.day)}</td><td>${u.calls}</td><td>${u.in_tokens + u.out_tokens}</td><td>${u.errors}</td><td>${u.blocked}</td></tr>`).join('')}</tbody></table>` : '<div class="small muted">עוד לא היו קריאות.</div>'}</div>
      <div class="section-title">בטיחות (14 יום) <small class="muted">רק איזה כלל הופעל, בלי תוכן</small></div>
      <div class="card tight">${(admin.safety || []).length ? `<table class="ad-tbl"><thead><tr><th>יום</th><th>כלל</th><th>חומרה</th><th>שלב</th><th>כמה</th></tr></thead><tbody>${admin.safety.map(s => `<tr><td>${esc(s.day)}</td><td>${esc(s.rule)}</td><td>${esc(s.severity)}</td><td>${esc(s.stage)}</td><td>${s.n}</td></tr>`).join('')}</tbody></table>` : '<div class="small muted">אין אירועים.</div>'}</div>`;
  }
  async function adFlag(key, mode) { try { await Api.call('admin/flag', { method: 'POST', body: { key, mode } }); admin = null; U().render(); } catch (e) { U().fail(e); } }
  async function adBeta(userId, on) { try { await Api.call('admin/beta', { method: 'POST', body: { userId, on } }); admin = null; U().render(); } catch (e) { U().fail(e); } }

  /* ---------- רישום המסכים ---------- */
  function register() {
    const S = App.ui.SCREENS, P = App.ui.POST;
    S.coach = screenCoach; P.coach = afterCoach;
    S.journey = screenJourney; S.coachMemory = screenMemory; S.coachSettings = screenSettings;
    const circle = S.circle; if (circle) S.circle = (params) => circle(params) + (params && params.id ? circleCard(params.id) : '');
  }
  register();
  return { on, boot, reload, startSet, begin, grow, send, quick, decide, checkin, sosSheet, sos, listen, focus, weekly, mealPick, mealVoice, mealAdd, mealDelete, memEditOpen, memCancel, memSave, memConfirm, memDelete, memAdd, pref, forget, adminBody, adFlag, adBeta };
})();
