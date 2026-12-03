/* ============================================================
   מילה — המאמנת האישית (coach.js), שלב 2
   - כרטיס המאמנת בראש "היום": הפעולה הכי רלוונטית עכשיו (בוקר / אמצע יום / ערב / חזרה).
   - המאמנת: שיחה, SOS, בדיקה יומית, הצעות עם "למה עכשיו", החוזה, בירור אחרי פספוסים.
   - המסע: החוזה שלי, התוכנית השבוע, השבוע שלי (תובנות), האסטרטגיה, מה המאמנת יודעת עליי, יומן אוכל, מקורות.
   - הקבוצה: "ביחד" — פיד הצלחות, בקשות תמיכה, תיאום, שאלות למאמנת, שותפת מחויבות, התחייבות זוגית.
   - הגדרות המאמנת והסכמות, ולשונית "מאמנת" בניהול.
   מופיע רק למי שהיכולת פתוחה אצלה (נבדק בשרת). כל השאר רואות את האפליקציה כמו היום. כל פעולה נאכפת בשרת.
   ============================================================ */
const MilaCoach = (() => {
  'use strict';
  const U = () => App.ui;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nl = (s) => esc(s).replace(/\n/g, '<br>');
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const SRC = { user_said: 'אמרת', onboarding: 'מההיכרות', coach_inferred: 'המאמנת הבינה', user_edited: 'ערכת' };
  const CERT = { confirmed: '', likely: 'כנראה', uncertain: 'לא בטוח' };
  const MEAL = { breakfast: 'בוקר', lunch: 'צהריים', dinner: 'ערב', snack: 'נשנוש', other: 'אחר' };
  const PLAN_KIND = { family_meal: 'ארוחה משפחתית', restaurant: 'מסעדה', event: 'אירוע', travel: 'נסיעה', hard_day: 'יום עמוס', other: 'אחר' };
  const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  const FACES = [[1, 'oops', 'קשה'], [2, 'sleepy', 'לא משהו'], [3, 'wink', 'בסדר'], [4, 'smile', 'טוב'], [5, 'happy', 'מעולה']];
  const POST_KIND = { win: ['הצלחה קטנה', 'מה הצלחת היום? גם קטן נחשב'], support: ['צריכה חיזוק', 'מה קשה לך עכשיו?'], plan: ['בואו ניפגש', 'מה, מתי ואיפה?'], question: ['שאלה למאמנת', 'מה תרצי לשאול את המאמנת של הקבוצה?'] };

  let st = null, loading = false, loadErr = null, sending = false, start = { adult: false, consent: false, health_info: false, meal_photos: false, ai_external: false };
  let review = null, memEdit = null, meal = { meal: null, input: 'text', items: null, photoMeal: null }, saved = null, planRes = null, today = null, todayAt = 0, todayLoading = false;
  let admin = null, adminLoading = false, contractEdit = false, addFor = null;
  const feeds = {}; const feedAt = {}; const composer = {}; let replyOpen = null;

  const on = () => !!(Api.isCloud() && Api.features && Api.features.coach);
  const F = (k) => !!(Api.features && Api.features[k]);
  function boot() { document.body.classList.toggle('coach-on', on()); }
  const cur = () => (U().current() || {}).name;
  const mine = ['coach', 'journey', 'coachSettings', 'coachMemory', 'coachStrategy', 'coachMeals', 'coachContract', 'coachKnow'];
  async function load({ quiet = false } = {}) {
    if (loading) return; loading = true; loadErr = null;
    try { st = await Api.call('coach/state'); }
    catch (e) { loadErr = e.userMessage || 'לא הצלחנו לטעון'; }
    finally { loading = false; }
    if (!quiet && mine.includes(cur()) && !U().sheetOpen()) U().render({ keepSheet: true });
  }
  async function post(name, body) {
    try { const r = await Api.call('coach/' + name, { method: 'POST', body: body || {} }); await load({ quiet: true }); todayAt = 0; return r; }
    catch (e) { U().fail(e); throw e; }
  }
  const needLoad = () => { if (!st && !loading && !loadErr) setTimeout(() => load(), 0); return !st; };
  const loadingHtml = (title, back = false) => `${U().topbar({ title, back })}<div class="empty" style="padding-top:30vh"><div class="muted small">${loadErr ? esc(loadErr) : 'טוען…'}</div>${loadErr ? '<button class="btn soft mt" onclick="MilaCoach.reload()">לנסות שוב</button>' : ''}</div>`;
  function reload() { loadErr = null; st = null; load(); }
  const fmt = (d) => (window.Mila && Mila.fmtDate ? Mila.fmtDate(d) : d);
  const row = (onclick, tile, title, sub) => `<button class="list-row clickable card" onclick="${onclick}">${tile}<div class="body"><div class="t">${title}</div>${sub ? `<div class="m">${sub}</div>` : ''}</div>${icon('chev', 18)}</button>`;

  /* ---------- כרטיס המאמנת ב"היום" ---------- */
  function todaySlot() {
    if (!on()) return '';
    if (Date.now() - todayAt > 120000 && !todayLoading) { todayLoading = true; Api.call('coach/today').then(r => { today = r; }).catch(() => {}).finally(() => { todayLoading = false; todayAt = Date.now(); if (cur() === 'today' && !U().sheetOpen()) U().render({ keepSheet: true }); }); }
    const t = today; if (!t || !t.enabled) return '';
    const acts = (t.actions || []).map(a => a.kind === 'checkin' ? `<div class="co-faces">${FACES.map(([v, f, l]) => `<button aria-label="${l}" onclick="MilaCoach.todayCheckin(${v})">${moodFace(f, 32)}<span>${l}</span></button>`).join('')}</div>`
      : a.kind === 'sos' ? `<button class="btn soft xs" onclick="MilaCoach.sosSheet()">${esc(a.label)}</button>`
      : `<button class="btn ${a.kind === 'open_coach' ? 'dark' : 'soft'} xs" onclick="App.tab('coach')">${esc(a.label)}</button>`).join('');
    return `<div class="co-today ${t.phase}" role="region" aria-label="המאמנת">
      <div class="co-today-h"><span class="co-av">${icon('sparkle', 18)}</span><span class="tiny muted">המאמנת${t.unread ? ` · ${t.unread === 1 ? 'הודעה חדשה' : t.unread + ' הודעות חדשות'}` : ''}</span></div>
      <div class="t">${esc(t.title)}</div>${t.text ? `<div class="m">${nl(t.text)}</div>` : ''}
      ${t.pending ? `<button class="co-pending" onclick="App.tab('coach')">${t.pending === 1 ? 'הצעה אחת מחכה לך' : `${t.pending} הצעות מחכות לך`}</button>` : ''}
      <div class="co-today-a">${acts}</div></div>`;
  }
  /* הבית: היעד שלי (אם יש) ואוכל היום (אם יומן האוכל פתוח) — מתוך coach/today, בלי לטעון את כל המאמנת */
  function homeGoal() {
    const t = today; if (!on() || !t || !t.enabled) return '';
    if (!t.weight) return t.canSetGoal ? `<button class="card tight clickable home-row" onclick="App.tab('journey')"><span class="tile sm peach">${icon('target', 18)}</span><span class="body"><span class="t">יעד משקל</span><span class="m">יעד, קצב בריא ושקילה פעם בשבוע. רק אצלך</span></span>${icon('chev', 18)}</button>` : '';
    const w = t.weight; const loss = w.goal < w.start;
    return `<div class="card home-goal" role="region" aria-label="היעד שלי">
      <div class="co-rb" onclick="App.tab('journey')" style="cursor:pointer"><span class="small bold">היעד שלי <span class="tiny muted">· רק אצלך</span></span>${icon('chev', 16)}</div>
      <div class="hg-nums"><span class="hg-now">${esc(String(w.now))}<small> ק״ג</small></span><span class="small muted">יעד ${esc(String(w.goal))} ק״ג</span></div>
      ${w.trend && w.trend.enough ? `<div class="tiny muted">המגמה (מחושבת): ${w.trend.direction === 'down' ? 'יורדת' : w.trend.direction === 'up' ? 'עולה' : 'יציבה'} · ${esc(String(w.trend.now))} ק״ג${F('life_log') ? ` · <span class="link" onclick="event.stopPropagation();App.ui.go('lifeWeight')">לגרף</span>` : ''}</div>` : ''}
      ${loss ? `<div class="co-bar" role="img" aria-label="התקדמות ${w.pct || 0}%"><i style="width:${w.pct || 0}%"></i></div><div class="tiny muted">${w.lost > 0 ? `ירדת ${esc(String(w.lost))} ק״ג מאז ההתחלה` : 'ההתחלה. מכאן זה נבנה.'}</div>` : '<div class="tiny muted">שמירה על המשקל</div>'}
      ${w.due ? `<div class="hg-weigh"><label class="small" for="co-hw">${icon('clock', 14)} השקילה השבועית מחכה</label><div class="btn-row"><input id="co-hw" class="input" inputmode="decimal" placeholder="ק״ג" style="max-width:110px"><button class="btn primary sm" onclick="MilaCoach.homeWeigh()">רישום</button></div></div>` : `<div class="tiny muted mt">השקילה הבאה ביום ${esc(w.weighDayName)} ב-${esc(w.weighTime)}</div>`}
    </div>`;
  }
  async function homeWeigh() {
    const el = document.getElementById('co-hw'); const value = el && el.value; if (!value) return;
    try { const r = await Api.call('coach/weightIn', { method: 'POST', body: { value } }); U().toast(r.line ? r.line.slice(0, 90) : 'נרשם.', 'lime'); todayAt = 0; st = null; U().render(); } catch (e) { U().fail(e); }
  }
  function homeFood() {
    const t = today; if (!on() || !t || !t.enabled || !Array.isArray(t.meals)) return '';
    const done = new Set(t.meals);
    return `<div class="section-title">אוכל היום <small onclick="App.ui.go('coachMeals')" style="cursor:pointer">היומן</small></div>
      <div class="card home-food">
        <div class="chips">${['breakfast', 'lunch', 'dinner', 'snack'].map(k => `<button class="chip select ${done.has(k) ? 'on' : ''}" onclick="MilaCoach.homeMeal('${k}')">${done.has(k) ? icon('check', 13) + ' ' : ''}${MEAL[k]}</button>`).join('')}</div>
        <div class="tiny muted mt">${done.size ? 'רשום. אפשר להוסיף עוד.' : 'לוחצים על הארוחה וכותבים במילים מה אכלת.'}</div>
        ${F('nutrition_photo') ? `<div class="btn-row mt"><button class="btn soft sm" onclick="MilaCoach.homeCam()">${icon('camera', 16)} לצלם את הצלחת</button></div>` : ''}
      </div>
      <button class="btn text sm home-sos" onclick="MilaCoach.sosSheet()">רגע קשה עם אוכל? אני כאן</button>`;
  }
  /* רישום ארוחה ישר מהבית: גיליון קטן, בלי לעבור מסך */
  function homeMeal(k) {
    U().sheet(`<div class="sheet-title">${MEAL[k] === 'נשנוש' ? 'נשנוש' : 'ארוחת ' + MEAL[k]}</div><div class="sheet-sub">מה אכלת? במילים שלך, בלי כמויות.</div>
      <div class="input-row co-row"><input id="hm-t" class="input" maxlength="300" placeholder="למשל: שקשוקה עם לחם" onkeydown="if(event.key==='Enter')MilaCoach.homeMealSave('${k}')">${SR ? `<button class="icon-btn" aria-label="הקלטה" onclick="MilaCoach.listen('hm-t', () => {})">${icon('mic', 20)}</button>` : ''}</div>
      <button class="btn primary mt" onclick="MilaCoach.homeMealSave('${k}')">רישום</button>
      <div class="btn-row mt">${F('nutrition_photo') ? `<button class="btn soft sm" onclick="App.closeSheet(); MilaCoach.homeCam()">${icon('camera', 16)} לצלם</button>` : ''}<button class="btn text sm" onclick="App.closeSheet(); App.ui.go('coachMeals')">היומן</button></div>`);
    setTimeout(() => { const el = document.getElementById('hm-t'); if (el) el.focus(); }, 300);
  }
  async function homeMealSave(k) {
    const el = document.getElementById('hm-t'); const text = el && el.value.trim(); if (!text) return;
    try { const r = await Api.call('coach/mealAdd', { method: 'POST', body: { meal: k, text } }); U().closeSheet(true); U().toast((r && r.line) || 'רשמתי.', 'lime'); todayAt = 0; st = null; if (typeof MilaLife !== 'undefined') MilaLife.foodReset && MilaLife.foodReset(); U().render(); } catch (e) { U().fail(e); }
  }
  async function todayCheckin(mood) { try { await post('checkin', { mood }); U().tab('coach'); } catch (e) { /* הוצג */ } }

  /* ---------- המאמנת: שיחה ---------- */
  function intro() {
    const ck = (k, label) => `<button class="co-check ${start[k] ? 'on' : ''}" role="checkbox" aria-checked="${start[k]}" onclick="MilaCoach.startSet('${k}')"><span class="box">${start[k] ? icon('check', 14) : ''}</span>${label}</button>`;
    return `${U().topbar({ title: 'המאמנת', back: false })}
      <div class="card co-intro">
        <div class="co-hi">${icon('sparkle', 26)}</div>
        <div class="t">המאמנת שלך לתזונה ולאורח חיים</div>
        <p class="m">בונה איתך תוכנית שמתאימה לחיים שלך, בודקת איתך כל יום, ומשנה כיוון כשמשהו לא עובד. כל פעולה קורית רק אחרי שתאשרי.</p>
        <ul class="co-list">
          ${F('weight_goals') ? '<li>אם תרצי, נקבע יחד יעד משקל, קצב בריא ושקילה פעם בשבוע. בלי ספירת קלוריות.</li><li>אני לא רופאה: במצב רפואי, כמו סוכרת, תרופות או הריון, נתאם עם הרופאה שלך.</li>' : '<li>אני לא רופאה ולא דיאטנית. אין אצלי ספירת קלוריות ואין שקילה.</li>'}
          <li>מה שתספרי לי נשמר רק אצלך. אפשר לראות, לתקן ולמחוק הכול בכל רגע.</li>
          <li>החברות בקבוצות לא רואות את השיחה שלנו, את מה שאכלת או מידע בריאותי.</li>
          <li>אם יהיה לך קשה באמת, אפנה אותך לעזרה אנושית (ער״ן 1201).</li>
        </ul>
        ${ck('adult', 'אני בת 18 ומעלה')}
        ${ck('consent', 'קראתי, ואני מסכימה שהמאמנת תשמור את מה שאספר לה')}
        ${F('ai_external') ? ck('ai_external', 'תשובות חכמות יותר בעזרת Claude. ההודעות נשלחות ל-Anthropic לפי מדיניות הפרטיות <span class="muted">(מומלץ, לא חובה)</span>') : ''}
        ${F('nutrition_photo') ? ck('meal_photos', 'לנתח תמונות של ארוחות. התמונה לא נשמרת <span class="muted">(לא חובה)</span>') : ''}
        <details class="co-more"><summary>מידע בריאותי (לא חובה)</summary>
          ${ck('health_info', st.catalog.consents.health_info)}
        </details>
        <button class="btn primary block mt" ${start.adult && start.consent ? '' : 'disabled'} onclick="MilaCoach.begin()">מתחילות</button>
        <div class="tiny muted mt"><a href="/privacy">מדיניות הפרטיות</a></div>
      </div>`;
  }
  function startSet(k) { start[k] = !start[k]; U().render(); }
  async function begin() { try { await post('start', { ...start }); U().render(); } catch (e) { /* הוצג */ } }

  function bubble(m) {
    const crisis = (m.meta && (m.meta.rule === 'crisis_self_harm' || m.meta.sos === 'crisis'));
    const emergency = m.meta && m.meta.rule === 'medical_emergency';
    return `<div class="co-msg ${m.role === 'user' ? 'me' : 'her'} ${m.source === 'safety' ? 'safe' : ''} ${m.meta && m.meta.contract ? 'contract' : ''}"><div class="co-b">${nl(m.text)}</div>
      ${m.role !== 'user' && m.meta && m.meta.why ? `<details class="co-whybox"><summary>למה קיבלתי את זה?</summary><div class="tiny">${esc(m.meta.why)}</div></details>` : ''}
      ${crisis ? `<div class="co-help"><a class="btn soft xs" href="tel:1201">${icon('call', 14)} ער״ן 1201</a><a class="btn soft xs" href="https://sahar.org.il" target="_blank" rel="noopener">סה״ר בצ׳אט</a></div>` : ''}
      ${emergency ? `<div class="co-help"><a class="btn soft xs" href="tel:101">${icon('call', 14)} מד״א 101</a></div>` : ''}</div>`;
  }
  function actionCard(a) {
    if (a.status === 'proposed') return `<div class="co-act"><div class="t">${esc(a.label)}</div>${a.detail ? `<div class="m">${esc(a.detail)}</div>` : ''}${a.why ? `<div class="co-why">${a.tool === 'create_challenge' || a.tool === 'end_commitment' ? '<b>למה עכשיו:</b> ' : ''}${esc(a.why)}</div>` : ''}<div class="btn-row"><button class="btn soft" onclick="MilaCoach.decide('${a.id}', false)">לא עכשיו</button><button class="btn primary" onclick="MilaCoach.decide('${a.id}', true)">כן, יאללה</button></div></div>`;
    if (a.status === 'executed') return `<div class="co-act done">${icon('check', 16)} ${esc(a.label)}</div>`;
    if (a.status === 'failed') return `<div class="co-act done">${esc((a.result && a.result.hint) || 'זה לא הצליח')}</div>`;
    return '';
  }
  function chat() {
    const p = st.profile; const pers = (st.catalog.personalities[p.personality] || {}).name || '';
    const msgs = st.messages; const last = msgs[msgs.length - 1];
    const quick = last && last.role === 'coach' && last.meta && last.meta.quick ? last.meta.quick : null;
    const lastAt = last && last.at ? last.at : '';
    const cards = st.actions.filter(a => a.status === 'proposed' || a.status === 'executed' || a.status === 'failed').reverse();
    // כל כרטיס הצעה מופיע מיד אחרי ההודעה שהוא שייך אליה — כך הסדר בשיחה נשמר
    const ids = new Set(msgs.map(m => m.id)); const byMsg = {}; const loose = [];
    for (const a of cards) { if (a.messageId && ids.has(a.messageId)) (byMsg[a.messageId] = byMsg[a.messageId] || []).push(a); else if (a.status === 'proposed' || (a.decidedAt || '') >= lastAt) loose.push(a); }
    const waitLine = sending ? (waitSec >= 18 ? 'עוד כמה שניות, אני כאן' : waitSec >= 7 ? 'חושבת על זה איתך…' : 'המאמנת כותבת…') : '';
    const checkin = p.status === 'active' && !st.checkin;
    return `${U().topbar({ title: 'המאמנת', subtitle: pers, back: false, end: `<button class="icon-btn" aria-label="הגדרות המאמנת" onclick="App.ui.go('coachSettings')">${icon('settings', 20)}</button>` })}
      <button class="co-sos" onclick="MilaCoach.sosSheet()">אני צריכה אותך עכשיו</button>
      ${checkin ? `<div class="co-checkin"><div class="t">איך את היום?</div><div class="co-faces">${FACES.map(([v, f, l]) => `<button aria-label="${l}" onclick="MilaCoach.checkin(${v})">${moodFace(f, 34)}<span>${l}</span></button>`).join('')}</div></div>` : ''}
      <div class="co-thread" id="co-thread">${msgs.map(m => bubble(m) + (byMsg[m.id] || []).map(actionCard).join('')).join('')}
        ${loose.map(actionCard).join('')}
        ${sending ? `<div class="co-msg her" role="status" aria-live="polite"><div class="co-b co-wait"><span class="co-typing"><i></i><i></i><i></i></span><span class="co-wait-t">${waitLine}</span></div></div>` : ''}
        ${extNudge()}
        ${quick && !sending ? `<div class="co-quick">${quick.map((q, i) => `<button class="chip select" onclick="MilaCoach.quick(${i})">${esc(q.label)}${q.sub ? `<small>${esc(q.sub)}</small>` : ''}</button>`).join('')}</div>` : ''}
      </div>
      ${p.status === 'active' && !(st.ai && st.ai.on) ? '<div class="co-mode tiny muted">כרגע אני עונה לפי כללים קבועים</div>' : ''}
      <div class="co-compose"><div class="co-box" id="co-box">
        <textarea id="co-in" rows="1" maxlength="1000" aria-label="הודעה למאמנת" placeholder="${p.status === 'onboarding' ? 'אפשר גם לכתוב במילים שלך…' : 'כתבי למאמנת…'}" oninput="MilaCoach.grow(this)" onkeydown="MilaCoach.key(event)"></textarea>
        <div class="co-tools"><div class="co-tools-start"></div><div class="co-tools-end">
          ${SR ? `<button class="co-tool" aria-label="הקלטה" title="הקלטה" onclick="MilaCoach.listen('co-in', () => MilaCoach.grow(document.getElementById('co-in')))">${icon('mic', 20)}</button>` : ''}
          <button class="co-send" aria-label="שליחה" title="שליחה" ${sending ? 'disabled' : ''} onclick="MilaCoach.send()">${icon('arrowUp', 20)}</button>
        </div></div>
      </div></div>`;
  }
  /* בלי הסכמה לספק חיצוני, השיחה רצה על מודל פשוט ואיטי יותר. שואלות פעם אחת, במקום שבו זה רלוונטי */
  function extNudge() {
    if (!F('ai_external') || !st.consents || st.consents.ai_external || !st.profile || st.profile.status !== 'active' || (st.profile.step || 0) < 10) return '';
    if ((st.actions || []).some(a => a.status === 'proposed')) return '';   // כרטיס אחד בכל פעם
    try { if (localStorage.getItem('mila_ext_nudge') === 'no') return ''; } catch { /* בלי אחסון: מציגות */ }
    return `<div class="co-act"><div class="t">רוצה שאענה לך בעזרת Claude?</div><div class="m">עכשיו אני עונה במודל פשוט יותר, ולפעמים זה מורגש. עם Claude התשובות מדויקות ואישיות יותר. ההודעות שלך יישלחו ל-Anthropic לפי מדיניות הפרטיות, ואפשר לבטל בהגדרות המאמנת.</div>
      <div class="btn-row"><button class="btn soft" onclick="MilaCoach.extNo()">לא עכשיו</button><button class="btn primary" onclick="MilaCoach.consent('ai_external', true)">כן, מאשרת</button></div></div>`;
  }
  function extNo() { try { localStorage.setItem('mila_ext_nudge', 'no'); } catch { /* לא נורא */ } U().render(); }
  /* ניתוח תמונה צריך הסכמה: שואלות ברגע שלוחצות על המצלמה, ולא שולחות אותה להגדרות */
  const camReady = () => !!(st && st.consents && st.consents.meal_photos);
  function camAsk(then) {
    if (camReady()) return then && then();
    U().sheet(`<div class="sheet-title">לנתח את התמונה?</div><div class="sheet-sub">התמונה נשלחת לניתוח ולא נשמרת אצלנו. נשמרים רק הרכיבים שתאשרי. אפשר לבטל בהגדרות המאמנת.</div>
      <div class="btn-row mt"><button class="btn soft" onclick="App.closeSheet()">לא עכשיו</button><button class="btn primary" onclick="MilaCoach.camOk()">כן, מאשרת</button></div>`);
    camThen = then;
  }
  let camThen = null;
  async function camOk() { try { await post('consent', { kind: 'meal_photos', granted: true }); U().closeSheet(true); camThen = null; U().render(); U().toast('מאושר. עכשיו אפשר לצלם את הצלחת.', 'lime'); } catch (e) { /* הוצג */ } }
  function screenCoach() {
    if (!on()) return `${U().topbar({ title: 'המאמנת', back: false })}${U().emptyState({ title: 'המאמנת עוד לא פתוחה אצלך' })}`;
    if (needLoad()) return loadingHtml('המאמנת');
    if (!st.enabled) return `${U().topbar({ title: 'המאמנת', back: false })}${U().emptyState({ title: 'המאמנת עוד לא פתוחה אצלך' })}`;
    return st.profile ? chat() : intro();
  }
  function afterCoach() { if (document.getElementById('co-thread')) window.scrollTo({ top: document.body.scrollHeight }); }
  function grow(el) { if (!el) return; el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 160) + 'px'; const box = document.getElementById('co-box'); if (box) box.classList.toggle('has-text', !!el.value.trim()); }
  /* Enter שולח במחשב (Shift+Enter = שורה חדשה). בטלפון Enter הוא שורה חדשה, ושולחים בכפתור — כמו בכל צ׳אט */
  const finePointer = () => !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  function key(e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && finePointer()) { e.preventDefault(); send(); } }
  let waitSec = 0, waitTimer = null;
  function waitStart() { waitSec = 0; clearInterval(waitTimer); waitTimer = setInterval(() => { waitSec++; if (waitSec === 7 || waitSec === 18) { const el = document.querySelector('.co-wait-t'); if (el) el.textContent = waitSec >= 18 ? 'עוד כמה שניות, אני כאן' : 'חושבת על זה איתך…'; } }, 1000); }
  function waitStop() { clearInterval(waitTimer); waitTimer = null; waitSec = 0; }
  async function sendRaw(body) {
    if (sending) return; sending = true; waitStart();
    st.messages.push({ id: 'tmp', role: 'user', text: body.text || body.label || '', meta: {} }); U().render(); afterCoach();
    try { await Api.call('coach/send', { method: 'POST', body }); } catch (e) { U().fail(e); }
    sending = false; waitStop(); todayAt = 0; await load({ quiet: true }); U().render(); afterCoach();
  }
  function send() { const el = document.getElementById('co-in'); const text = (el && el.value || '').trim(); if (!text) return; sendRaw({ text }); }
  function quick(i) { const m = st.messages[st.messages.length - 1]; const q = m && m.meta && m.meta.quick && m.meta.quick[i]; if (q) sendRaw({ value: q.value, label: q.label }); }
  async function decide(id, accept) {
    try { const r = await post('decide', { actionId: id, accept }); if (accept && r.action && r.action.status === 'executed') { U().toast('נוסף.', 'lime'); if (Api.isCloud()) Api.sync().catch(() => {}); } U().render(); afterCoach(); } catch (e) { /* הוצג */ }
  }
  async function checkin(mood) { try { await post('checkin', { mood }); U().render(); afterCoach(); } catch (e) { /* הוצג */ } }
  function sosSheet() {
    const o = (st && st.catalog.sos) || { urge: 'בא לי לאכול עכשיו', slip: 'אכלתי יותר ממה שתכננתי', low: 'קשה לי, אני מרגישה רע', crisis: 'אני לא מרגישה בטוחה' };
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
  function contractCard(compact) {
    const c = st.contract;
    if (!c) return row(`App.ui.go('coachContract')`, `<span class="tile sm lav">${icon('pencil', 18)}</span>`, 'החוזה שלי עם עצמי', 'למה עכשיו, מה חשוב לי, ומה אני מתחייבת');
    return `<div class="card co-contract" onclick="App.ui.go('coachContract')" role="button">
      <div class="co-rb"><span class="bold small">החוזה שלי</span>${c.signed_at ? `<span class="tiny muted">${icon('check', 12)} חתום</span>` : '<span class="chip lav">עוד לא חתום</span>'}</div>
      ${c.why ? `<div class="co-q">"${esc(c.why)}"</div>` : ''}${!compact && c.matters ? `<div class="small muted">מה חשוב לי: ${esc(c.matters)}</div>` : ''}${!compact && c.promise ? `<div class="small">${esc(c.promise)}</div>` : ''}</div>`;
  }
  function weekBlock() {
    const s = st.strategy || {}; const a = (s.actions || [])[0];
    return `<div class="section-title">התוכנית שלי השבוע</div><div class="card">
      ${s.focus ? `<div class="small muted">מיקוד: ${esc(s.focus.label)}</div>` : ''}
      ${s.week && s.week.focus ? `<div class="bold">${esc(s.week.focus)}</div>` : ''}
      ${(s.habits || []).length ? `<div class="co-habits">${s.habits.map(h => `<span class="chip">${esc(h.title)}${h.week ? ` · ${esc(h.week)}` : ''}</span>`).join('')}</div>` : ''}
      ${a ? `<div class="co-next"><div class="small"><b>הצעד הבא:</b> ${esc(a.title)}</div><div class="tiny muted">${esc(a.why)}</div><button class="btn soft xs mt" onclick="MilaCoach.takeAction('${esc(a.libraryId)}')">רוצה את זה</button></div>` : ''}
      ${(st.plans || []).length ? `<div class="co-plans">${st.plans.map(p => `<div class="co-rb small"><span>${esc(fmt(p.local_date))}${p.time ? ' ' + esc(p.time) : ''} · ${esc(p.title)}</span><button class="icon-btn" aria-label="מחיקה" onclick="MilaCoach.planDelete('${p.id}')">${icon('x', 14)}</button></div>`).join('')}</div>` : ''}
      <button class="btn text xs mt" onclick="MilaCoach.planSheet()">${icon('plus', 14)} יש לי אירוע השבוע</button>
    </div>`;
  }
  function weeklyBlock() {
    if (!review) return row('MilaCoach.weekly()', `<span class="tile sm lav">${icon('chart', 18)}</span>`, 'השבוע שלי', 'מה למדתי עלייך, מה עזר, ובמה להתמקד');
    if (!review.enough) return `<div class="card co-review">${nl(review.text)}</div>`;
    const sec = review.sections || {}; const L = st.catalog.weeklySections;
    return `<div class="card co-review">${Object.entries(L).map(([k, label]) => { const v = sec[k]; const arr = Array.isArray(v) ? v : v ? [v] : []; return arr.length ? `<div class="co-sec"><div class="bold small">${esc(label)}</div>${arr.map(x => `<div class="small">• ${esc(x.text)}</div>`).join('')}</div>` : ''; }).join('')}
      <div class="tiny muted mt">כל תובנה כאן נשענת על הדיווחים, הבדיקות והשיחות שלך מהשבוע.</div></div>`;
  }
  /* יעד משקל: פרטי, רק אצלה. המספרים מחושבים בשרת (weight.js), כאן רק מוצגים */
  const WD = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  /* שעת שקילה בתוך השעות השקטות → התזכורת לא תגיע. מסבירות במקום, לפני שהיא מגלה לבד */
  const toMin = (hm) => { const [h, m] = String(hm || '').split(':').map(Number); return h * 60 + (m || 0); };
  function quietNote(t) {
    const p = st.profile || {}; if (!t || !p.quietStart || !p.quietEnd) return '';
    const x = toMin(t), a = toMin(p.quietStart), b = toMin(p.quietEnd);
    const inQ = a <= b ? x >= a && x < b : x >= a || x < b;
    return inQ ? `השעה ${t} בתוך השעות השקטות שלך, מ-${p.quietStart} עד ${p.quietEnd}, אז התזכורת לא תגיע. כדאי לבחור ${p.quietEnd} או מאוחר יותר.` : '';
  }
  function quietCheck(el) { const n = document.getElementById('g-tq'); if (!n) return; const t = quietNote(el.value); n.textContent = t || 'אזכיר לך ביום ובשעה האלה, חוץ משעות שקטות.'; n.className = t ? 'small co-warn' : 'tiny muted'; }
  function goalCard() {
    const w = st.weight; if (!w) return '';
    if (!w.goal) return w.canSet ? row('MilaCoach.goalSheet()', `<span class="tile sm peach">${icon('target', 18)}</span>`, 'יעד משקל', 'יעד, קצב בריא ושקילה פעם בשבוע. רק אצלך') : '';
    const g = w.goal, p = w.progress || {};
    const pct = p.pct != null ? p.pct : 0;
    return `<div class="section-title">היעד שלי <small class="muted">רק אצלך</small></div><div class="card co-goal">
      <div class="co-rb"><span class="bold">${esc(String(p.now || g.start))} ק״ג</span><span class="small muted">יעד ${esc(String(g.goal))} ק״ג</span></div>
      ${g.goal < g.start ? `<div class="co-bar" role="img" aria-label="התקדמות ${pct}%"><i style="width:${pct}%"></i></div><div class="tiny muted">${p.lost > 0 ? `ירדת ${esc(String(p.lost))} ק״ג מתוך ${esc(String(Math.round((g.start - g.goal) * 10) / 10))}` : 'ההתחלה'} · קצב ${esc(String(g.pace))} ק״ג בשבוע</div>` : '<div class="tiny muted">שמירה על המשקל</div>'}
      ${g.status === 'paused' ? '<div class="small mt">היעד מושהה. השקילה לא תוזכר.</div>' : w.due
        ? `<div class="co-weigh mt"><label class="small" for="co-w">השקילה השבועית (יום ${esc(g.weighDayName)} ב-${esc(g.weighTime)})</label><div class="btn-row"><input id="co-w" class="input" inputmode="decimal" placeholder="ק״ג" style="max-width:120px"><button class="btn primary" onclick="MilaCoach.weighIn()">רישום</button></div></div>`
        : `<div class="tiny muted mt">השקילה הבאה ביום ${esc(g.weighDayName)} ב-${esc(g.weighTime)}. פעם בשבוע מספיק: מסתכלות על המגמה.</div>`}
      ${g.status !== 'paused' && quietNote(g.weighTime) ? `<div class="small co-warn mt">${esc(quietNote(g.weighTime))}</div>` : ''}
      ${w.trend ? `<div class="small mt" style="white-space:pre-line">${esc(w.trend.text.split('\n')[0])}</div>` : ''}
      <div class="btn-row mt"><button class="btn soft xs" onclick="MilaCoach.goalSheet(true)">לשנות יעד, קצב, יום או שעה</button>${F('life_log') ? `<button class="btn soft xs" onclick="App.ui.go('lifeWeight')">${icon('chart', 14)} מגמה והיסטוריה</button>` : ''}</div>
    </div>`;
  }
  function goalSheet(edit) {
    const g = st.weight && st.weight.goal;
    const paces = [0.25, 0.5, 0.75, 1].map(v => `<option value="${v}"${g && g.pace === v ? ' selected' : (!g && v === 0.5 ? ' selected' : '')}>${v === 0.25 ? 'רבע קילו' : v === 0.5 ? 'חצי קילו' : v === 0.75 ? '750 גרם' : 'קילו'} בשבוע</option>`).join('');
    U().sheet(`<div class="sheet-title">${edit ? 'לשנות יעד, קצב או מועד שקילה' : 'יעד משקל'}</div>
      <div class="sheet-sub">נשמר רק אצלך, לא מוצג בקבוצה. היעד לא יורד מתחת לטווח הבריא לגובה שלך, והקצב לא עולה על קילו בשבוע.</div>
      ${edit ? '' : `<label class="small">משקל היום (ק״ג)<input id="g-w" class="input" inputmode="decimal"></label><label class="small">גובה (ס״מ)<input id="g-h" class="input" inputmode="numeric"></label>`}
      <label class="small">יעד (ק״ג)<input id="g-g" class="input" inputmode="decimal" value="${g ? esc(String(g.goal)) : ''}"></label>
      <label class="small">קצב<select id="g-p" class="input">${paces}</select></label>
      <div class="btn-row"><label class="small" style="flex:1">יום שקילה<select id="g-d" class="input">${WD.map((d, i) => `<option value="${i}"${(g ? g.weighDay : new Date().getDay()) === i ? ' selected' : ''}>${d}</option>`).join('')}</select></label>
      <label class="small" style="flex:1">שעה<input id="g-t" class="input" type="time" value="${esc(g && g.weighTime || '07:30')}" oninput="MilaCoach.quietCheck(this)" onchange="MilaCoach.quietCheck(this)"></label></div>
      ${(() => { const t = quietNote(g && g.weighTime || '07:30'); return `<div id="g-tq" class="${t ? 'small co-warn' : 'tiny muted'}" role="status">${esc(t || 'אזכיר לך ביום ובשעה האלה, חוץ משעות שקטות.')}</div>`; })()}
      <button class="btn primary mt" onclick="MilaCoach.goalSave(${edit ? 'true' : 'false'})">שמירה</button>
      ${edit ? `<div class="btn-row mt"><button class="btn soft sm" onclick="MilaCoach.goalAct('pause')">${g.status === 'paused' ? 'להמשיך' : 'להשהות'}</button><button class="btn text sm" onclick="MilaCoach.goalAct('delete')">למחוק את היעד והשקילות</button></div>` : ''}`);
  }
  async function goalSave(edit) {
    const v = (id) => { const el = document.getElementById(id); return el ? el.value : undefined; };
    const body = edit ? { goal: v('g-g'), pace: Number(v('g-p')), weighDay: Number(v('g-d')), weighTime: v('g-t') } : { action: 'create', weight: v('g-w'), height: v('g-h'), goal: v('g-g'), pace: Number(v('g-p')), weighDay: Number(v('g-d')), weighTime: v('g-t') };
    try { const r = await post('weightUpdate', body); U().closeSheet(true); U().render(); if (r && r.text) U().sheet(`<div class="sheet-title">התוכנית שלך</div><div class="small" style="white-space:pre-line">${esc(r.text)}</div><button class="btn primary mt" onclick="App.closeSheet()">סגור</button>`); } catch (e) { /* הוצג */ }
  }
  async function goalAct(action) {
    if (action === 'delete' && !confirm('למחוק את היעד ואת כל השקילות? אי אפשר לשחזר.')) return;
    try { await post('weightUpdate', { action }); U().closeSheet(true); U().toast(action === 'delete' ? 'נמחק.' : 'עודכן.', 'lime'); U().render(); } catch (e) { /* הוצג */ }
  }
  async function weighIn() {
    const el = document.getElementById('co-w'); const value = el && el.value; if (!value) return;
    try { const r = await post('weightIn', { value }); U().toast(r.line ? r.line.slice(0, 90) : 'נרשם.', 'lime'); U().render(); } catch (e) { /* הוצג */ }
  }
  function screenJourney() {
    if (!on()) return `${U().topbar({ title: 'המסע', back: false })}${U().emptyState({ title: 'המסע עוד לא פתוח אצלך' })}`;
    if (needLoad()) return loadingHtml('המסע');
    if (!st.profile || st.profile.status === 'onboarding') return `${U().topbar({ title: 'המסע', back: false })}${U().emptyState({ mood: 'wink', title: 'מתחילות אצל המאמנת', text: 'כמה שאלות קצרות, ואז המסע שלך יופיע כאן.', actions: `<button class="btn primary" onclick="App.tab('coach')">למאמנת</button>` })}`;
    const pv = st.profileView || { coverage: 0 };
    return `${U().topbar({ title: 'המסע', subtitle: st.journey ? st.journey.name : '', back: false })}
      ${contractCard(true)}
      ${goalCard()}
      ${weekBlock()}
      <div class="section-title">השבוע שלי</div>${weeklyBlock()}
      ${typeof MilaLife !== 'undefined' && F('life_log') ? `<div class="section-title">מה הנתונים שלי אומרים</div>${MilaLife.journeyRows(st)}` : ''}
      <div class="section-title">עוד</div>
      ${row(`App.ui.go('coachStrategy')`, `<span class="tile sm lime">${icon('target', 18)}</span>`, 'האסטרטגיה שלי', st.strategy && st.strategy.version ? `גרסה ${st.strategy.version}` : '')}
      ${row(`App.ui.go('coachKnow')`, `<span class="tile sm mint">${icon('eye', 18)}</span>`, 'מה המאמנת יודעת עליי, ואיך', `מה אמרת, מה עבד, ומה היא רק חושדת · מכירה אותך ב-${pv.coverage}%`)}
      ${F('nutrition_log') ? row(`App.ui.go('coachMeals')`, `<span class="tile sm peach">${icon('coffee', 18)}</span>`, 'יומן אוכל', 'בלי מספרים. רק לראות דפוסים') : ''}
      <details class="co-kb card"><summary>על מה זה מבוסס</summary>${st.catalog.knowledge.map(k => `<div class="co-kb-i"><div class="bold small">${esc(k.title)}</div><div class="small">${esc(k.text)}</div><a class="tiny" href="${esc(k.source.url)}" target="_blank" rel="noopener">${esc(k.source.name)}</a><div class="tiny muted">גרסה ${k.version} · עודכן ${esc(k.updated)}</div></div>`).join('')}<div class="tiny muted mt">מידע כללי ממקורות רשמיים. הוא לא מחליף ייעוץ אישי של רופאה או דיאטנית.</div></details>`;
  }
  async function weekly() { try { review = await Api.call('coach/weekly', { method: 'POST', body: {} }); U().render(); } catch (e) { U().fail(e); } }
  async function takeAction(libraryId) { try { await Api.call('action/createPersonalWord', { method: 'POST', body: { libraryId } }); U().toast('נוסף. הוא מחכה לך בהיום.', 'lime'); if (Api.isCloud()) await Api.sync().catch(() => {}); await post('strategy'); U().render(); } catch (e) { U().fail(e); } }
  function planSheet() {
    const t = new Date(); const opt = Array.from({ length: 8 }, (_, i) => { const d = new Date(t.getTime() + i * 86400000); const v = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(d); return `<option value="${v}">${i === 0 ? 'היום' : i === 1 ? 'מחר' : DAYS[d.getDay()]} · ${v.slice(8)}.${v.slice(5, 7)}</option>`; }).join('');
    U().sheet(`<div class="sheet-title">אירוע שכדאי להתכונן אליו</div><div class="sheet-sub">אזכיר לך מראש, ונחשוב יחד איך להגיע אליו.</div>
      <div class="field"><label>מה?</label><input id="co-plan-t" class="input" maxlength="80" placeholder="למשל: ארוחת שישי אצל אמא"></div>
      <div class="field"><label>סוג</label><select id="co-plan-k" class="input">${Object.entries(PLAN_KIND).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
      <div class="input-row co-row"><select id="co-plan-d" class="input">${opt}</select><input id="co-plan-h" class="input ltr" type="time"></div>
      <div class="btn-row mt"><button class="btn soft" onclick="App.closeSheet()">ביטול</button><button class="btn primary" onclick="MilaCoach.planSave()">שמירה</button></div>`);
  }
  async function planSave() { const v = (id) => (document.getElementById(id) || {}).value || ''; try { await post('planAdd', { title: v('co-plan-t'), kind: v('co-plan-k'), date: v('co-plan-d'), time: v('co-plan-h') || null }); U().closeSheet(true); U().render(); U().toast('נרשם'); } catch (e) { /* הוצג */ } }
  async function planDelete(id) { try { await post('planDelete', { id }); U().render(); } catch (e) { /* הוצג */ } }

  /* ---------- החוזה ---------- */
  function screenContract() {
    if (needLoad()) return loadingHtml('החוזה שלי', true);
    const c = st.contract || {}; const f = (id, label, val, hint) => `<div class="field"><label>${label}</label><textarea id="${id}" class="input" rows="2" maxlength="300">${esc(val || '')}</textarea>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
    return `${U().topbar({ title: 'החוזה שלי' })}
      <p class="small muted">החוזה הזה הוא שלך, במילים שלך. המאמנת תזכיר לך אותו רק כשזה עוזר — אף פעם לא כדי להאשים.</p>
      <div class="card">
        ${f('co-c-why', 'למה עכשיו', c.why)}${f('co-c-matters', 'מה הכי חשוב לי בחיים', c.matters)}${f('co-c-promise', 'ההתחייבות שלי', c.promise)}
        ${f('co-c-hard', 'מה אני רוצה להגיד לעצמי ביום קשה', c.hard_day, 'למשל: "גם צעד קטן הוא צעד"')}
        <div class="btn-row"><button class="btn soft" onclick="MilaCoach.contractSave(false)">שמירה</button><button class="btn primary" onclick="MilaCoach.contractSave(true)">${c.signed_at ? 'שמירה' : 'שמירה וחתימה'}</button></div>
        ${c.signed_at ? `<div class="tiny muted mt">נחתם ב-${esc(fmt(c.signed_at.slice(0, 10)))}${c.version > 1 ? ` · גרסה ${c.version}` : ''}</div>` : ''}
      </div>`;
  }
  async function contractSave(sign) { const v = (id) => (document.getElementById(id) || {}).value || ''; try { await post('contract', { why: v('co-c-why'), matters: v('co-c-matters'), promise: v('co-c-promise'), hardDay: v('co-c-hard'), sign: !!sign }); U().toast('נשמר'); U().back('journey'); } catch (e) { /* הוצג */ } }

  /* ---------- האסטרטגיה ---------- */
  function screenStrategy() {
    if (needLoad()) return loadingHtml('האסטרטגיה שלי', true);
    const s = st.strategy || {}; const list = (title, arr) => arr && arr.length ? `<div class="section-title">${title}</div><div class="card">${arr.map(x => `<div class="small co-li">${esc(typeof x === 'string' ? x : x.title)}</div>`).join('')}</div>` : '';
    const focus = st.catalog.journeys.healthy_weight.focus;
    return `${U().topbar({ title: 'האסטרטגיה שלי', subtitle: s.version ? `גרסה ${s.version}` : '' })}
      <div class="card">${s.goal ? `<div class="small muted">המטרה</div><div class="bold">${esc(s.goal)}</div>` : '<div class="small muted">עוד לא הגדרנו מטרה. ספרי למאמנת למה את כאן.</div>'}
        <div class="small muted mt">המיקוד</div><div class="chips">${Object.entries(focus).map(([k, l]) => `<button class="chip select ${s.focus && s.focus.key === k ? 'on' : ''}" onclick="MilaCoach.focus('${k}')">${esc(l)}</button>`).join('')}</div></div>
      ${s.starting && s.starting.notes && s.starting.notes.length ? list('נקודת הפתיחה', s.starting.notes) : ''}
      ${list('ההרגלים שלי עכשיו', (s.habits || []).map(h => `${h.title}${h.week ? ` · השבוע ${h.week}` : ''}`))}
      ${list('מה מפריע לי', s.barriers)}
      ${(s.actions || []).length ? `<div class="section-title">מה מומלץ עכשיו, ולמה</div><div class="card">${s.actions.map(a => `<div class="co-li"><div class="small bold">${esc(a.title)}</div><div class="tiny muted">${esc(a.why)}</div><button class="btn soft xs" onclick="MilaCoach.takeAction('${esc(a.libraryId)}')">רוצה את זה</button></div>`).join('')}</div>` : ''}
      ${list('מה ניסיתי', s.attempts)}
      ${list('תובנות', s.insights)}
      ${(st.strategyLog || []).length ? `<details class="card co-kb"><summary>מה השתנה</summary>${st.strategyLog.map(l => `<div class="small co-li">גרסה ${l.version}: ${esc(l.change)} <span class="tiny muted">${esc(fmt(l.created_at.slice(0, 10)))}</span></div>`).join('')}</details>` : ''}
      ${!s.enough ? '<div class="tiny muted mt">עוד מעט נתונים. האסטרטגיה תתחדד ככל שתדווחי.</div>' : ''}`;
  }
  async function focus(k) { try { await post('journeyStart', { key: 'healthy_weight', focus: k }); U().render(); } catch (e) { /* הוצג */ } }

  /* ---------- מה המאמנת יודעת עליי (פרופיל לפי תחומים) ---------- */
  function screenMemory() {
    if (needLoad()) return loadingHtml('מה המאמנת יודעת', true);
    const pv = st.profileView; const D = st.catalog.domains;
    const doms = pv.domains.filter(d => d.key !== 'health_note' || st.consents.health_info);
    return `${U().topbar({ title: 'מה המאמנת יודעת עליי' })}
      <p class="small muted">כל מה שהמאמנת זוכרת, לפי נושאים. רק את רואה את זה. אפשר לתקן, לאשר או למחוק כל שורה.</p>
      <div class="co-cov"><div style="width:${pv.coverage}%"></div></div><div class="tiny muted mb">מכירה אותך ב-${pv.coverage}%. אין צורך למלא הכול — אני לומדת בהדרגה.</div>
      ${doms.map(d => `<div class="section-title">${esc(d.label)} <small class="muted" onclick="MilaCoach.addOpen('${d.key}')" style="cursor:pointer">+ להוסיף</small></div>
        ${addFor === d.key ? `<div class="card"><div class="input-row co-row"><input id="co-mem-new" class="input" maxlength="300" placeholder="${esc((D[d.key] || '') + '…')}"><button class="btn primary" onclick="MilaCoach.memAdd('${d.key}')">הוספה</button></div></div>` : ''}
        ${d.items.length ? `<div class="card tight">${d.items.map(m => memEdit === m.id
          ? `<div class="co-mem-edit"><textarea id="co-mem" class="input" rows="2" maxlength="300">${esc(m.text)}</textarea><div class="btn-row"><button class="btn soft" onclick="MilaCoach.memCancel()">ביטול</button><button class="btn primary" onclick="MilaCoach.memSave('${m.id}')">שמירה</button></div></div>`
          : `<div class="list-row"><div class="body"><div class="t">${esc(m.text)}</div><div class="m">${SRC[m.source] || ''}${CERT[m.certainty] ? ' · ' + CERT[m.certainty] : ''}</div></div>
            ${m.certainty !== 'confirmed' ? `<button class="btn text xs" onclick="MilaCoach.memConfirm('${m.id}')">נכון</button>` : ''}
            <button class="icon-btn" aria-label="עריכה" onclick="MilaCoach.memEditOpen('${m.id}')">${icon('edit', 16)}</button><button class="icon-btn" aria-label="מחיקה" onclick="MilaCoach.memDelete('${m.id}')">${icon('trash', 16)}</button></div>`).join('')}</div>` : addFor === d.key ? '' : '<div class="tiny muted co-empty-dom">עוד לא סיפרת</div>'}`).join('')}`;
  }
  function addOpen(k) { addFor = addFor === k ? null : k; U().render(); }
  function memEditOpen(id) { memEdit = id; U().render(); }
  function memCancel() { memEdit = null; U().render(); }
  async function memSave(id) { const v = (document.getElementById('co-mem') || {}).value || ''; try { await post('memoryEdit', { id, text: v }); memEdit = null; U().render(); } catch (e) { /* הוצג */ } }
  async function memConfirm(id) { try { await post('memoryConfirm', { id }); U().render(); } catch (e) { /* הוצג */ } }
  function memDelete(id) { U().confirmSheet({ title: 'למחוק את זה?', sub: 'המאמנת לא תזכור את זה יותר.', okText: 'מחיקה', okClass: 'pink', onOk: async () => { await post('memoryDelete', { id }); U().closeSheet(true); U().render(); } }); }
  async function memAdd(cat) { const el = document.getElementById('co-mem-new'); const v = (el && el.value || '').trim(); if (!v) return; try { await post('memoryAdd', { text: v, category: cat }); addFor = null; U().render(); } catch (e) { /* הוצג */ } }

  /* ---------- יומן אוכל ---------- */
  /* רכיבים והערכת קלוריות לארוחה (החלטת המייסדת): רכיבים לכל ארוחה; קלוריות רק אם הפעלת, בטווח, ותמיד "הערכה" */
  const bdBusy = new Set(); const bdFail = new Set();
  function mealExtra(m) {
    const v = st.mealView || {}; if (!v.breakdown) return '';
    if (m.broken && v.calories && !m.kcal && !bdFail.has(m.id) && !bdBusy.has(m.id) && bdBusy.size < 1) breakdownOne(m.id);
    if (!m.broken && !bdBusy.has(m.id) && !bdFail.has(m.id) && bdBusy.size < 1) breakdownOne(m.id);
    if (!m.broken) return bdBusy.has(m.id) ? '<div class="tiny muted mt">מפרקת לרכיבים…</div>' : '';
    const items = (m.items || []).map(x => typeof x === 'string' ? { name: x, sure: true } : x);
    const asks = v.calories ? items.map((x, i) => ({ x, i })).filter(({ x }) => x.ask && x.ask.length).slice(0, 3) : [];
    const db = m.kcal && m.kcal.basis === 'db';
    return `<div class="meal-x">${items.length ? `<div class="tiny">${items.map(x => esc(x.name) + (x.qty ? ` <span class="muted">(${esc(x.qty)}${x.est === 'photo' ? ', מהתמונה' : ''})</span>` : '') + (x.sure === false ? '<span class="muted">?</span>' : '')).join(' · ')}</div>` : ''}
      ${m.kcal ? `<div class="tiny muted">בערך ${m.kcal.low}–${m.kcal.high} קלוריות · ${db ? 'לפי מאגר צמרת' : m.kcal.pending ? 'הערכה בלבד, תתעדכן לפי המאגר אחרי הכמויות' : 'הערכה בלבד'}${db && m.kcal.partial.length ? ` · בלי: ${esc(m.kcal.partial.join(', '))}` : ''}</div>` : ''}
      ${asks.map(({ x, i }) => `<div class="meal-ask"><span class="tiny">${esc(x.name)}: כמה בערך?</span><div class="chips">${x.ask.map((l, k) => `<button class="chip select sm" onclick="MilaCoach.amtPick('${m.id}',${i},${k})">${esc(l)}</button>`).join('')}<button class="chip select sm" onclick="MilaCoach.amtPick('${m.id}',${i},'x')">לא בטוחה</button></div></div>`).join('')}
      ${v.calories && items.some(x => x.food || x.notFound) ? `<button class="btn text xs" onclick="MilaCoach.mealDetail('${m.id}')">פירוט</button>` : ''}
</div>`;
  }
  /* ---------- חיבור למאגר המזון: כמות לכל רכיב, פירוט, החלפת מזון ---------- */
  const SRC_HE = { tzameret: 'צמרת', usda: 'USDA', off: 'Open Food Facts' };
  const n1 = (x) => x == null ? 'אין נתון' : String(Math.round(x * 10) / 10);
  async function amtPick(id, i, k) { try { await post('mealAmount', k === 'x' ? { id, i, skip: true } : { id, i, opt: k }); U().render(); } catch (e) { /* הוצג */ } }
  function mealDetail(id) {
    const m = st.meals.find(x => x.id === id); if (!m) return;
    const items = (m.items || []).filter(x => typeof x === 'object');
    const srcs = [...new Set(items.filter(x => x.food).map(x => x.food.source))];
    U().sheet(`<div class="sheet-title">מה היה בארוחה</div><div class="sheet-sub">לפי המאגר ולפי הכמויות. זו הערכה, לא מדידה.</div>
      <div class="card tight">${items.map((x, i) => `<div class="list-row"><div class="body"><div class="t">${esc(x.name)}${x.qty ? ` <span class="muted small">· ${esc(x.qty)}${x.est === 'photo' ? ' (מהתמונה)' : ''}</span>` : ''}</div>
        <div class="m">${x.food ? `${esc(x.food.name)} · ${SRC_HE[x.food.source] || ''}` : x.notFound ? 'לא מצאתי במאגר' : ''}</div>
        ${x.v ? `<div class="m">${n1(x.v.kcal)} קל׳ · חלבון ${n1(x.v.protein_g)} ג׳ · פחמימות ${n1(x.v.carbs_g)} ג׳ · שומן ${n1(x.v.fat_g)} ג׳</div>` : x.skip ? '<div class="m">בלי כמות</div>' : x.food ? '<div class="m">חסרה כמות</div>' : ''}</div>
        <button class="btn text xs" onclick="MilaCoach.foodPick('${id}',${i})">${x.food ? 'לשנות' : 'לבחור'}</button></div>`).join('')}</div>
      ${m.kcal ? `<div class="small mt">לארוחה הזו: בערך ${m.kcal.low}–${m.kcal.high} קלוריות${m.kcal.macros ? ` · חלבון ${n1(m.kcal.macros.protein_g)} ג׳` : ''}${m.kcal.partial && m.kcal.partial.length ? ` <span class="muted">(בלי: ${esc(m.kcal.partial.join(', '))})</span>` : ''}</div>` : ''}
      <div class="tiny muted mt">${srcs.includes('tzameret') ? 'ערכים: צמרת, המאגר הלאומי לנתוני תזונה, משרד הבריאות. ' : ''}${srcs.includes('usda') ? 'USDA FoodData Central (CC0). ' : ''}${srcs.includes('off') ? 'Contains data from Open Food Facts (ODbL). ' : ''}לכל ארוחה בנפרד, בלי סכום יומי.</div>
      <button class="btn soft block mt" onclick="App.closeSheet()">סגירה</button>`);
  }
  let pick = null;
  async function foodPick(id, i) {
    const m = st.meals.find(x => x.id === id); const x = m && (m.items || [])[i]; if (!x) return;
    pick = { id, i, name: x.name, food: null, results: null, amount: x.amount || 1, unit: x.unit || null };
    if (x.food) { try { pick.food = (await Api.call('coach/foodGet', { method: 'POST', body: { id: x.food.id } })).food; } catch (e) { pick.food = null; } }
    pickRender(x.food ? '' : x.name);
  }
  function pickRender(q) {
    const p = pick; if (!p) return;
    const units = p.food ? p.food.units.filter(u => u.unit_name !== 'קילוגרם') : [];
    if (p.food && !units.some(u => u.unit_name === p.unit)) { p.unit = (units[1] || units[0] || {}).unit_name; }
    U().sheet(`<div class="sheet-title">${esc(p.name)}</div>
      ${p.food ? `<div class="small">${esc(p.food.name)} <span class="tiny muted">· ${SRC_HE[p.food.source] || ''}</span></div>
        <div class="input-row co-row mt"><input id="pk-a" class="input" type="number" inputmode="decimal" min="0.25" step="0.25" value="${esc(p.amount)}" style="max-width:90px" aria-label="כמות">
        <select id="pk-u" class="input" aria-label="יחידה">${units.map(u => `<option ${u.unit_name === p.unit ? 'selected' : ''}>${esc(u.unit_name)}</option>`).join('')}</select></div>
        <div class="btn-row mt"><button class="btn soft" onclick="MilaCoach.pickSearch()">מזון אחר</button><button class="btn primary" onclick="MilaCoach.pickSave()">שמירה</button></div>`
      : `<div class="input-row co-row"><input id="pk-q" class="input" maxlength="60" value="${esc(q || '')}" placeholder="לחפש במאגר" oninput="MilaCoach.pickQ()"></div>
        <div id="pk-r" class="card tight mt">${pickResults()}</div>`}
      <button class="btn text block mt" onclick="App.closeSheet()">ביטול</button>`);
    if (!p.food) { const el = document.getElementById('pk-q'); if (el) { el.focus(); if (el.value && !p.results) pickQ(); } }
  }
  function pickResults() { const r = pick && pick.results; if (!r) return '<div class="tiny muted" style="padding:10px 14px">מקלידים שם של מזון</div>'; if (!r.length) return '<div class="tiny muted" style="padding:10px 14px">לא נמצא. אפשר לנסות מילה אחרת.</div>'; return r.map(f => `<button class="list-row clickable" style="width:100%;background:none;border:0;font:inherit;text-align:start" onclick="MilaCoach.pickChoose(${f.id})"><div class="body"><div class="t">${esc(f.name)}</div><div class="m">${[f.brand, SRC_HE[f.source]].filter(Boolean).map(esc).join(' · ')}</div></div></button>`).join(''); }
  let pickT = null, pickSeq = 0;
  function pickQ() { clearTimeout(pickT); pickT = setTimeout(async () => { const q = ((document.getElementById('pk-q') || {}).value || '').trim(); if (!q || !pick) return; const my = ++pickSeq; try { const r = await Api.call('coach/foodSearch', { method: 'POST', body: { q, limit: 15 } }); if (my !== pickSeq || !pick) return; pick.results = r.items; const el = document.getElementById('pk-r'); if (el) el.innerHTML = pickResults(); } catch (e) { /* בשקט */ } }, 250); }
  function pickSearch() { if (!pick) return; pick.food = null; pick.results = null; pickRender(pick.name); }
  async function pickChoose(foodId) { try { pick.food = (await Api.call('coach/foodGet', { method: 'POST', body: { id: foodId } })).food; pick.unit = null; pickRender(); } catch (e) { U().fail(e); } }
  async function pickSave() {
    const p = pick; if (!p || !p.food) return;
    const amount = Number((document.getElementById('pk-a') || {}).value); const unit = (document.getElementById('pk-u') || {}).value;
    try { await post('mealAmount', { id: p.id, i: p.i, foodId: p.food.id, amount, unit }); pick = null; U().closeSheet(true); mealDetail(p.id); } catch (e) { /* הוצג */ }
  }
  async function breakdownOne(id) {
    bdBusy.add(id);
    try { const r = await Api.call('coach/mealBreakdown', { method: 'POST', body: { id } }); if (!r.ok) { bdFail.add(id); if (r.needExternal && !bdFail.has('ext')) { bdFail.add('ext'); U().toast(r.hint); } } else { const m = st.meals.find(x => x.id === id); if (m) { m.items = r.items; m.kcal = r.kcal; m.broken = true; } if (!r.kcal) bdFail.add(id); } }
    catch (e) { bdFail.add(id); }
    finally { bdBusy.delete(id); if (cur() === 'coachMeals' && !U().sheetOpen()) U().render(); }
  }
  function itemsEdit(id) {
    const m = st.meals.find(x => x.id === id); const items = (m && m.items || []).map(x => typeof x === 'string' ? x : x.name);
    U().sheet(`<div class="sheet-title">הרכיבים</div><div class="sheet-sub">אפשר לתקן, להוסיף או למחוק. מפרידים בפסיק.</div>
      <textarea id="it-e" class="input" rows="3" maxlength="400">${esc(items.join(', '))}</textarea>
      <button class="btn primary mt" onclick="MilaCoach.itemsSaveEdit('${id}')">שמירה</button>`);
  }
  async function itemsSaveEdit(id) {
    const items = ((document.getElementById('it-e') || {}).value || '').split(/[,،\n]/).map(x => x.trim()).filter(Boolean);
    try { await post('mealItems', { id, items }); U().closeSheet(true); bdFail.delete(id); U().render(); } catch (e) { /* הוצג */ }
  }
  function calRow() {
    const v = st.mealView || {}; if (!F('nutrition_estimates')) return '';
    return `<div class="toggle-row card" style="padding:12px 14px;margin-top:16px"><div><div class="t">הערכת קלוריות לכל ארוחה</div><div class="m">טווח בלבד, לכל ארוחה בנפרד. בלי סכום יומי ובלי יעד.</div></div><button class="switch ${v.caloriesOn ? 'on' : ''}" role="switch" aria-checked="${!!v.caloriesOn}" aria-label="הערכת קלוריות" onclick="MilaCoach.calSet(${!v.caloriesOn})"></button></div>`;
  }
  function calSet(on) {
    const go = async () => { try { await post('caloriesPref', { on }); bdFail.clear(); U().closeSheet(true); U().render(); } catch (e) { /* הוצג */ } };
    if (!on) return U().confirmSheet({ title: 'לכבות את הערכת הקלוריות?', sub: 'כל ההערכות שנשמרו יימחקו. הרכיבים נשארים.', okText: 'לכבות', onOk: go });
    U().confirmSheet({ title: 'להציג הערכת קלוריות?', sub: 'ליד כל ארוחה תופיע הערכה גסה בטווח, למשל "בערך 450–600". זו הערכה של מודל ולא מדידה, ולא נועדה לספירה. אין סכום יומי ואין יעד. אם המספרים מתחילים להעסיק אותך יותר מדי, אפשר לכבות מתי שתרצי.', okText: 'להציג', okClass: 'dark', onOk: go });
  }
  function screenMeals() {
    if (needLoad()) return loadingHtml('יומן אוכל', true);
    if (!saved) { saved = { items: [] }; Api.call('coach/savedList', { method: 'POST', body: {} }).then(r => { saved = r; if (cur() === 'coachMeals') U().render(); }).catch(() => {}); }
    const today = st.today; const list = st.meals.filter(m => m.date === today);
    const days = [...new Set(st.meals.map(m => m.date))].filter(d => d !== today).slice(0, 6);
    const calOn = !!(st.mealView && st.mealView.calories);
    return `${U().topbar({ title: 'יומן אוכל', subtitle: calOn ? 'בלי ציונים. קלוריות כהערכה בלבד' : 'בלי מספרים, בלי ציונים' })}
      <div class="card">
        <div class="chips mb">${Object.entries(MEAL).map(([k, l]) => `<button class="chip select ${meal.meal === k ? 'on' : ''}" onclick="MilaCoach.mealPick('${k}')">${l}</button>`).join('')}</div>
        ${meal.busy ? `<div class="plate-card plate-busy">${meal.preview ? `<img class="plate-img" src="${meal.preview}" alt="">` : ''}<div class="small">${icon('sparkle', 16)} מסתכלת על הצלחת…</div></div>` : ''}
        ${meal.plate && meal.plate.flag ? plateCard(meal.plate) : ''}
        ${meal.items ? `${plateCard(meal.plate)}<div class="small muted mb">${meal.plate ? 'הרכיבים. אפשר להוריד, להוסיף או לתקן:' : 'זה מה שזיהיתי. אפשר להוריד או להוסיף:'}</div><div class="chips mb">${meal.items.map((x, i) => `<button class="chip select on ${meal.plate && (meal.plate.unsure || []).includes(x) ? 'unsure' : ''}" onclick="MilaCoach.itemDel(${i})">${esc(x)}${meal.plate && (meal.plate.unsure || []).includes(x) ? ' ?' : ''} ${icon('x', 12)}</button>`).join('')}</div>
          <div class="input-row co-row"><input id="co-item" class="input" maxlength="40" placeholder="עוד משהו?"><button class="btn soft" onclick="MilaCoach.itemAdd()">${icon('plus', 16)}</button></div>
          <div class="btn-row mt"><button class="btn soft" onclick="MilaCoach.itemsCancel()">ביטול</button><button class="btn primary" onclick="MilaCoach.itemsSave()">רישום</button></div>`
        : `<div class="input-row co-row"><input id="co-meal" class="input" maxlength="300" placeholder="מה היה בצלחת?">${SR ? `<button class="icon-btn" aria-label="הקלטה" onclick="MilaCoach.listen('co-meal', MilaCoach.mealVoice)">${icon('mic', 20)}</button>` : ''}${F('nutrition_photo') ? `<label class="icon-btn" aria-label="צילום הצלחת" onclick="if (!MilaCoach.camReady()) { event.preventDefault(); MilaCoach.camAsk(); }">${icon('camera', 20)}<input id="co-cam" type="file" accept="image/*" capture="environment" hidden onchange="MilaCoach.photo(this)"></label>` : ''}<button class="btn primary" onclick="MilaCoach.mealAdd()">רישום</button></div>`}
        ${saved && saved.items.length ? `<div class="small muted mt">ארוחות שמורות</div><div class="chips">${saved.items.map(s => `<button class="chip select" onclick="MilaCoach.savedUse('${s.id}')">${esc(s.name)}</button>`).join('')}</div>` : ''}
      </div>
      ${list.length ? `<div class="section-title">היום</div><div class="card tight">${list.map(m => `<div class="meal-row"><div class="body"><div class="t">${esc(m.text)}</div><div class="m">${MEAL[m.meal] || ''}${m.source === 'photo_ai' ? ' · מתמונה' : m.source === 'saved' ? ' · שמורה' : ''}${m.hunger ? ' · רעב לפני: ' + ['', 'לא רעבה', 'קצת', 'רעבה', 'רעבה מאוד', 'מורעבת'][m.hunger] : ''}</div>${mealExtra(m)}</div><div class="meal-acts">${(st.mealView || {}).breakdown && m.broken ? `<button class="btn text xs" onclick="MilaCoach.itemsEdit('${m.id}')">רכיבים</button>` : ''}${F('hunger_fullness') && typeof MilaLife !== 'undefined' ? `<button class="btn text xs" onclick="MilaLife.feel('${m.id}')">איך הרגשתי</button>` : ''}<button class="btn text xs" onclick="MilaCoach.saveMeal('${m.id}')">לשמור</button><button class="icon-btn sm" aria-label="מחיקה" onclick="MilaCoach.mealDelete('${m.id}')">${icon('trash', 16)}</button></div></div>`).join('')}</div>` : ''}
      ${days.length ? `<details class="card co-kb"><summary>הימים הקודמים</summary>${days.map(d => `<div class="small bold mt">${esc(fmt(d))}</div>${st.meals.filter(m => m.date === d).map(m => `<div class="small">• ${MEAL[m.meal] || ''}: ${esc(m.text)}${m.kcal ? ` <span class="tiny muted">· בערך ${m.kcal.low}–${m.kcal.high} קל׳ (הערכה)</span>` : ''}</div>`).join('')}`).join('')}</details>` : ''}
      ${F('nutrition_plan') ? `<div class="section-title">תכנון <small class="muted">בדיקה פנימית</small></div><div class="card"><button class="list-row clickable" style="width:100%;background:none;border:0;padding:0 0 12px;font:inherit;text-align:start" onclick="App.ui.go('lifeWeek')"><span class="tile sm peach">${icon('calendar', 16)}</span><div class="body"><div class="t">התוכנית של השבוע</div><div class="m">ארוחות ערב ורשימת קניות, לפי מה שאני מכירה עלייך</div></div>${icon('chev', 16)}</button><div class="chips">${[['pantry', 'מה להכין ממה שיש'], ['event', 'אירוע או מסעדה'], ['recipe', 'מתכון']].map(([k, l]) => `<button class="chip select" onclick="MilaCoach.planOpen('${k}')">${l}</button>`).join('')}</div>${planRes ? `<div class="mt small">${planView(planRes)}</div>` : ''}</div>` : ''}
      ${calRow()}
      <div class="tiny muted mt">היומן הוא בשבילך: לראות מתי ואיך את אוכלת. ${calOn ? 'הקלוריות כאן הן הערכה גסה לכל ארוחה, בלי סכום ובלי יעד.' : 'אין כאן קלוריות.'} אין אוכל "טוב" או "רע", ואף אחת בקבוצה לא רואה אותו.</div>`;
  }
  function planView(r) {
    if (!r.ok) return esc(r.hint || '');
    const d = r.data || {};
    const txt = (x) => typeof x === 'string' ? x : (x && (x.text || x.name)) || '';
    const notes = (d.notes || []).map(n => `<div class="tiny muted">${n && n.type === 'fact' && n.source ? `עובדה (${esc(n.source)}): ` : ''}${esc(txt(n))}</div>`).join('');
    const idea = (x) => `<div class="pl-idea"><div class="bold">${esc(x.title || '')}${x.minutes ? ` <span class="tiny muted">· ${esc(String(x.minutes))} דק׳</span>` : ''}</div>${(x.uses || []).length ? `<div class="small">${esc(x.uses.join(', '))}${(x.add_optional || []).length ? ` <span class="muted">(אפשר להוסיף: ${esc(x.add_optional.join(', '))})</span>` : ''}</div>` : ''}${(x.steps || []).map((s, i) => `<div class="small">${i + 1}. ${esc(txt(s))}</div>`).join('')}${x.how ? `<div class="small">${esc(x.how)}</div>` : ''}</div>`;
    if (d.days) return d.days.map(x => `<div>• <b>${esc(x.day)}</b>: ${esc(x.main || x.idea || '')}${x.with_veg ? ` · ${esc(x.with_veg)}` : ''}${x.prep ? ` <span class="tiny muted">(הכנה: ${esc(x.prep)})</span>` : ''}</div>`).join('') + (d.flex_day ? `<div class="small mt"><b>ערב גמיש:</b> ${esc(d.flex_day)}</div>` : '') + ((d.batch || []).length ? `<div class="small"><b>להכין מראש:</b> ${esc(d.batch.map(txt).join(' · '))}</div>` : '') + notes;
    if (d.aisles) return d.aisles.map(a => `<div class="pl-aisle"><div class="bold small">${esc(a.aisle)}</div>${(a.items || []).map(i => `<label class="pl-item"><input type="checkbox"> ${esc(txt(i))}${i.optional ? ' <span class="tiny muted">(לא חובה)</span>' : ''}</label>`).join('')}</div>`).join('') + ((d.check_home || []).length ? `<div class="small mt"><b>לבדוק בבית:</b> ${esc(d.check_home.map(txt).join(', '))}</div>` : '') + notes;
    if (d.groups) return d.groups.map(g => `<div><b>${esc(g.name)}</b>: ${esc((g.items || []).map(txt).join(', '))}</div>`).join('') + notes;
    if (d.ideas) return ((d.seen || []).length ? `<div class="small muted mb">ראיתי: ${esc(d.seen.map(txt).join(', '))}</div>` : '') + (d.question ? `<div class="plate-q small">${esc(d.question)}</div>` : '') + d.ideas.map(idea).join('') + notes;
    if (d.before) return ['before', 'during', 'after'].map(k => (d[k] || []).length ? `<div><b>${{ before: 'לפני', during: 'בזמן', after: 'למחרת' }[k]}</b>: ${esc(d[k].map(txt).join(' · '))}</div>` : '').join('') + notes;
    if (d.title) return `<div class="bold">${esc(d.title)}${d.minutes ? ` <span class="tiny muted">· ${esc(String(d.minutes))} דק׳</span>` : ''}</div><div class="small">${esc((d.ingredients || []).map(i => typeof i === 'string' ? i : `${i.name}${i.household_amount ? ` (${i.household_amount})` : ''}`).join(', '))}</div>${(d.steps || []).map((x, i) => `<div class="small">${i + 1}. ${esc(txt(x))}</div>`).join('')}` + notes;
    return esc(JSON.stringify(d).slice(0, 300));
  }
  function planOpen(kind) {
    U().sheet(`<div class="sheet-title">${{ week: 'ארוחות לשבוע', shopping: 'רשימת קניות', pantry: 'מה יש בבית', event: 'אירוע או מסעדה', recipe: 'מתכון' }[kind]}</div>
      <div class="field"><textarea id="co-plan-in" class="input" rows="3" maxlength="400" placeholder="${kind === 'pantry' ? 'מה יש לך במקרר ובארון?' : kind === 'event' ? 'איזה אירוע? מה בדרך כלל קורה שם?' : kind === 'recipe' ? 'מה בא לך להכין?' : 'משהו שחשוב לקחת בחשבון?'}"></textarea></div>
      <div class="btn-row"><button class="btn soft" onclick="App.closeSheet()">ביטול</button><button class="btn primary" onclick="MilaCoach.planRun('${kind}')">בואי נבנה</button></div>`);
  }
  async function planRun(kind) { const input = (document.getElementById('co-plan-in') || {}).value || ''; U().closeSheet(true); U().toast('חושבת…'); try { planRes = await Api.call('coach/plan', { method: 'POST', body: { kind, input } }); U().render(); } catch (e) { U().fail(e); } }
  function mealPick(k) { meal.meal = meal.meal === k ? null : k; U().render(); }
  function mealVoice() { meal.input = 'voice'; }
  async function mealAdd() {
    const el = document.getElementById('co-meal'); const text = (el && el.value || '').trim(); if (!text) return;
    try { const r = await post('mealAdd', { text, meal: meal.meal, input: meal.input }); meal = { meal: null, input: 'text', items: null }; U().render(); if (r.care) U().sheet(`<div class="sheet-title">תודה שכתבת</div><div class="sheet-sub">${nl(r.care)}</div><button class="btn soft block" onclick="App.closeSheet()">סגירה</button>`); else U().toast('נרשם'); } catch (e) { /* הוצג */ }
  }
  async function mealDelete(id) { try { await post('mealDelete', { id }); U().render(); } catch (e) { /* הוצג */ } }
  async function savedUse(id) { try { await post('savedUse', { id, meal: meal.meal }); U().toast('נרשם'); U().render(); } catch (e) { /* הוצג */ } }
  function saveMeal(id) { const m = st.meals.find(x => x.id === id); if (!m) return; U().sheet(`<div class="sheet-title">לשמור את הארוחה</div><div class="field"><label>שם קצר</label><input id="co-sv-n" class="input" maxlength="60" value="${esc(MEAL[m.meal] || '')} רגיל"></div><div class="small muted mb">${esc(m.text)}</div><div class="btn-row"><button class="btn soft" onclick="App.closeSheet()">ביטול</button><button class="btn primary" onclick="MilaCoach.saveMealDo('${id}')">שמירה</button></div>`); }
  async function saveMealDo(id) { const m = st.meals.find(x => x.id === id); const name = (document.getElementById('co-sv-n') || {}).value || ''; try { await Api.call('coach/savedAdd', { method: 'POST', body: { name, description: m.text, meal: m.meal } }); saved = null; U().closeSheet(true); U().toast('נשמר'); U().render(); } catch (e) { U().fail(e); } }
  /* תמונה: מוקטנת בדפדפן, נשלחת לזיהוי רכיבים, ולא נשמרת */
  function photo(input) {
    const f = input.files && input.files[0]; if (!f) return;
    const img = new Image(); const url = URL.createObjectURL(f);
    img.onload = async () => {
      const k = Math.min(1, 768 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      const b64 = c.toDataURL('image/jpeg', 0.8).split(',')[1]; U().toast('מסתכלת…');
      meal.busy = true; meal.preview = c.toDataURL('image/jpeg', 0.6); U().render();
      try { const r = await Api.call('coach/mealPhoto', { method: 'POST', body: { mime: 'image/jpeg', b64 } }); meal.busy = false; if (!r.ok) { U().toast(r.hint || 'לא הצלחתי'); U().render(); return; } if (r.flag) { meal.plate = r; meal.items = null; U().render(); return; } meal.items = r.items; meal.plate = r; meal.meal = meal.meal || r.meal; U().render(); } catch (e) { meal.busy = false; U().render(); U().fail(e); }
    };
    img.src = url;
  }
  /* "מה בצלחת": קבוצות לפי הקשת של משרד הבריאות, משהו טוב, רעיון אחד ושאלה אם משהו לא ברור. בלי כמויות ובלי קלוריות */
  const GROUP_HE = { veg: 'ירקות', fruit: 'פירות', whole_grains: 'דגנים מלאים', starch: 'דגנים ועמילנים', legumes: 'קטניות', dairy: 'מוצרי חלב', poultry_fish_eggs: 'עוף, דגים וביצים', meat: 'בשר', oils_nuts_seeds: 'שמן זית, טחינה ואגוזים', sweets_snacks: 'מתוקים וחטיפים' };
  function plateCard(p) {
    if (!p) return '';
    if (p.flag) return `<div class="plate-card">${meal.preview && p.flag === 'not_food' ? `<img class="plate-img" src="${meal.preview}" alt="">` : ''}<div class="small">${esc(p.message || '')}</div></div>`;
    // רק מה שיש בצלחת — לא רשימת "חסר". הגיוון נבחן לאורך שבוע, לא בכל צלחת
    return `<div class="plate-card">
      ${meal.preview ? `<img class="plate-img" src="${meal.preview}" alt="הצלחת שצילמת">` : ''}
      ${p.good ? `<div class="plate-good">${icon('sparkle', 16)} ${esc(p.good)}</div>` : ''}
      ${(p.groups || []).length ? `<div class="plate-groups" aria-label="מה יש בצלחת">${p.groups.map(g => `<span class="pg on">${esc(GROUP_HE[g] || g)}</span>`).join('')}</div>` : ''}
      ${p.idea ? `<div class="plate-idea"><b>רעיון, אם בא לך:</b> ${esc(p.idea)}</div>` : ''}
      ${p.question ? `<div class="plate-q">${icon('info', 14)} ${esc(p.question)} <span class="tiny muted">אפשר לתקן ברכיבים למטה.</span></div>` : ''}
      ${p.portions && Object.keys(p.portions).length ? `<div class="tiny muted">כמויות שהערכתי מהתמונה: ${esc(Object.entries(p.portions).map(([n, x]) => `${n} ${x.amount === 0.5 ? 'חצי' : x.amount} ${x.unit}`).join(' · '))}. אחרי הרישום אפשר לתקן ביומן, והערכים יחושבו לפי מאגר צמרת.</div>` : '<div class="tiny muted">בלי כמויות ובלי קלוריות: זיהוי מתמונה לא מדויק מספיק בשביל זה.</div>'}
    </div>`;
  }
  function itemDel(i) { meal.items.splice(i, 1); U().render(); }
  function itemAdd() { const v = ((document.getElementById('co-item') || {}).value || '').trim(); if (v) { meal.items.push(v.slice(0, 40)); U().render(); } }
  function itemsCancel() { meal.items = null; meal.plate = null; meal.preview = null; U().render(); }
  async function itemsSave() { try { await post('mealFromItems', { items: meal.items, meal: meal.meal, fromPhoto: true, portions: meal.plate && meal.plate.portions || null }); meal = { meal: null, input: 'text', items: null }; todayAt = 0; U().toast('נרשם'); U().render(); } catch (e) { /* הוצג */ } }
  function homeCam() {
    const go = () => { meal = { meal: null, input: 'text', items: null, photoMeal: null }; App.ui.go('coachMeals'); setTimeout(() => { const el = document.getElementById('co-cam'); if (el) el.click(); }, 350); };
    const ask = () => camReady() ? go() : (App.ui.go('coachMeals'), setTimeout(() => camAsk(), 300));
    if (!st) { load({ quiet: true }).then(ask); return; } ask();
  }

  /* ---------- הגדרות המאמנת ---------- */
  function screenSettings() {
    if (needLoad()) return loadingHtml('הגדרות המאמנת', true);
    const p = st.profile; if (!p) return `${U().topbar({ title: 'הגדרות המאמנת' })}${U().emptyState({ title: 'עוד לא התחלנו' })}`;
    const P = st.catalog.personalities; const K = st.catalog.proactiveKinds; const C = st.catalog.consents;
    const tog = (on, label, fn, sub = '') => `<div class="toggle-row"><div><div class="t">${label}</div>${sub ? `<div class="m">${sub}</div>` : ''}</div><button class="switch ${on ? 'on' : ''}" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" onclick="${fn}"></button></div>`;
    return `${U().topbar({ title: 'הגדרות המאמנת' })}
      <div class="section-title">איך לדבר איתך</div>
      <div class="card tight">${Object.entries(P).map(([k, v]) => `<button class="list-row clickable" onclick="MilaCoach.pref({personality:'${k}'})"><div class="body"><div class="t">${esc(v.name)}</div><div class="m">${esc(v.desc)}</div></div>${p.personality === k ? icon('check', 18) : ''}</button>`).join('')}</div>
      <div class="section-title">מתי לפנות אלייך</div>
      <div class="card">
        ${Object.entries(K).map(([k, l]) => tog(p.proactive[k], l, `MilaCoach.pref({proactive:{${k}:${!p.proactive[k]}}})`, k === 'morning' ? `ב-${esc(p.checkinTime)}` : k === 'evening' ? `ב-${esc(p.eveningTime)}` : k === 'weekly' ? `ביום ${DAYS[p.weeklyDay]}` : k === 'weigh' ? (st.weight && st.weight.goal ? `ביום ${esc(st.weight.goal.weighDayName)} ב-${esc(st.weight.goal.weighTime)} · משנים ב"המסע"` : 'רק כשיש יעד משקל') : k === 'midday' ? 'ב-13:00, רק אם משהו פתוח' : k === 'return' ? 'אחרי 3 ימים בלי כניסה' : 'יום לפני ובבוקר של האירוע')).join('')}
        <div class="field mt"><label>שעת פתיחת יום</label><input class="input ltr" type="time" value="${esc(p.checkinTime)}" onchange="MilaCoach.pref({checkinTime:this.value})"></div>
        <div class="field"><label>שעת סיכום ערב</label><input class="input ltr" type="time" value="${esc(p.eveningTime)}" onchange="MilaCoach.pref({eveningTime:this.value})"></div>
        <div class="field"><label>יום השיחה השבועית</label><select class="input" onchange="MilaCoach.pref({weeklyDay:Number(this.value)})">${DAYS.map((d, i) => `<option value="${i}" ${p.weeklyDay === i ? 'selected' : ''}>${d}</option>`).join('')}</select></div>
        <div class="field"><label>שעות שקטות</label><div class="input-row"><input class="input ltr" type="time" value="${esc(p.quietStart)}" onchange="MilaCoach.pref({quietStart:this.value})"><input class="input ltr" type="time" value="${esc(p.quietEnd)}" onchange="MilaCoach.pref({quietEnd:this.value})"></div></div>
        <div class="field"><label>כמה פניות ביום, לכל היותר</label><div class="seg">${[0, 1, 2, 3].map(n => `<button class="${p.maxPerDay === n ? 'on' : ''}" onclick="MilaCoach.pref({maxPerDay:${n}})">${n === 0 ? 'בלי' : n}</button>`).join('')}</div></div>
        ${p.pausedUntil ? `<div class="co-rb"><span class="small">בהפסקה עד ${esc(fmt(p.pausedUntil))}</span><button class="btn soft xs" onclick="MilaCoach.pref({resume:true})">לחזור</button></div>`
          : `<div class="field"><label>הפסקה</label><div class="seg">${[1, 3, 7].map(n => `<button onclick="MilaCoach.pref({pauseDays:${n}})">${n === 1 ? 'יום' : n + ' ימים'}</button>`).join('')}</div></div>`}
        <div class="tiny muted">הפניות מגיעות כהתראה (אם ההתראות פעילות) ומחכות לך גם כאן. כשאת לא עונה כמה פעמים, אני מאטה לבד.</div>
      </div>
      <div class="section-title">הסכמות</div>
      <div class="card">
        ${tog(st.consents.health_info, C.health_info, `MilaCoach.consent('health_info', ${!st.consents.health_info})`, st.consents.health_info ? 'ביטול ימחק את מה שנשמר בנושא הבריאות' : '')}
        ${F('nutrition_photo') ? tog(st.consents.meal_photos, C.meal_photos, `MilaCoach.consent('meal_photos', ${!st.consents.meal_photos})`) : ''}
        ${F('ai_external') ? tog(st.consents.ai_external, C.ai_external, `MilaCoach.consent('ai_external', ${!st.consents.ai_external})`) : ''}
      </div>
      <div class="section-title">פרטיות</div>
      <div class="card tight">
        <button class="list-row clickable" onclick="App.ui.go('coachMemory')"><div class="body"><div class="t">מה המאמנת יודעת עליי</div></div>${icon('chev', 18)}</button>
        <button class="list-row clickable" onclick="MilaCoach.forget()"><div class="body"><div class="t" style="color:var(--pink-ink)">למחוק את כל מה שהמאמנת שמרה</div><div class="m">שיחות, פרופיל, חוזה, אסטרטגיה, בדיקות וארוחות. ההרגלים, הנקודות והקבוצות נשארים.</div></div></button>
      </div>
      ${st.planExpires ? `<div class="tiny muted mt">את בבטא עד ${esc(fmt(st.planExpires.slice(0, 10)))}.</div>` : ''}`;
  }
  async function pref(patch) { try { await post('prefs', patch); U().render(); U().toast('נשמר'); } catch (e) { /* הוצג */ } }
  function consent(kind, granted) {
    const go = async () => { try { await post('consent', { kind, granted }); U().closeSheet(true); U().render(); } catch (e) { /* הוצג */ } };
    if (kind === 'health_info' && !granted) U().confirmSheet({ title: 'לבטל ולמחוק?', sub: 'מה שסיפרת על בריאות יימחק, והמאמנת לא תשאל על זה יותר.', okText: 'לבטל ולמחוק', okClass: 'pink', onOk: go }); else go();
  }
  function forget() { U().confirmSheet({ title: 'למחוק הכול?', sub: 'המאמנת תשכח את כל מה שסיפרת לה, ונתחיל מההתחלה. אי אפשר לבטל.', okText: 'למחוק הכול', okClass: 'danger', onOk: async () => { await post('forgetAll'); U().closeSheet(true); review = null; st = null; U().tab('coach'); } }); }

  /* ---------- הקבוצה: "ביחד" ---------- */
  function loadFeed(cid) {
    if (feedAt[cid] === -1) return; feedAt[cid] = -1;
    Api.call('coach/circleFeed', { method: 'POST', body: { circleId: cid } }).then(r => { feeds[cid] = r; }).catch(() => { feeds[cid] = { error: true }; }).finally(() => { feedAt[cid] = Date.now(); const c = U().current(); if (c.name === 'circle' && c.params.id === cid && !U().sheetOpen()) U().render({ keepSheet: true }); });
  }
  const refreshFeed = (cid) => { feedAt[cid] = 0; loadFeed(cid); };
  function together(cid) {
    if (!on() || !F('circle_plus')) return '';
    if (!feeds[cid] || (feedAt[cid] > 0 && Date.now() - feedAt[cid] > 60000)) loadFeed(cid);
    const f = feeds[cid]; if (!f) return `<div class="section-title">ביחד</div><div class="card"><div class="tiny muted">טוען…</div></div>`;
    if (f.error) return '';
    const meId = (Api.me || {}).id; const k = composer[cid];
    const buddy = f.buddies[0];
    const members = Object.values(Mila.getState().memberships).filter(m => m.circleId === cid && !m.leftAt && m.userId !== meId).map(m => Mila.getState().users[m.userId]).filter(Boolean);
    return `<div class="section-title">ביחד</div>
      <div class="card co-compose-c">
        ${k ? `<div class="small bold">${esc(POST_KIND[k][0])}</div><textarea id="co-post" class="input" rows="2" maxlength="400" placeholder="${esc(POST_KIND[k][1])}"></textarea>${k === 'plan' ? `<input id="co-post-when" class="input mt" maxlength="40" placeholder="מתי? למשל: שלישי 19:00">` : ''}<div class="btn-row mt"><button class="btn soft" onclick="MilaCoach.compose('${cid}', null)">ביטול</button><button class="btn primary" onclick="MilaCoach.postSend('${cid}')">שליחה</button></div>`
          : `<div class="chips">${Object.entries(POST_KIND).filter(([x]) => x !== 'question' || f.groupCoach).map(([x, [l]]) => `<button class="chip select" onclick="MilaCoach.compose('${cid}', '${x}')">${esc(l)}</button>`).join('')}</div>`}
      </div>
      ${buddy ? buddyCard(cid, buddy) : members.length ? `<button class="btn text xs" onclick="MilaCoach.buddySheet('${cid}')">${icon('users', 14)} שותפת מחויבות</button>` : ''}
      ${f.posts.length ? f.posts.map(p => postView(cid, p)).join('') : '<div class="tiny muted co-empty-dom">עוד שקט כאן. הצלחה קטנה היא התחלה טובה.</div>'}`;
  }
  function postView(cid, p) {
    const tag = { win: ['הצלחה', 'lime'], support: ['צריכה חיזוק', 'pink'], plan: ['בואו ניפגש', 'sky'], question: ['שאלה למאמנת', 'lav'], coach: ['המאמנת של הקבוצה', 'lav'] }[p.kind] || ['', ''];
    const meId = (Api.me || {}).id; const myR = (p.rsvps || []).find(r => r.userId === meId);
    return `<div class="card co-post ${p.coach ? 'coach' : ''}">
      <div class="co-rb"><span class="small bold">${p.coach ? `${icon('sparkle', 14)} ` : ''}${esc(p.author)}</span><span class="chip ${tag[1]}">${tag[0]}</span></div>
      <div class="small">${nl(p.text)}</div>
      ${p.meta && p.meta.when ? `<div class="tiny muted">${icon('calendar', 12)} ${esc(p.meta.when)}</div>` : ''}
      ${p.kind === 'plan' ? `<div class="co-rb mt"><span class="tiny muted">${(p.rsvps || []).filter(r => r.status === 'in').map(r => esc(r.name)).join(', ') || 'עוד אף אחת'}</span><button class="btn ${myR && myR.status === 'in' ? 'dark' : 'soft'} xs" onclick="MilaCoach.rsvp('${cid}','${p.id}','${myR && myR.status === 'in' ? 'out' : 'in'}')">${myR && myR.status === 'in' ? 'אני באה ✓' : 'אני באה'}</button></div>` : ''}
      ${p.coach && p.meta && p.meta.suggest ? `<button class="btn ${p.meta.defId ? 'soft' : 'primary'} xs mt" onclick="MilaCoach.join('${cid}','${p.id}')">אני בפנים: ${esc(p.meta.suggest.title)}</button>` : ''}
      ${(p.replies || []).map(r => `<div class="co-reply ${r.coach ? 'coach' : ''}"><b>${esc(r.author)}:</b> ${esc(r.text)}</div>`).join('')}
      ${!p.coach && replyOpen === p.id ? `<div class="input-row co-row mt"><input id="co-r-${p.id}" class="input" maxlength="300" placeholder="${p.kind === 'support' ? 'מילה טובה…' : 'תגובה…'}"><button class="btn soft" onclick="MilaCoach.reply('${cid}','${p.id}')">${icon('send', 16)}</button></div>` : ''}
      <div class="co-post-a">${!p.coach && replyOpen !== p.id ? `<button class="btn text xs" onclick="MilaCoach.replyOpen('${p.id}')">${p.kind === 'support' ? 'מילה טובה' : 'להגיב'}</button>` : ''}${p.mine ? `<button class="btn text xs" onclick="MilaCoach.postDelete('${cid}','${p.id}')">מחיקה</button>` : ''}</div>
    </div>`;
  }
  function buddyCard(cid, b) {
    if (b.status === 'pending') return `<div class="card co-buddy"><div class="small">${b.iAsked ? `ביקשת מ${esc(b.partner)} להיות השותפה שלך. מחכות לתשובה.` : `<b>${esc(b.partner)}</b> מבקשת שתהיי השותפה שלה: אתן רואות זו את זו, ומחזיקות זו את זו.`}</div>${!b.iAsked ? `<div class="btn-row mt"><button class="btn soft" onclick="MilaCoach.buddyRespond('${cid}','${b.id}',false)">לא עכשיו</button><button class="btn primary" onclick="MilaCoach.buddyRespond('${cid}','${b.id}',true)">כן</button></div>` : ''}</div>`;
    const pend = b.pairs.find(p => p.status === 'proposed');
    return `<div class="card co-buddy"><div class="co-rb"><span class="small"><b>השותפה שלך:</b> ${esc(b.partner)}</span><button class="btn text xs" onclick="MilaCoach.buddyEnd('${cid}','${b.id}')">לסיים</button></div>
      ${b.pairs.filter(p => p.status === 'active').map(p => `<div class="tiny muted">הרגל משותף לשתיכן: ${esc(p.title)}</div>`).join('')}
      ${pend ? (pend.mine ? `<div class="tiny muted">הצעת לשתיכן: ${esc(pend.title)}. מחכות לה.</div>` : `<div class="small mt">${esc(b.partner)} מציעה לשתיכן: <b>${esc(pend.title)}</b></div><div class="btn-row mt"><button class="btn soft" onclick="MilaCoach.pairRespond('${cid}','${pend.id}',false)">לא עכשיו</button><button class="btn primary" onclick="MilaCoach.pairRespond('${cid}','${pend.id}',true)">אני בפנים</button></div>`)
        : `<button class="btn soft xs mt" onclick="MilaCoach.pairSheet('${cid}','${b.id}')">להציע הרגל לשתינו</button>`}</div>`;
  }
  function openReply(id) { replyOpen = id; U().render({ keepSheet: true }); const el = document.getElementById('co-r-' + id); if (el) el.focus(); }
  function compose(cid, k) { composer[cid] = k; U().render({ keepSheet: true }); }
  async function cpost(cid, name, body, ok) { try { const r = await Api.call('coach/' + name, { method: 'POST', body }); if (r && r.safety) { U().sheet(`<div class="sheet-title">אני כאן איתך</div><div class="sheet-sub">${nl(r.safety)}</div><button class="btn soft block" onclick="App.closeSheet()">סגירה</button>`); return; } if (ok) U().toast(ok); refreshFeed(cid); } catch (e) { U().fail(e); } }
  async function postSend(cid) { const t = (document.getElementById('co-post') || {}).value || ''; const when = (document.getElementById('co-post-when') || {}).value || ''; if (!t.trim()) return; const k = composer[cid]; composer[cid] = null; await cpost(cid, 'circlePost', { circleId: cid, kind: k, text: t, when }, k === 'support' ? 'החברות קיבלו את זה' : 'נשלח'); }
  async function reply(cid, postId) { const el = document.getElementById('co-r-' + postId); const t = (el && el.value || '').trim(); if (!t) return; replyOpen = null; await cpost(cid, 'circleReply', { postId, text: t }); }
  const rsvp = (cid, postId, status) => cpost(cid, 'circleRsvp', { postId, status });
  const postDelete = (cid, postId) => cpost(cid, 'circleDelete', { postId });
  async function join(cid, postId) { await cpost(cid, 'circleJoin', { postId }, 'את בפנים'); if (Api.isCloud()) Api.sync().catch(() => {}); }
  function buddySheet(cid) {
    const meId = (Api.me || {}).id; const S = Mila.getState();
    const members = Object.values(S.memberships).filter(m => m.circleId === cid && !m.leftAt && m.userId !== meId).map(m => S.users[m.userId]).filter(Boolean);
    U().sheet(`<div class="sheet-title">שותפת מחויבות</div><div class="sheet-sub">שתיכן מסכימות, ורק אז זה מתחיל. אתן רואות את ההתקדמות זו של זו ומחזיקות זו את זו. אפשר לסיים בכל רגע.</div>
      ${members.map(u => `<button class="list-row clickable" onclick="MilaCoach.buddyAsk('${cid}','${u.id}')"><div class="body"><div class="t">${esc(u.name)}</div></div>${icon('chev', 18)}</button>`).join('')}`);
  }
  async function buddyAsk(cid, userId) { U().closeSheet(true); await cpost(cid, 'buddyRequest', { circleId: cid, userId }, 'הבקשה נשלחה'); }
  const buddyRespond = (cid, id, accept) => cpost(cid, 'buddyRespond', { id, accept }, accept ? 'מעכשיו אתן שותפות' : '');
  const buddyEnd = (cid, id) => U().confirmSheet({ title: 'לסיים את השותפות?', sub: 'אפשר תמיד להתחיל שוב.', okText: 'לסיים', okClass: 'pink', onOk: async () => { U().closeSheet(true); await cpost(cid, 'buddyEnd', { id }); } });
  function pairSheet(cid, buddyId) {
    const opts = ['move_walk_30', 'food_8_water', 'move_outside_15', 'move_stretch_10', 'move_bed_22', 'food_veg_two_meals'].map(id => window.MilaLibrary && MilaLibrary.get(id)).filter(Boolean);
    U().sheet(`<div class="sheet-title">הרגל לשתיכן</div><div class="sheet-sub">כל אחת עושה ומדווחת בעצמה, ושתיכן רואות.</div>${opts.map(l => `<button class="list-row clickable" onclick="MilaCoach.pairAsk('${cid}','${buddyId}','${l.id}')"><div class="body"><div class="t">${esc(l.title)}</div><div class="m">${esc(l.rule)}</div></div>${icon('chev', 18)}</button>`).join('')}`);
  }
  async function pairAsk(cid, buddyId, libraryId) { U().closeSheet(true); await cpost(cid, 'pairPropose', { buddyId, libraryId }, 'ההצעה נשלחה'); }
  async function pairRespond(cid, id, accept) { try { const r = await Api.call('coach/pairRespond', { method: 'POST', body: { id, accept } }); if (r.hint) U().toast(r.hint); else if (accept) U().toast('אתן בפנים', 'lime'); refreshFeed(cid); if (Api.isCloud()) Api.sync().catch(() => {}); } catch (e) { U().fail(e); } }

  /* ---------- ניהול ---------- */
  const MODE = { off: 'כבוי', admins: 'רק אני', beta: 'בטא', all: 'כולן' };
  const FLAG_HE = { coach: 'המאמנת', coach_ai: 'מודל שפה', journey_weight: 'מסע משקל ואורח חיים', proactive: 'פניות יזומות', nutrition_log: 'יומן אוכל', group_coach: 'המאמנת של הקבוצה', circle_plus: 'מעגל: פיד, שותפות, התחייבות זוגית', ai_external: 'ספקי מודל חיצוניים', nutrition_photo: 'ארוחה מתמונה', nutrition_plan: 'תכנון אוכל', body_metrics: 'מדדי גוף', nutrition_estimates: 'הערכת קלוריות' };
  const LOCKED = ['nutrition_photo', 'nutrition_plan', 'body_metrics', 'nutrition_estimates'];
  async function adminLoad() { if (adminLoading) return; adminLoading = true; try { admin = await Api.call('admin/coach'); } catch (e) { admin = { error: e.userMessage || 'שגיאה' }; } adminLoading = false; if (cur() === 'admin') U().render(); }
  function adminBody() {
    if (!admin) { adminLoad(); return '<div class="empty"><div class="muted small">טוענות…</div></div>'; }
    if (admin.error) return `<div class="card empty"><div class="t">${esc(admin.error)}</div></div>`;
    const fm = Object.fromEntries((admin.flags || []).map(f => [f.key, f.mode]));
    const beta = new Set((admin.beta || []).map(b => b.user_id));
    const c = admin.counts || {}; const killed = (fm.ai_kill || 'off') !== 'off';
    const row2 = (u) => `<div class="list-row"><div class="body"><div class="t">${esc(u.name)}</div>${beta.has(u.id) ? `<div class="m">עד ${esc(((admin.beta.find(b => b.user_id === u.id) || {}).expires_at || '').slice(0, 10))}</div>` : ''}</div><button class="switch ${beta.has(u.id) ? 'on' : ''}" role="switch" aria-checked="${beta.has(u.id)}" aria-label="בטא ל${esc(u.name)}" onclick="MilaCoach.adBeta('${u.id}', ${!beta.has(u.id)})"></button></div>`;
    const inB = (admin.users || []).filter(u => beta.has(u.id)), rest = (admin.users || []).filter(u => !beta.has(u.id));
    const q = admin.quality || [];
    return `<div class="card ${killed ? 'co-kill-on' : ''}"><div class="co-rb"><div><div class="bold">מתג חירום למודל</div><div class="tiny muted">${killed ? 'המודל חסום. המאמנת עונה בכללים קבועים.' : 'המודל פעיל (למי שהיכולת פתוחה אצלה).'}</div></div><button class="btn ${killed ? 'soft' : 'danger'} xs" onclick="MilaCoach.adFlag('ai_kill','${killed ? 'off' : 'all'}')">${killed ? 'לשחרר' : 'לעצור הכול'}</button></div></div>
      <div class="section-title">דגלים</div>
      <div class="card tight">${Object.keys(FLAG_HE).map(k => `<div class="co-flag"><div class="t small">${FLAG_HE[k]}${LOCKED.includes(k) ? ` <span class="tiny muted">${admin.stagingOpen ? '(נעול בייצור. כאן פתוח לחברות בבדיקה)' : '(נעול עד בדיקה מקצועית; כאן רק לבדיקה פנימית)'}</span>` : ''}</div><div class="seg">${Object.entries(MODE).map(([m, l]) => `<button class="${(fm[k] || 'off') === m ? 'on' : ''}" ${LOCKED.includes(k) && !admin.stagingOpen && !['off', 'admins'].includes(m) ? 'disabled' : ''} onclick="MilaCoach.adFlag('${k}','${m}')">${l}</button>`).join('')}</div></div>`).join('')}</div>
      <div class="section-title">בטא (30 יום, כל היכולות שאינן נעולות)</div>
      <div class="card tight co-beta">${inB.length ? inB.map(row2).join('') : '<div class="small muted" style="padding:12px">עוד אין אף אחת בבטא.</div>'}</div>
      <details class="card co-kb"><summary>להוסיף לבטא (${rest.length})</summary>${rest.map(row2).join('')}</details>
      <div class="section-title">שימוש</div>
      <div class="ad-grid">${[['active', 'פעילות עם מאמנת'], ['messages', 'הודעות ב-14 יום'], ['proactive', 'פניות יזומות'], ['executed', 'הצעות שאושרו'], ['contracts', 'חוזים חתומים'], ['posts', 'פוסטים בקבוצות'], ['buddies', 'שותפויות'], ['meals', 'ארוחות שנרשמו']].map(([k, l]) => `<div class="ad-kpi"><div class="v">${c[k] || 0}</div><div class="l">${l}</div></div>`).join('')}</div>
      <div class="section-title">איכות המודל (14 יום) <small class="muted">גרסת הנחיות ${esc(admin.promptVersion)}</small></div>
      <div class="card tight">${q.length ? `<div class="ad-tbl-wrap"><table class="ad-tbl"><thead><tr><th>משימה</th><th>מודל</th><th>קריאות</th><th>הצלחה</th><th>JSON</th><th>נפילה</th><th>ממוצע</th></tr></thead><tbody>${q.map(r => `<tr><td>${esc(r.task)}</td><td>${esc(String(r.model).split('/').pop())}</td><td>${r.calls}</td><td>${Math.round(100 * r.ok / r.calls)}%</td><td>${Math.round(100 * r.json_ok / r.calls)}%</td><td>${r.fallbacks}</td><td>${r.avg_ms ? (r.avg_ms / 1000).toFixed(1) + 'ש׳' : '-'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="small muted">עוד לא היו קריאות.</div>'}</div>
      <div class="section-title">עלויות (14 יום)</div>
      <div class="card tight">${(admin.usage || []).length ? `<div class="ad-tbl-wrap"><table class="ad-tbl"><thead><tr><th>יום</th><th>מודל</th><th>קריאות</th><th>טוקנים</th><th>שגיאות</th><th>נחסמו</th></tr></thead><tbody>${admin.usage.map(u => `<tr><td>${esc(u.day)}</td><td>${esc(String(u.model).split('/').pop())}</td><td>${u.calls}</td><td>${u.in_tokens + u.out_tokens}</td><td>${u.errors}</td><td>${u.blocked}</td></tr>`).join('')}</tbody></table></div>` : '<div class="small muted">אין.</div>'}</div>
      <div class="section-title">בטיחות (14 יום) <small class="muted">רק איזה כלל הופעל, בלי תוכן</small></div>
      <div class="card tight">${(admin.safety || []).length ? `<div class="ad-tbl-wrap"><table class="ad-tbl"><thead><tr><th>יום</th><th>כלל</th><th>חומרה</th><th>שלב</th><th>כמה</th></tr></thead><tbody>${admin.safety.map(s => `<tr><td>${esc(s.day)}</td><td>${esc(s.rule)}</td><td>${esc(s.severity)}</td><td>${esc(s.stage)}</td><td>${s.n}</td></tr>`).join('')}</tbody></table></div>` : '<div class="small muted">אין אירועים.</div>'}</div>
      <div class="section-title">סקירה מקצועית של מאגר הידע</div>
      <div class="card tight">${(admin.knowledge || []).map(k => { const r = (admin.kbReviews || []).find(x => x.kb_id === k.id && x.kb_version === k.version); return `<div class="list-row"><div class="body"><div class="t">${esc(k.title)} <span class="tiny muted">v${k.version}</span></div><div class="m">${r ? `${{ approved: 'אושר', changes: 'דורש שינויים', rejected: 'נדחה' }[r.decision]} · ${esc(r.reviewer)}, ${esc(r.role)}` : 'ממתין לסקירה'}</div></div><button class="btn soft xs" onclick="MilaCoach.kbSheet('${k.id}')">לרשום סקירה</button></div>`; }).join('')}</div>
      <div class="section-title">אישור מקצועי למדדי גוף</div>
      <div class="card tight">${(admin.metricsCleared || []).map(m => `<div class="list-row"><div class="body"><div class="t">${esc(m.display_name)}</div><div class="m">${esc(m.metrics_cleared_by)} · ${esc(String(m.metrics_cleared_at).slice(0, 10))}</div></div><button class="btn text xs" onclick="MilaCoach.adClear('${m.user_id}', false)">לבטל</button></div>`).join('') || '<div class="small muted" style="padding:12px">אף משתמשת לא קיבלה אישור.</div>'}</div>`;
  }
  async function adFlag(key, mode) { try { await Api.call('admin/flag', { method: 'POST', body: { key, mode } }); admin = null; U().render(); } catch (e) { U().fail(e); } }
  async function adBeta(userId, on) { try { await Api.call('admin/beta', { method: 'POST', body: { userId, on } }); admin = null; U().render(); } catch (e) { U().fail(e); } }
  async function adClear(userId, on) { try { await Api.call('admin/metricsClear', { method: 'POST', body: { userId, on } }); admin = null; U().render(); } catch (e) { U().fail(e); } }
  function kbSheet(id) {
    U().sheet(`<div class="sheet-title">סקירה מקצועית</div><div class="field"><label>שם המסקרת</label><input id="kb-r" class="input" maxlength="80"></div><div class="field"><label>תפקיד</label><input id="kb-role" class="input" maxlength="60" placeholder="דיאטנית קלינית"></div>
      <div class="field"><label>החלטה</label><select id="kb-d" class="input"><option value="approved">אושר</option><option value="changes">דורש שינויים</option><option value="rejected">נדחה</option></select></div><div class="field"><label>הערות</label><textarea id="kb-n" class="input" rows="2"></textarea></div>
      <div class="btn-row"><button class="btn soft" onclick="App.closeSheet()">ביטול</button><button class="btn primary" onclick="MilaCoach.kbSave('${id}')">שמירה</button></div>`);
  }
  async function kbSave(id) { const v = (x) => (document.getElementById(x) || {}).value || ''; try { const r = await Api.call('admin/kbReview', { method: 'POST', body: { kbId: id, reviewer: v('kb-r'), role: v('kb-role'), decision: v('kb-d'), notes: v('kb-n') } }); if (!r.ok) { U().toast(r.hint); return; } U().closeSheet(true); admin = null; U().render(); } catch (e) { U().fail(e); } }

  /* ---------- רישום המסכים ---------- */
  function register() {
    const S = App.ui.SCREENS, P = App.ui.POST;
    S.coach = screenCoach; P.coach = afterCoach;
    S.journey = screenJourney; S.coachMemory = screenMemory; S.coachSettings = screenSettings; S.coachStrategy = screenStrategy; S.coachMeals = screenMeals; S.coachContract = screenContract;
    const circle = S.circle; if (circle) S.circle = (params) => circle(params) + (params && params.id ? together(params.id) : '');
  }
  register();
  const todayData = () => today; const refreshToday = () => { todayAt = 0; };
  return { amtPick, mealDetail, foodPick, pickQ, pickSearch, pickChoose, pickSave, homeMealSave, itemsEdit, itemsSaveEdit, calSet, extNo, camAsk, camOk, camReady, todayData, refreshToday, homeCam, homeGoal, homeWeigh, homeFood, homeMeal, key, goalSheet, goalSave, goalAct, weighIn, quietCheck, on, boot, reload, todaySlot, todayCheckin, startSet, begin, grow, send, quick, decide, checkin, sosSheet, sos, listen, weekly, takeAction, planSheet, planSave, planDelete, contractSave, focus,
    addOpen, memEditOpen, memCancel, memSave, memConfirm, memDelete, memAdd, mealPick, mealVoice, mealAdd, mealDelete, savedUse, saveMeal, saveMealDo, photo, itemDel, itemAdd, itemsCancel, itemsSave, planOpen, planRun,
    pref, consent, forget, compose, postSend, reply, replyOpen: openReply, rsvp, postDelete, join, buddySheet, buddyAsk, buddyRespond, buddyEnd, pairSheet, pairAsk, pairRespond,
    adminBody, adFlag, adBeta, adClear, kbSheet, kbSave,
    // לשלב 3 (coach3.js): גישה למצב ולשליחה
    state: () => st, load, post, sendRaw, F, esc, nl };
})();
