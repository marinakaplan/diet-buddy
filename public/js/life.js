/* ============================================================
   מילה — מידע מחובר (life.js)
   - בבית: רישום מהיר (הקשה אחת או משפט), התקדמות (ניצחונות, מגמה, שיעור לפי מצב), לפי מה שבחרה להציג.
   - מסכים: ציר הזמן שלי, הניצחונות שלי, מגמת המשקל, קשרים בנתונים שלי.
   - רעב ושובע על ארוחה (כשהיכולת פתוחה).
   הכול אופציונלי. אין יעדים, אין "פספסת", ואין ציון. כל פעולה נאכפת בשרת.
   ============================================================ */
const MilaLife = (() => {
  'use strict';
  const U = () => App.ui;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const F = (k) => !!(Api.features && Api.features[k]);
  const T = () => (typeof MilaCoach !== 'undefined' && MilaCoach.todayData) ? MilaCoach.todayData() : null;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const SRC = { one_tap: 'הקשה', text: 'מטקסט', voice: 'מקול', photo: 'מתמונה', manual: 'ידני', coach: 'מהשיחה', import: 'ייבוא', saved: 'שמורה', photo_ai: 'מתמונה' };
  const TYPE = { water: ['מים', 'water'], sleep: ['שינה', 'sleep'], movement: ['תנועה', 'walk'], energy: ['אנרגיה', 'sun'], mood: ['מצב רוח', 'smile'], meal: ['ארוחה', 'coffee'], victory: ['ניצחון', 'star'], habit: ['הרגל', 'check'], weight: ['מדידה', 'target'] };
  const LV5 = { energy: { 1: 'גמורה', 2: 'עייפה', 3: 'בסדר', 4: 'יש כוח', 5: 'מלאת אנרגיה' }, mood: { 1: 'קשה', 2: 'לא משהו', 3: 'בסדר', 4: 'טוב', 5: 'מצוין' } };
  let draft = null, tl = null, tlFilter = 'all', wins = null, wt = null, wtView = 'weekly', wtTable = false, ins = null, mon = null, busy = false;
  const rid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
  async function call(name, body) { return Api.call('coach/' + name, { method: 'POST', body: body || {} }); }
  function refresh() { if (typeof MilaCoach !== 'undefined' && MilaCoach.refreshToday) MilaCoach.refreshToday(); tl = null; wins = null; ins = null; mon = null; }
  const timeOf = (iso) => { try { return new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }); } catch { return ''; } };
  const fmt = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? new Date(d + 'T12:00:00Z').toLocaleDateString('he-IL', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : d;
  const short = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? `${+d.slice(8)}.${+d.slice(5, 7)}` : d;

  /* ---------- בית: רישום מהיר ---------- */
  /* הבית, רגוע: כרטיס רישום אחד (ארוחות + מדדים שבחרה) וכרטיס התקדמות אחד. בלי שורות הסבר. */
  const MEAL_HE = { breakfast: 'בוקר', lunch: 'צהריים', dinner: 'ערב', snack: 'נשנוש' };
  function homeLog() {
    const t = T(); const L = t && t.life; if (!L) return '';
    const s = L.summary || {}; const m = L.prefs.metrics; const done = new Set(t.meals || []);
    const waterN = Object.values(s.water || {}).reduce((a, b) => a + b, 0);
    const st = { water: waterN ? String(waterN) : '', sleep: s.sleep ? (s.sleep.hours != null ? `${s.sleep.hours} ש׳` : '✓') : '', energy: s.energy ? LV5.energy[s.energy] : '', mood: s.mood ? LV5.mood[s.mood] : '', movement: s.movement && s.movement.count ? (s.movement.minutes ? `${s.movement.minutes} דק׳` : '✓') : '', victory: s.victories ? String(s.victories) : '' };
    const act = { water: 'MilaLife.water()', sleep: "MilaLife.sheet('sleep')", energy: "MilaLife.sheet('energy')", mood: "MilaLife.sheet('mood')", movement: "MilaLife.sheet('movement')", victory: "MilaLife.sheet('victory')" };
    const metric = (k) => `<button class="chip select ${st[k] ? 'on' : ''}" onclick="${act[k]}">${icon(TYPE[k][1], 14)} ${TYPE[k][0]}${st[k] ? ` · ${esc(st[k])}` : ''}</button>`;
    const meals = L.canMeal && m.includes('meal') ? `<div class="chips">${Object.entries(MEAL_HE).map(([k, l]) => `<button class="chip select ${done.has(k) ? 'on' : ''}" onclick="MilaCoach.homeMeal('${k}')">${done.has(k) ? icon('check', 13) + ' ' : ''}${l}</button>`).join('')}</div>` : '';
    const others = m.filter(k => k !== 'meal' && act[k]);
    const wk = L.week; const hr = new Date().getHours();
    const fbChips = (m) => `<div class="chips soft-pick mt">${[['loved', 'אהבנו'], ['ok', 'בסדר'], ['no', 'לא שוב']].map(([v, l]) => `<button class="chip select ${m.feedback === v ? 'on' : ''}" onclick="MilaLife.weekAct('feedback','${m.id}','${v}')">${l}</button>`).join('')}</div>`;
    const tonight = wk && wk.tonight ? (wk.tonight.status === 'eaten' ? (wk.tonight.feedback ? '' : `<div class="wk-row"><div class="small">איך היה ${wk.tonight.flex ? 'הערב' : `"${esc(wk.tonight.title)}"`}?</div>${fbChips(wk.tonight)}</div>`)
      : wk.tonight.status === 'planned' ? `<div class="list-row clickable wk-row" onclick="MilaLife.tonight()"><span class="tile sm peach">${icon('coffee', 16)}</span><div class="body"><div class="t">הערב: ${esc(wk.tonight.flex ? 'ערב גמיש' : wk.tonight.title)}</div>${wk.prepTomorrow && hr >= 16 ? `<div class="m">למחר: ${esc(wk.prepTomorrow.prep)}</div>` : ''}</div>${icon('chev', 16)}</div>` : '') : '';
    const planRow = wk && !wk.has ? `<div class="list-row clickable wk-row" onclick="App.ui.go('lifeWeek')"><span class="tile sm peach">${icon('calendar', 16)}</span><div class="body"><div class="t">לתכנן ארוחות ערב לשבוע</div></div>${icon('chev', 16)}</div>` : '';
    return `<div class="section-title">מה היה היום <small><span onclick="MilaLife.prefsSheet()" style="cursor:pointer">התאמה</span> · <span onclick="App.ui.go('lifeTimeline')" style="cursor:pointer">ציר הזמן</span></small></div>
      <div class="card home-log">${tonight}${planRow}${meals}${others.length ? `<div class="chips${meals ? ' mt' : ''}">${others.map(metric).join('')}</div>` : ''}</div>`;
  }
  function homeProgress() {
    const t = T(); const L = t && t.life; if (!L || !L.prefs.show.progress) return '';
    const w = t.weight; const rows = [];
    // משקל: אם השקילה השבועית מחכה — הכרטיס המלא (יש בו שדה לרישום); אחרת שורה אחת
    if (w && w.due && typeof MilaCoach !== 'undefined') return `<div class="section-title">ההתקדמות שלי</div>${MilaCoach.homeGoal()}${progressRows(L, [])}`;
    if (w) rows.push(row("App.ui.go('lifeWeight')", 'target', 'peach', `${esc(String(w.now))} ק״ג <span class="muted small">· יעד ${esc(String(w.goal))}</span>`, w.trend && w.trend.enough ? `המגמה ${w.trend.direction === 'down' ? 'יורדת' : w.trend.direction === 'up' ? 'עולה' : 'יציבה'}` : `שקילה ביום ${esc(w.weighDayName)}`));
    else if (t.canSetGoal) rows.push(row("App.tab('journey')", 'target', 'peach', 'יעד משקל', 'רק אצלך'));
    return `<div class="section-title">ההתקדמות שלי</div>${progressRows(L, rows)}`;
  }
  function progressRows(L, rows) {
    const c = typeof food !== 'undefined' && food && food.available ? food : null;
    if (F('nutrition_plan')) { if (!food && !foodBusy) loadFood(false);
      if (c && c.suggestion) rows.push(row("App.ui.go('lifeFood')", 'sparkle', 'peach', esc(c.suggestion.text), c.suggestion.due ? 'עזר לך?' : 'הצעד הבא שלך באוכל'));
      else if (c) rows.push(row("App.ui.go('lifeFood')", 'sparkle', 'peach', 'המלווה שלך לאוכל', c.profile ? 'מה אני מבינה על האוכל שלך' : 'מתחילה להכיר אותך')); }
    rows.push(row("App.ui.go('lifeWins')", 'star', 'lime', 'הניצחונות שלי', L.winsWeek ? `${L.winsWeek} השבוע` : 'גם בלי מספרים'));
    return `<div class="card tight">${rows.join('')}</div>`;
  }
  const row = (go, ic, tile, t, m) => `<div class="list-row clickable" onclick="${go}"><span class="tile sm ${tile}">${icon(ic, 16)}</span><div class="body"><div class="t">${t}</div>${m ? `<div class="m">${m}</div>` : ''}</div>${icon('chev', 16)}</div>`;
  function lessonCard(l) {
    return `<details class="card co-kb lesson"><summary><span class="tiny muted">משהו קטן ללמוד · ${esc(l.why === 'busy_today' ? 'כי היום עמוס' : l.why === 'short_sleep' ? 'כי הלילה היה קצר' : l.why === 'miss_after_streak' ? 'כי אתמול לא הסתדר' : l.why === 'victories' ? 'כי רשמת ניצחונות' : l.why === 'no_circle' ? 'על תמיכה' : '')}</span><div class="bold">${esc(l.title)}</div></summary>
      <div class="small mt">${esc(l.body)}</div>
      <div class="tiny muted mt">מקור: ${l.sources.map(s => esc(s.name)).join(' · ')}. גרסה ${esc(String(l.version))}. הניסוח עוד לא נבדק בידי אשת מקצוע.</div>
      <button class="btn soft xs mt" onclick="MilaLife.lessonDone('${esc(l.id)}')">הבנתי</button></details>`;
  }
  async function lessonDone(id) { try { await call('lessonSeen', { id }); refresh(); U().render(); } catch (e) { U().fail(e); } }

  /* ---------- הקשה אחת ---------- */
  async function log(items, extra = {}) {
    if (busy) return; busy = true;
    try { const r = await call('lifeLog', { items, rid: rid(), ...extra }); U().closeSheet(true); U().toast((r && r.line) || 'רשמתי.', 'lime'); refresh(); U().render(); }
    catch (e) { U().fail(e); } finally { busy = false; }
  }
  const water = () => log([{ kind: 'water', value: 1, unit: 'cup' }], { source: 'one_tap' });
  function sheet(kind) {
    const c = (val, label, fn) => `<button class="chip select" onclick="${fn}(${typeof val === 'string' ? `'${val}'` : val})">${esc(label)}</button>`;
    if (kind === 'sleep') { draft = { value: null, quality: null, wakes: null }; return U().sheet(sleepHtml()); }
    if (kind === 'energy' || kind === 'mood') return U().sheet(`<div class="sheet-title" tabindex="-1" data-autofocus>${kind === 'energy' ? 'כמה כוח יש לך עכשיו?' : 'איך את מרגישה?'}</div>
      <div class="chips soft-pick">${[1, 2, 3, 4, 5].map(v => `<button class="chip select" onclick="MilaLife.level('${kind}', ${v})">${esc(LV5[kind][v])}</button>`).join('')}</div>`);
    if (kind === 'movement') { draft = { type: 'walk', minutes: null }; return U().sheet(moveHtml()); }
    if (kind === 'victory') {
      const t = T(); const cats = (t && t.life && t.life.labels.victory) || {};
      draft = { category: null };
      return U().sheet(`<div class="sheet-title" tabindex="-1" data-autofocus>ניצחון קטן</div><div class="sheet-sub">משהו שהצלחת או הרגשת, שלא קשור למשקל. במילים שלך. נשמר רק אצלך.</div>
        <textarea id="lv-t" class="input" maxlength="200" rows="2" placeholder="למשל: עליתי במדרגות בלי להתנשף"></textarea>
        <div class="small muted mt">תחום (לא חובה)</div><div class="chips soft-pick" id="lv-c">${Object.entries(cats).map(([k, l]) => `<button class="chip select" data-k="${k}" onclick="MilaLife.cat('${k}')">${esc(l)}</button>`).join('')}</div>
        <button class="btn primary mt" onclick="MilaLife.winSave()">שמירה</button>`);
    }
  }
  /* שינה: שעות או תחושה, ושאלה אחת על רציפות — הורים לילדים קטנים קמים הרבה, וזה משנה את התמונה */
  function sleepHtml() {
    const ch = (k, v, l) => `<button class="chip select ${draft[k] === v ? 'on' : ''}" onclick="MilaLife.sl('${k}',${typeof v === 'string' ? `'${v}'` : v})">${esc(l)}</button>`;
    return `<div class="sheet-title" tabindex="-1" data-autofocus>איך היה הלילה?</div><div class="sheet-sub">מה שנוח לך לענות. הכול לא חובה.</div>
      <div class="small muted">כמה שעות, בערך</div><div class="chips soft-pick">${[4, 5, 6, 6.5, 7, 7.5, 8, 9].map(h => ch('value', h, String(h))).join('')}</div>
      <div class="small muted mt">השינה הייתה רצופה?</div><div class="chips soft-pick">${[[0, 'רצופה'], [1, 'קמתי פעם-פעמיים'], [2, 'קמתי הרבה']].map(([v, l]) => ch('wakes', v, l)).join('')}</div>
      <div class="tiny muted">עם ילדים קטנים, לילה קטוע הוא חלק מהחיים. זה לא כישלון, וזה עוזר לי להבין את הימים שלך.</div>
      <div class="small muted mt">ואיך הרגיש</div><div class="chips soft-pick">${[['good', 'ישנתי טוב'], ['ok', 'בסדר'], ['poor', 'לא טוב']].map(([v, l]) => ch('quality', v, l)).join('')}</div>
      <button class="btn primary mt" onclick="MilaLife.slSave()" ${draft.value == null && draft.quality == null && draft.wakes == null ? 'disabled' : ''}>רישום</button>`;
  }
  function sl(k, v) { draft[k] = draft[k] === v ? null : v; U().sheet(sleepHtml()); }
  const slSave = () => log([{ kind: 'sleep', value: draft.value, quality: draft.quality, wakes: draft.wakes }], { source: 'one_tap' });
  function moveHtml() {
    const t = T(); const moves = (t && t.life && t.life.labels.moves) || {};
    return `<div class="sheet-title" tabindex="-1" data-autofocus>תנועה</div><div class="sheet-sub">כל תנועה נחשבת. אין כאן יעד.</div>
      <div class="chips soft-pick">${Object.entries(moves).filter(([k]) => k !== 'other').map(([k, l]) => `<button class="chip select ${draft.type === k ? 'on' : ''}" onclick="MilaLife.mv('type','${k}')">${esc(l)}</button>`).join('')}</div>
      <div class="small muted mt">כמה זמן (לא חובה)</div><div class="chips soft-pick">${[10, 15, 20, 30, 45, 60].map(m => `<button class="chip select ${draft.minutes === m ? 'on' : ''}" onclick="MilaLife.mv('minutes',${m})">${m} דק׳</button>`).join('')}</div>
      <button class="btn primary mt" onclick="MilaLife.mvSave()">רישום</button>`;
  }
  function mv(k, v) { draft[k] = draft[k] === v && k === 'minutes' ? null : v; U().sheet(moveHtml()); }
  const mvSave = () => log([{ kind: 'movement', type: draft.type, minutes: draft.minutes }], { source: 'one_tap' });
  const sleepH = (h) => log([{ kind: 'sleep', value: h }], { source: 'one_tap' });
  const sleepQ = (q) => log([{ kind: 'sleep', quality: q }], { source: 'one_tap' });
  const level = (k, v) => log([{ kind: k, value: v }], { source: 'one_tap' });
  function cat(k) { draft.category = draft.category === k ? null : k; document.querySelectorAll('#lv-c .chip').forEach(b => b.classList.toggle('on', b.dataset.k === draft.category)); }
  async function winSave() {
    const text = (document.getElementById('lv-t') || {}).value || ''; if (!text.trim()) return;
    try { await call('victoryAdd', { text, category: draft.category }); U().closeSheet(true); U().toast('נשמר. זה שלך.', 'lime'); refresh(); U().render(); } catch (e) { U().fail(e); }
  }

  /* ---------- משפט חופשי: קודם "מה הבנתי", ורק אחרי אישור נרשם ---------- */
  async function understand(fromVoice) {
    const el = document.getElementById('ql-text'); const text = el && el.value.trim(); if (!text) return;
    try {
      const r = await call('lifeLog', { text, preview: true });
      if (!r.understood) { U().toast('לא הבנתי מה לרשום. אפשר ללחוץ על אחד הכפתורים, או לנסח אחרת.'); return; }
      draft = { text, voice: !!fromVoice, items: r.items.map(i => ({ ...i, on: true })), victory: r.victory ? { ...r.victory, on: true } : null };
      U().sheet(confirmHtml());
    } catch (e) { U().fail(e); }
  }
  function confirmHtml() {
    return `<div class="sheet-title" tabindex="-1" data-autofocus>זה מה שהבנתי</div><div class="sheet-sub">אפשר להוריד סימון ממה שלא נכון. נרשם רק מה שמסומן.</div>
      ${draft.items.map((i, n) => `<label class="ql-ok"><input type="checkbox" ${i.on ? 'checked' : ''} onchange="MilaLife.toggle(${n})"> <span>${esc(i.label)}</span></label>`).join('')}
      ${draft.victory ? `<label class="ql-ok"><input type="checkbox" ${draft.victory.on ? 'checked' : ''} onchange="MilaLife.toggle(-1)"> <span>${esc(draft.victory.label)}</span></label>` : ''}
      <div class="btn-row mt"><button class="btn soft" onclick="App.closeSheet()">ביטול</button><button class="btn primary" onclick="MilaLife.confirm()">לרשום</button></div>`;
  }
  function toggle(n) { if (n < 0) draft.victory.on = !draft.victory.on; else draft.items[n].on = !draft.items[n].on; }
  async function confirm() {
    const items = draft.items.filter(i => i.on).map(({ on, label, ...x }) => x);
    try {
      if (items.length) await call('lifeLog', { items, source: draft.voice ? 'voice' : 'text', rid: rid() });
      if (draft.victory && draft.victory.on) await call('victoryAdd', { text: draft.victory.text, category: draft.victory.category });
      U().closeSheet(true); const el = document.getElementById('ql-text'); if (el) el.value = ''; U().toast('רשמתי.', 'lime'); refresh(); U().render();
    } catch (e) { U().fail(e); }
  }
  function listen() {
    if (!SR) return; const r = new SR(); r.lang = 'he-IL'; r.interimResults = false;
    r.onresult = (e) => { const el = document.getElementById('ql-text'); if (el) { el.value = e.results[0][0].transcript; understand(true); } };
    r.onerror = () => U().toast('לא שמעתי. אפשר לכתוב.'); r.start();
  }
  /* ---------- מה מופיע בבית ---------- */
  function prefsSheet() {
    const t = T(); const L = t && t.life; if (!L) return;
    const all = ['water', 'sleep', 'energy', 'mood', 'movement', ...(L.canMeal ? ['meal'] : []), 'victory'];
    draft = { metrics: [...L.prefs.metrics], show: { ...L.prefs.show } };
    U().sheet(`<div class="sheet-title" tabindex="-1" data-autofocus>מה מופיע בבית</div><div class="sheet-sub">רק מה שעוזר לך. אפשר לשנות מתי שתרצי.</div>
      <div class="small muted">רישום מהיר</div><div class="chips soft-pick" id="pf-m">${all.map(k => `<button class="chip select ${draft.metrics.includes(k) ? 'on' : ''}" data-k="${k}" onclick="MilaLife.pfm('${k}')">${TYPE[k][0]}</button>`).join('')}</div>
      <label class="ql-ok mt"><input type="checkbox" ${draft.show.progress ? 'checked' : ''} onchange="MilaLife.pfs('progress')"> <span>להציג "ההתקדמות שלי" (ניצחונות${F('weight_goals') ? ' ויעד המשקל' : ''})</span></label>
      <label class="ql-ok"><input type="checkbox" ${draft.show.lesson ? 'checked' : ''} onchange="MilaLife.pfs('lesson')"> <span>משהו קטן ללמוד, כשזה מתאים למצב</span></label>
      <label class="ql-ok"><input type="checkbox" ${draft.show.friends ? 'checked' : ''} onchange="MilaLife.pfs('friends')"> <span>מה קורה אצל החברות</span></label>
      <button class="btn primary mt" onclick="MilaLife.pfSave()">שמירה</button>`);
  }
  function pfm(k) { const i = draft.metrics.indexOf(k); if (i >= 0) draft.metrics.splice(i, 1); else if (draft.metrics.length < 6) draft.metrics.push(k); document.querySelectorAll('#pf-m .chip').forEach(b => b.classList.toggle('on', draft.metrics.includes(b.dataset.k))); }
  function pfs(k) { draft.show[k] = !draft.show[k]; }
  async function pfSave() { try { await call('homePrefs', draft); U().closeSheet(true); refresh(); U().render(); } catch (e) { U().fail(e); } }
  const showFriends = () => { const t = T(); return !(t && t.life && t.life.prefs.show.friends === false); };

  /* ---------- ציר הזמן שלי ---------- */
  function screenTimeline() {
    if (!tl) { tl = { loading: true }; call('timeline', { days: 30 }).then(r => { tl = r; U().render(); }).catch(e => { tl = { error: e.userMessage || 'לא הצלחנו לטעון' }; U().render(); }); }
    const top = U().topbar({ title: 'ציר הזמן שלי', subtitle: 'כל מה שרשמת, במקום אחד' });
    if (tl.loading) return `${top}<div class="empty"><div class="muted small">טוען…</div></div>`;
    if (tl.error) return `${top}${U().emptyState({ title: esc(tl.error) })}`;
    const types = [...new Set(tl.items.map(i => i.type))];
    const items = tl.items.filter(i => tlFilter === 'all' || i.type === tlFilter);
    const days = [...new Set(items.map(i => i.date))];
    return `${top}
      <div class="chips mb">${[['all', 'הכול'], ...types.map(k => [k, (TYPE[k] || [k])[0]])].map(([k, l]) => `<button class="chip select ${tlFilter === k ? 'on' : ''}" onclick="MilaLife.filter('${k}')">${esc(l)}</button>`).join('')}</div>
      ${items.length ? days.map(d => `<div class="section-title">${esc(fmt(d))}</div><div class="card tight">${items.filter(i => i.date === d).map(rowHtml).join('')}</div>`).join('') : U().emptyState({ mood: 'wink', title: 'עוד אין כאן כלום', text: 'מה שתרשמי, בהקשה או במשפט, יופיע כאן. אין חובה לרשום.' })}
      <div class="tiny muted mt">כל רשומה מראה מאיפה הגיעה. "מטקסט" או "מקול" אומר שהבנתי את זה ממה שכתבת, ואישרת. אפשר לתקן או למחוק כל דבר. משקל מופיע כאן רק אם הוא פתוח לך ולא הסתרת אותו.</div>`;
  }
  function rowHtml(i) {
    const [, ic] = TYPE[i.type] || ['', 'info'];
    const lock = i.privacy === 'shared' ? `<span class="tl-b">${icon('users', 12)} שותף</span>` : `<span class="tl-b">${icon('lock', 12)} רק אצלך</span>`;
    const src = SRC[i.source] ? `<span class="tl-b">${esc(SRC[i.source])}</span>` : '';
    const feel = i.type === 'meal' && i.data && (i.data.hunger || i.data.fullness) ? `<div class="tiny muted">${i.data.hunger ? `רעב לפני: ${esc(lbl('hunger', i.data.hunger))}` : ''}${i.data.hunger && i.data.fullness ? ' · ' : ''}${i.data.fullness ? `אחרי: ${esc(lbl('fullness', i.data.fullness))}` : ''}</div>` : '';
    const acts = [i.type === 'meal' && F('hunger_fullness') ? `<button class="btn text xs" onclick="MilaLife.feel('${esc(i.id)}')">איך הרגשתי</button>` : '', i.editable && i.type !== 'meal' && i.type !== 'victory' ? `<button class="icon-btn sm" aria-label="תיקון" onclick="MilaLife.editSheet('${esc(i.ref)}','${esc(i.id)}')">${icon('edit', 16)}</button>` : '', i.deletable ? `<button class="icon-btn sm" aria-label="מחיקה" onclick="MilaLife.del('${esc(i.ref)}','${esc(i.id)}')">${icon('trash', 16)}</button>` : ''].join('');
    return `<div class="list-row tl-row"><span class="tile sm">${icon(ic, 16)}</span><div class="body"><div class="t">${esc(i.label)}</div>${feel}<div class="m">${timeOf(i.at)} ${src}${lock}</div></div><div class="tl-a">${acts}</div></div>`;
  }
  const lbl = (k, v) => { const t = T(); const L = t && t.life && t.life.labels; return (L && L[k] && L[k][v]) || String(v); };
  function filter(k) { tlFilter = k; U().render(); }
  function editSheet(ref, id) {
    const i = tl.items.find(x => x.id === id); if (!i) return;
    const isLevel = i.type === 'energy' || i.type === 'mood';
    U().sheet(`<div class="sheet-title" tabindex="-1" data-autofocus>תיקון: ${esc(TYPE[i.type][0])}</div>
      ${isLevel ? `<div class="chips soft-pick">${[1, 2, 3, 4, 5].map(v => `<button class="chip select ${i.value === v ? 'on' : ''}" onclick="MilaLife.editSave('${esc(ref)}','${esc(id)}',${v})">${esc(LV5[i.type][v])}</button>`).join('')}</div>`
      : `<label class="small">${i.type === 'sleep' ? 'שעות' : i.type === 'water' ? 'כמות' : i.type === 'weight' ? 'ק״ג' : 'דקות'}<input id="le-v" class="input" inputmode="decimal" value="${esc(i.value ?? '')}"></label><button class="btn primary mt" onclick="MilaLife.editSave('${esc(ref)}','${esc(id)}')">שמירה</button>`}`);
  }
  async function editSave(ref, id, v) {
    const value = v != null ? v : (document.getElementById('le-v') || {}).value;
    try { await call('lifeEdit', { ref, id, value }); U().closeSheet(true); refresh(); wt = null; U().render(); } catch (e) { U().fail(e); }
  }
  function del(ref, id) {
    U().confirmSheet({ title: 'למחוק את הרשומה?', sub: 'היא תימחק מכל המקומות: ציר הזמן, הסיכומים והתובנות.', okText: 'למחוק', onOk: async () => { try { await call('lifeEdit', { ref, id, delete: true }); refresh(); wt = null; U().render(); } catch (e) { U().fail(e); } } });
  }

  /* ---------- רעב ושובע על ארוחה ---------- */
  function feel(id) {
    if (!F('hunger_fullness')) return;
    const t = T(); const L = (t && t.life && t.life.labels) || {};
    const fromTl = tl && tl.items && tl.items.find(x => x.id === id); const fromSt = typeof MilaCoach !== 'undefined' && MilaCoach.state() && (MilaCoach.state().meals || []).find(x => x.id === id);
    const d = (fromTl && fromTl.data) || (fromSt ? { hunger: fromSt.hunger, fullness: fromSt.fullness, context: fromSt.context && fromSt.context.why ? fromSt.context : null } : {});
    draft = { id, step: 1, hunger: d.hunger || null, fullness: d.fullness || null, why: (d.context && d.context.why) || [], satisfied: (d.context && d.context.satisfied) || null };
    U().sheet(feelHtml(L));
  }
  /* שלושה צעדים קצרים, שאלה אחת בכל מסך: לפני → אחרי → מה הוביל. כל צעד אפשר לדלג */
  function feelHtml(L) {
    const st = draft.step || 1;
    const head = `<div class="feel-head"><div class="sheet-title" tabindex="-1" data-autofocus>איך הרגשתי</div><div class="ob-dots feel-steps" aria-label="שלב ${st} מתוך 3">${[1, 2, 3].map(n => `<i class="${n <= st ? 'on' : ''}"></i>`).join('')}</div></div>`;
    const list = (k, opts) => `<div class="opt-list" role="radiogroup">${Object.entries(opts).map(([v, l]) => { const on = String(draft[k]) === v; return `<button role="radio" aria-checked="${on}" class="opt ${on ? 'on' : ''}" onclick="MilaLife.fset('${k}',${v})"><span class="opt-dot" aria-hidden="true"></span><span class="opt-t">${esc(l)}</span></button>`; }).join('')}</div>`;
    const foot = `<div class="feel-foot"><button class="btn text sm" onclick="${st === 1 ? 'App.closeSheet()' : 'MilaLife.fstep(-1)'}">${st === 1 ? 'לא עכשיו' : 'חזרה'}</button><button class="btn primary" onclick="${st < 3 ? 'MilaLife.fstep(1)' : 'MilaLife.fsave()'}">${st < 3 ? (draft[st === 1 ? 'hunger' : 'fullness'] ? 'הבא' : 'דילוג') : 'שמירה'}</button></div>`;
    if (st === 1) return `${head}<div class="feel-sub">לא חובה. לאכול בלי רעב זה לגיטימי.</div><div class="feel-q">לפני הארוחה, כמה רעבה היית?</div>${list('hunger', L.hunger || {})}${foot}`;
    if (st === 2) return `${head}<div class="feel-q">ואחרי, איך הרגשת?</div>${list('fullness', L.fullness || {})}${foot}`;
    return `${head}<div class="feel-q">מה הוביל לארוחה?</div><div class="feel-hint">אפשר לבחור כמה, או כלום</div>
      <div class="chips feel-chips soft-pick">${Object.entries(L.why || {}).map(([k, l]) => `<button class="chip select ${draft.why.includes(k) ? 'on' : ''}" onclick="MilaLife.fwhy('${k}')">${esc(l)}</button>`).join('')}</div>
      <div class="feel-q feel-gap">היה טעים ומספק?</div>
      <div class="chips feel-chips soft-pick">${Object.entries(L.satisfied || {}).map(([v, l]) => `<button class="chip select ${String(draft.satisfied) === v ? 'on' : ''}" onclick="MilaLife.fset('satisfied',${v})">${esc(l)}</button>`).join('')}</div>
      ${foot}${draft.hunger || draft.fullness || draft.why.length || draft.satisfied ? `<div class="feel-clear"><button class="btn text xs" onclick="MilaLife.fclear()">למחוק את מה שסימנתי</button></div>` : ''}`;
  }
  const labelsNow = () => { const t = T(); return (t && t.life && t.life.labels) || {}; };
  function fset(k, v) {
    draft[k] = draft[k] === v ? null : v; U().sheet(feelHtml(labelsNow()));
    // בחירה בסולם מעבירה לשאלה הבאה — פחות לחיצות
    if ((k === 'hunger' || k === 'fullness') && draft[k] != null) setTimeout(() => { if (draft && draft.step === (k === 'hunger' ? 1 : 2)) fstep(1); }, 280);
  }
  function fstep(d) { draft.step = Math.min(3, Math.max(1, (draft.step || 1) + d)); U().sheet(feelHtml(labelsNow())); }
  function fwhy(k) { const i = draft.why.indexOf(k); if (i >= 0) draft.why.splice(i, 1); else draft.why.push(k); U().sheet(feelHtml(labelsNow())); }
  function fclear() { draft = { id: draft.id, hunger: null, fullness: null, why: [], satisfied: null, step: 3 }; fsave(); }
  async function fsave() {
    try { await call('mealFeel', { id: draft.id, hunger: draft.hunger, fullness: draft.fullness, context: draft.why.length || draft.satisfied ? { why: draft.why, satisfied: draft.satisfied } : null }); U().closeSheet(true); refresh(); if (typeof MilaCoach !== 'undefined') MilaCoach.load({ quiet: true }); U().render(); } catch (e) { U().fail(e); }
  }

  /* ---------- הניצחונות שלי ---------- */
  function screenWins() {
    if (!wins) { wins = { loading: true }; Promise.all([call('victories'), F('circle_plus') && window.Mila ? Promise.resolve(Mila.myCircles()) : Promise.resolve([])]).then(([r, c]) => { wins = { ...r, circles: c }; U().render(); }).catch(e => { wins = { error: e.userMessage || 'לא הצלחנו לטעון' }; U().render(); }); }
    const top = U().topbar({ title: 'הניצחונות שלי', subtitle: 'דברים טובים שלא קשורים למשקל', end: `<button class="icon-btn" aria-label="ניצחון חדש" onclick="MilaLife.sheet('victory')">${icon('plus', 22)}</button>` });
    if (wins.loading) return `${top}<div class="empty"><div class="muted small">טוען…</div></div>`;
    if (wins.error) return `${top}${U().emptyState({ title: esc(wins.error) })}`;
    const months = [...new Set(wins.items.map(w => w.date.slice(0, 7)))];
    const byCat = {}; for (const w of wins.items) byCat[w.category] = (byCat[w.category] || 0) + 1;
    return `${top}
      ${wins.items.length ? `<div class="chips mb">${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<span class="chip">${esc(wins.categories[k] || k)} · ${n}</span>`).join('')}</div>` : ''}
      ${wins.items.length ? months.map(m => `<div class="section-title">${esc(new Date(m + '-15').toLocaleDateString('he-IL', { month: 'long', year: 'numeric' }))}</div><div class="card tight">${wins.items.filter(w => w.date.startsWith(m)).map(w => `<div class="list-row"><span class="tile sm lime">${icon('star', 16)}</span><div class="body"><div class="t">${esc(w.text)}</div><div class="m">${esc(w.categoryLabel)} · ${esc(fmt(w.date))}${w.shared ? ` · ${icon('users', 12)} שותף` : ''}</div></div>
        <div class="tl-a">${F('circle_plus') && (wins.circles || []).length ? `<button class="btn text xs" onclick="MilaLife.share('${w.id}', ${w.shared})">${w.shared ? 'לבטל שיתוף' : 'לשתף'}</button>` : ''}<button class="icon-btn sm" aria-label="מחיקה" onclick="MilaLife.del('life','${w.id}')">${icon('trash', 16)}</button></div></div>`).join('')}</div>`).join('')
        : U().emptyState({ mood: 'happy', title: 'כאן יהיו הניצחונות שלך', text: 'ישנת טוב? עלית במדרגות בקלות? אמרת "לא" למשהו שלא מתאים לך? גם זה התקדמות.', actions: `<button class="btn primary" onclick="MilaLife.sheet('victory')">ניצחון ראשון</button>` })}
      <div class="tiny muted mt">ניצחון נשמר במילים שלך, רק אצלך. אפשר לשתף עם קבוצה רק בלחיצה שלך, ולבטל מתי שתרצי. כאן אין דירוג ואין השוואה.</div>`;
  }
  function share(id, shared) {
    if (shared) return call('victoryShare', { id, undo: true }).then(() => { wins = null; U().render(); }).catch(e => U().fail(e));
    const cs = wins.circles || []; if (cs.length === 1) return doShare(id, cs[0].id);
    U().sheet(`<div class="sheet-title" tabindex="-1" data-autofocus>לשתף עם איזו קבוצה?</div>${cs.map(c => `<button class="list-row clickable card" onclick="MilaLife.doShare('${id}','${c.id}')"><div class="body"><div class="t">${esc(c.name)}</div></div>${icon('chev', 18)}</button>`).join('')}`);
  }
  async function doShare(id, circleId) { try { const r = await call('victoryShare', { id, circleId }); U().closeSheet(true); if (r && r.safety) U().toast(r.safety); else U().toast('שותף. הקבוצה תראה אותו.', 'lime'); wins = null; U().render(); } catch (e) { U().fail(e); } }

  /* ---------- מגמת המשקל ---------- */
  function screenWeight() {
    if (!wt) { wt = { loading: true }; call('weightTrend').then(r => { wt = r; U().render(); }).catch(e => { wt = { error: e.userMessage || 'לא הצלחנו לטעון' }; U().render(); }); }
    const top = U().topbar({ title: 'מגמת המשקל', subtitle: 'רק אצלך' });
    if (wt.loading) return `${top}<div class="empty"><div class="muted small">טוען…</div></div>`;
    if (wt.error) return `${top}${U().emptyState({ title: esc(wt.error) })}`;
    if (!wt.visible) return `${top}${U().emptyState({ mood: 'wink', title: wt.hidden === 'user' ? 'המידע על משקל מוסתר' : 'לא זמין כרגע', text: wt.hidden === 'user' ? 'בחרת להסתיר. שום מספר לא מוצג, לא מוזכר ולא נשלח בתזכורת.' : 'נתמקד בהרגלים ובתחושה.', actions: wt.hidden === 'user' ? `<button class="btn soft" onclick="MilaLife.hide(false)">להציג שוב</button>` : '' })}`;
    const t = wt.trend;
    return `${top}
      <div class="card"><div class="small" style="white-space:pre-line">${esc(wt.text)}</div></div>
      ${t.n ? `<div class="chips mb">${[['weekly', 'שבועי'], ['monthly', 'חודשי'], ['all', 'כל המדידות']].map(([k, l]) => `<button class="chip select ${wtView === k ? 'on' : ''}" onclick="MilaLife.wtv('${k}')">${l}</button>`).join('')}<button class="chip select ${wtTable ? 'on' : ''}" onclick="MilaLife.wtt()">${icon('chart', 13)} טבלה</button></div>
      <div class="card">${wtTable ? tableHtml(t) : chartHtml(t)}</div>` : ''}
      <div class="section-title">המדידות <small onclick="MilaLife.addPast()" style="cursor:pointer">להוסיף מדידה מהעבר</small></div>
      <div class="card tight">${t.series.length ? [...t.series].reverse().map(s => `<div class="list-row tl-row"><div class="body"><div class="t">${esc(String(s.value))} ק״ג <span class="tiny muted">· מדידה</span></div><div class="m">${esc(fmt(s.date))} · מגמה ${esc(String(s.trend))} (מחושבת)${s.gapBefore ? ' · אחרי הפסקה ארוכה' : ''}</div></div><div class="tl-a"><button class="icon-btn sm" aria-label="תיקון" onclick="MilaLife.wEdit('${s.id}', ${s.value})">${icon('edit', 16)}</button><button class="icon-btn sm" aria-label="מחיקה" onclick="MilaLife.del('weight','${s.id}')">${icon('trash', 16)}</button></div></div>`).join('') : '<div class="small muted" style="padding:12px">עוד אין מדידות.</div>'}</div>
      <div class="section-title">הגדרות</div>
      <div class="card"><label class="small">כמה להחליק את המגמה<select class="input" onchange="MilaLife.smooth(this.value)">${wt.options.map(o => `<option value="${o}"${o === wt.smoothing ? ' selected' : ''}>${o} ימים${o === 14 ? ' (מומלץ)' : o === 7 ? ' (מגיבה מהר יותר)' : ' (יציבה יותר)'}</option>`).join('')}</select></label>
        <div class="tiny muted mt">המגמה היא ממוצע משוקלל לפי הזמן שעבר בין מדידות. היא מחושבת, לא נמדדת. אני לא מפרשת לפני ${wt.rules.minPoints} מדידות לאורך ${wt.rules.minSpanDays} יום, ונותנת הערכה ליעד רק אחרי ${wt.rules.projPoints} מדידות ב-${wt.rules.projSpanDays} יום. הערכה היא לא מועד.</div>
        <button class="btn soft sm mt" onclick="MilaLife.hide(true)">${icon('eyeOff', 16)} להסתיר את כל המידע על משקל</button></div>`;
  }
  function points(t) {
    if (wtView === 'weekly') return t.weekly.map(w => ({ label: short(w.key), raw: w.raw, trend: w.trend, n: w.n }));
    if (wtView === 'monthly') return t.monthly.map(m => ({ label: new Date(m.key + '-15').toLocaleDateString('he-IL', { month: 'short', year: '2-digit' }), raw: m.raw, trend: m.trend, n: m.n }));
    return t.series.map(s => ({ label: short(s.date), raw: s.value, trend: s.trend, n: 1 }));
  }
  /* גרף אחד: מדידות כנקודות, מגמה כקו. ציר אחד. תיאור לקורא מסך וטבלה חלופית */
  function chartHtml(t) {
    const P = points(t); if (!P.length) return '';
    const W = 320, H = 170, pl = 42, pr = 14, pt = 12, pb = 24;
    const vals = P.flatMap(p => [p.raw, p.trend]); let lo = Math.min(...vals), hi = Math.max(...vals); if (hi - lo < 2) { lo -= 1; hi += 1; }
    const x = (i) => P.length === 1 ? (pl + W - pr) / 2 : pl + 10 + i * (W - pl - pr - 10) / (P.length - 1);
    const y = (v) => pt + (hi - v) * (H - pt - pb) / (hi - lo);
    const ticks = [lo, (lo + hi) / 2, hi].map(v => Math.round(v * 10) / 10);
    const line = P.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.trend).toFixed(1)}`).join(' ');
    const desc = `מגמה מ-${P[0].trend} עד ${P[P.length - 1].trend} ק״ג, ${P.length} נקודות.`;
    return `<svg class="wt-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(desc)}" dir="ltr">
      ${ticks.map(v => `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" class="wt-grid"/><text x="${pl - 6}" y="${y(v) + 4}" class="wt-ax" text-anchor="end">${v}</text>`).join('')}
      <path d="${line}" class="wt-trend"/>
      ${P.map((p, i) => `<g class="wt-pt"><circle cx="${x(i)}" cy="${y(p.raw)}" r="4" class="wt-raw"/><circle cx="${x(i)}" cy="${y(p.raw)}" r="12" fill="transparent"><title>${esc(p.label)}: מדידה ${p.raw}${p.n > 1 ? ` (ממוצע של ${p.n})` : ''} · מגמה ${p.trend}</title></circle></g>`).join('')}
      <text x="${pl}" y="${H - 6}" class="wt-ax">${esc(P[0].label)}</text><text x="${W - pr}" y="${H - 6}" class="wt-ax" text-anchor="end">${esc(P[P.length - 1].label)}</text>
    </svg>
    <div class="wt-legend"><span><i class="lg-raw"></i> מדידה${wtView !== 'all' ? ' (ממוצע בתקופה)' : ''}</span><span><i class="lg-trend"></i> מגמה (מחושבת)</span></div>`;
  }
  function tableHtml(t) { return `<table class="wt-table"><thead><tr><th>מתי</th><th>מדידה</th><th>מגמה (מחושבת)</th></tr></thead><tbody>${points(t).map(p => `<tr><td>${esc(p.label)}</td><td>${p.raw}${p.n > 1 ? ` <span class="tiny muted">(${p.n})</span>` : ''}</td><td>${p.trend}</td></tr>`).join('')}</tbody></table>`; }
  function wtv(k) { wtView = k; U().render(); }
  function wtt() { wtTable = !wtTable; U().render(); }
  async function smooth(v) { try { await call('weightPrefs', { smoothing: Number(v) }); wt = null; U().render(); } catch (e) { U().fail(e); } }
  function hide(on) {
    const go = async () => { try { await call('weightPrefs', { hide: on }); wt = null; refresh(); if (typeof MilaCoach !== 'undefined') await MilaCoach.load({ quiet: true }); U().render(); } catch (e) { U().fail(e); } };
    if (!on) return go();
    U().confirmSheet({ title: 'להסתיר את כל המידע על משקל?', sub: 'היעד והמדידות נשארים שמורים, אבל לא יוצגו, לא יוזכרו בשיחה ולא תגיע תזכורת שקילה. אפשר להחזיר מתי שתרצי.', okText: 'להסתיר', onOk: go });
  }
  function wEdit(id, value) { U().sheet(`<div class="sheet-title" tabindex="-1" data-autofocus>תיקון מדידה</div><label class="small">ק״ג<input id="le-v" class="input" inputmode="decimal" value="${esc(value)}"></label><button class="btn primary mt" onclick="MilaLife.editSave('weight','${id}')">שמירה</button>`); }
  function addPast() {
    U().sheet(`<div class="sheet-title" tabindex="-1" data-autofocus>מדידה מהעבר</div><div class="sheet-sub">רק אם יש לך מדידה אמיתית. פעם בשבוע לכל היותר.</div>
      <label class="small">תאריך<input id="wp-d" class="input" type="date" max="${new Date(Date.now() - 86400000).toISOString().slice(0, 10)}"></label><label class="small">ק״ג<input id="wp-v" class="input" inputmode="decimal"></label>
      <button class="btn primary mt" onclick="MilaLife.addPastSave()">שמירה</button>`);
  }
  async function addPastSave() { const v = (id) => (document.getElementById(id) || {}).value; try { await call('weightEntry', { action: 'add', date: v('wp-d'), value: v('wp-v') }); U().closeSheet(true); wt = null; U().render(); } catch (e) { U().fail(e); } }

  /* ---------- קשרים בנתונים שלי + החודש ---------- */
  function screenInsights() {
    if (!ins) { ins = { loading: true }; Promise.all([call('insights'), call('monthly')]).then(([a, b]) => { ins = a; mon = b; U().render(); }).catch(e => { ins = { error: e.userMessage || 'לא הצלחנו לטעון' }; U().render(); }); }
    const top = U().topbar({ title: 'קשרים בנתונים שלי', subtitle: 'מה הנתונים אומרים יחד' });
    if (ins.loading) return `${top}<div class="empty"><div class="muted small">טוען…</div></div>`;
    if (ins.error) return `${top}${U().emptyState({ title: esc(ins.error) })}`;
    return `${top}
      ${ins.items.length ? ins.items.map(i => `<div class="card ins-card"><div class="tiny ins-k ${i.kind}">${esc(i.kindLabel)}${i.evidence && i.evidence.n ? ` · לפי ${i.evidence.n} ${i.kind === 'observed' || i.kind === 'reported' ? 'רשומות' : 'ימים'}` : ''}${i.confidence === 'medium' ? ' · סבירות בינונית' : ' · עדיין מוקדם'}</div><div class="t">${esc(i.text)}</div><div class="small muted mt">${esc(i.uncertainty)}</div>${i.action ? `<div class="small mt">${icon('sprout', 14)} ${esc(i.action)}</div>` : ''}</div>`).join('')
        : U().emptyState({ mood: 'wink', title: 'עוד אין מספיק נתונים', text: esc(ins.note || '') })}
      ${mon && mon.lines.length ? `<div class="section-title">30 הימים האחרונים</div><div class="card">${mon.lines.map(l => `<div class="small">• ${esc(l)}</div>`).join('')}<div class="tiny muted mt">${esc(mon.note)}</div></div>` : ''}
      <div class="tiny muted mt">כל קשר כאן מחושב מהנתונים שלך, ומסומן לפי סוג: עובדה שנרשמה, מה שסיפרת, קשר אפשרי, מה שאישרת או השערה. קשר אפשרי הוא לא סיבה. אני לא מציגה קשר בלי מספיק ימים, ולא חוזרת על אותו דבר כל שבוע.</div>`;
  }


  /* ---------- המלווה לאוכל (המודל לומד איך את אוכלת ומציע צעד אחד) ---------- */
  let food = null, foodBusy = false;
  function loadFood(refresh) {
    if (foodBusy) return; foodBusy = true;
    call('food', { refresh: !!refresh }).then(r => { food = r; }).catch(e => { food = { error: e.userMessage || 'לא הצלחנו לטעון' }; }).finally(() => { foodBusy = false; U().render({ keepSheet: true }); });
  }
  function homeCompanion() {
    return '';   // נכנס לכרטיס ההתקדמות (homeProgress)
    if (!F('nutrition_plan')) return '';
    if (!food && !foodBusy) loadFood(false);
    if (!food || !food.available) return '';
    const s = food.suggestion;
    const body = s ? (s.due ? `<div class="t">ניסית: ${esc(s.text)}?</div><div class="m">ספרי לי אם זה עזר, ככה אני לומדת מה מתאים לך</div>` : `<div class="t">${esc(s.text)}</div><div class="m">${s.status === 'trying' ? 'את מנסה את זה עכשיו' : 'הצעה אחת, לפי הארוחות שלך'}</div>`)
      : food.profile ? `<div class="t">מה אני מבינה על האוכל שלך</div><div class="m">${esc((food.profile.summary || '').slice(0, 90))}${(food.profile.summary || '').length > 90 ? '…' : ''}</div>`
      : `<div class="t">המלווה שלך לאוכל</div><div class="m">${food.need ? `עוד ${Math.max(food.need.meals, 1)} ארוחות רשומות, ואתחיל להכיר איך את אוכלת` : ''}</div>`;
    return `<button class="list-row clickable card" onclick="App.ui.go('lifeFood')"><span class="tile sm peach">${icon('sparkle', 18)}</span><div class="body">${body}</div>${icon('chev', 18)}</button>`;
  }
  function screenFood() {
    const top = U().topbar({ title: 'המלווה שלך לאוכל', subtitle: 'לומדת איך את אוכלת, ומציעה צעד אחד' });
    if (!food) { loadFood(false); return `${top}<div class="empty"><div class="muted small">רגע, קוראת את הארוחות שלך…</div></div>`; }
    if (food.error) return `${top}${U().emptyState({ title: esc(food.error) })}`;
    if (!food.available) return `${top}${U().emptyState({ mood: 'wink', title: food.reason === 'precaution' ? 'כרגע נתמקד בהרגלים ובתחושה' : 'עוד לא פתוח אצלך', text: food.reason === 'precaution' ? 'לליווי אישי באוכל עדיף להיעזר בדיאטנית או ברופאה. אני כאן לכל השאר.' : '' })}`;
    const p = food.profile, s = food.suggestion;
    if (!p) return `${top}${U().emptyState({ mood: 'wink', title: 'עוד מעט אתחיל להכיר', text: `כדי להבין איך את אוכלת, אני צריכה לפחות 5 ארוחות רשומות ב-3 ימים. יש לך ${food.need.have}. מספיק תיאור קצר, בלי מספרים.`, actions: `<button class="btn primary" onclick="App.ui.go('coachMeals')">לרשום ארוחה</button>` })}`;
    const SL = { breakfast: 'בוקר', lunch: 'צהריים', dinner: 'ערב', snack: 'נשנוש' };
    return `${top}
      <div class="card"><div class="small" style="line-height:1.6">${esc(p.summary || '')}</div></div>
      ${s ? `<div class="section-title">${s.due ? 'איך הלך?' : 'הצעד הבא שלך'}</div><div class="card">
        <div class="bold">${esc(s.text)}</div><div class="small mt" style="color:var(--ink-2)">${esc(s.why || '')}</div>
        <div class="tiny muted mt">לפי ${s.based_on} ארוחות שרשמת${s.slotLabel ? ` · ${esc(s.slotLabel)}` : ''}</div>
        ${s.due || s.status === 'trying' ? `<div class="btn-row mt"><button class="btn primary" onclick="MilaLife.foodAct('helped','${s.id}')">עזר לי</button><button class="btn soft" onclick="MilaLife.foodAct('not_helped','${s.id}')">לא ממש</button></div>`
          : `<div class="btn-row mt"><button class="btn primary" onclick="MilaLife.foodAct('try','${s.id}')">אנסה</button><button class="btn text" onclick="MilaLife.foodDecline('${s.id}')">לא מתאים לי</button></div>`}</div>` : ''}
      ${p.question ? `<div class="section-title">שאלה אחת, כדי להכיר אותך</div><div class="card"><div class="bold">${esc(p.question)}</div>
        <div class="input-row co-row mt"><input id="fd-a" class="input" maxlength="300" placeholder="במילים שלך"><button class="btn soft sm" onclick="MilaLife.foodAnswer()">${icon('send', 16)}</button></div></div>` : ''}
      ${p.usual.length ? `<div class="section-title">מה את אוכלת בדרך כלל</div><div class="card tight">${p.usual.map(u => `<div class="list-row"><div class="body"><div class="t">${esc(u.text)}</div><div class="m">${SL[u.slot] || ''} · לפי ${u.n} ארוחות</div></div></div>`).join('')}</div>` : ''}
      ${p.patterns.length ? `<div class="section-title">מה אני רואה</div><div class="card tight">${p.patterns.map(x => `<div class="list-row"><div class="body"><div class="t">${esc(x.text)}</div><div class="m">${x.kind === 'hypothesis' ? 'השערה, עוד לא בטוחה' : `ראיתי ב-${x.n} ארוחות`}</div></div><button class="btn text xs" onclick="MilaLife.foodWrong(this)" data-t="${esc(x.text)}">לא מדויק</button></div>`).join('')}</div>` : ''}
      ${p.strengths.length ? `<div class="section-title">מה כבר עובד לך</div><div class="card tight">${p.strengths.map(x => `<div class="list-row"><span class="tile sm lime">${icon('check', 16)}</span><div class="body"><div class="t">${esc(x.text)}</div></div></div>`).join('')}</div>` : ''}
      <div class="tiny muted mt">נכתב בידי המודל מתוך ${p.meals} ארוחות שרשמת ב-${p.days || '?'} ימים. כל משפט כאן נשען על ארוחות אמיתיות שלך, ויום בלי רישום לא נחשב. זו לא המלצה רפואית, והתוכן עוד לא נבדק בידי דיאטנית.</div>
      <button class="btn text sm mt" onclick="MilaLife.foodRefresh()">${icon('refresh', 16)} לקרוא שוב את הארוחות</button>`;
  }
  async function foodAct(action, id, note) {
    try { const r = await call('foodAct', { action, id, note }); U().closeSheet(true); if (r && r.line) U().toast(r.line, 'lime'); food = null; loadFood(false); } catch (e) { U().fail(e); }
  }
  function foodDecline(id) {
    U().sheet(`<div class="sheet-title">מה לא מתאים?</div><div class="sheet-sub">לא חובה לענות. זה עוזר לי להציע משהו שמתאים לך יותר.</div>
      <textarea id="fd-n" class="input" rows="2" maxlength="300" placeholder="למשל: אין לי זמן בבוקר"></textarea>
      <button class="btn primary mt" onclick="MilaLife.foodAct('decline','${id}', (document.getElementById('fd-n')||{}).value)">שמירה</button>`);
  }
  async function foodAnswer() {
    const a = (document.getElementById('fd-a') || {}).value || ''; if (!a.trim()) return;
    try { const r = await call('foodAct', { action: 'answer', question: food.profile.question, answer: a }); if (r && r.ok === false) U().toast(r.hint); else U().toast('תודה. עכשיו אני מכירה אותך קצת יותר.', 'lime'); food.profile.question = null; U().render(); } catch (e) { U().fail(e); }
  }
  async function foodWrong(btn) { const t = btn.dataset.t; try { await call('foodAct', { action: 'not_right', text: t }); food.profile.patterns = food.profile.patterns.filter(x => x.text !== t); U().toast('תודה שתיקנת. לא אחזור על זה.'); U().render(); } catch (e) { U().fail(e); } }
  function foodRefresh() { food = null; loadFood(true); U().render(); }

  /* ---------- התוכנית של השבוע (חלק מהליווי) ---------- */
  let wkv = null, wkBusy = false;
  function wkLoad() { if (wkBusy) return; wkBusy = true; call('week').then(r => { wkv = r; }).catch(e => { wkv = { error: e.userMessage || 'לא הצלחנו לטעון' }; }).finally(() => { wkBusy = false; U().render({ keepSheet: true }); }); }
  /* מסך אחד, שלוש לשוניות: ארוחות · קניות · בבית */
  let wkTab = 'meals';
  const dshort = (d) => d ? d.slice(8, 10).replace(/^0/, '') + '.' + d.slice(5, 7).replace(/^0/, '') : '';
  function screenWeek() {
    const p = wkv && wkv.plan;
    const top = U().topbar({ title: 'התוכנית של השבוע', subtitle: p ? `${dshort(p.start)} עד ${dshort(p.end)} · לפי מה שאני מכירה עלייך` : 'ארוחות ערב, קניות ומה יש בבית' });
    if (!wkv) { wkLoad(); return `${top}<div class="empty"><div class="muted small">טוען…</div></div>`; }
    if (wkv.error) return `${top}${U().emptyState({ title: esc(wkv.error) })}`;
    if (wkv.building) return `${top}<div class="empty" style="padding-top:20vh"><div class="co-wait" style="justify-content:center"><span class="co-typing"><i></i><i></i><i></i></span><span class="co-wait-t">בונה את השבוע שלך, לפי מה שאני יודעת עלייך…</span></div></div>`;
    if (!wkv.available) return `${top}${U().emptyState({ mood: 'wink', title: 'עוד לא פתוח אצלך' })}`;
    if (wkTab === 'home' && !pan) panLoad();
    const left = p && p.shopping ? p.shopping.left : 0;
    const tabs = `<div class="seg wk-tabs">${[['meals', 'ארוחות'], ['shop', `קניות${left ? ` · ${left}` : ''}`], ['home', `בבית${pan && pan.count ? ` · ${pan.count}` : ''}`]].map(([k, l]) => `<button class="${wkTab === k ? 'on' : ''}" onclick="MilaLife.wkTabGo('${k}')">${l}</button>`).join('')}</div>`;
    const body = wkTab === 'shop' ? shopTab(p) : wkTab === 'home' ? homeTab() : mealsTab(p);
    return `${top}${tabs}${body}`;
  }
  function wkTabGo(k) { wkTab = k; U().render(); window.scrollTo(0, 0); }
  const mealStatus = (m) => m.status === 'eaten' ? 'אכלנו' : m.status === 'skipped' ? 'דילגנו' : '';
  function mealsTab(p) {
    if (!p) return `<div class="card wk-hero"><div class="sheet-title" style="margin:0">בואי נתכנן את ארוחות הערב</div>
      <div class="small muted mt">אני בונה מהארוחות שרשמת, ממה שסיפרת על הבית ועל הזמן שלך, ממה שיש בבית וממה שאהבתם. תמיד יש ערב גמיש.</div>
      <div class="bold small mt">משהו מיוחד השבוע? <span class="muted">(לא חובה)</span></div>
      <textarea id="wk-note" class="input mt" rows="2" maxlength="300" placeholder="למשל: יום הולדת ביום שלישי, אין זמן בחמישי"></textarea>
      <button class="btn primary mt" onclick="MilaLife.weekBuild()">לבנות לי שבוע</button></div>
      <div class="tiny muted mt">זו לא המלצה רפואית.</div>`;
    const today = p.days.find(m => m.isToday);
    const fb = (m) => `<div class="chips mt">${[['loved', 'אהבנו'], ['ok', 'בסדר'], ['no', 'לא שוב']].map(([v, l]) => `<button class="chip select ${m.feedback === v ? 'on' : ''}" onclick="MilaLife.weekAct('feedback','${m.id}','${v}')">${l}</button>`).join('')}</div>`;
    const hero = today ? `<div class="section-title">הערב</div><div class="card wk-hero">
      <div class="wk-title">${esc(today.flex ? 'ערב גמיש' : today.title)}</div>${today.note ? `<div class="small muted mt">${esc(today.note)}</div>` : ''}
      ${today.status === 'eaten' ? `<div class="small mt">${icon('check', 14)} אכלנו. איך היה?</div>${fb(today)}` : today.status === 'skipped' ? '<div class="small muted mt">דילגנו הערב. זה בסדר.</div>'
        : `<button class="btn primary mt" onclick="MilaLife.weekAct('eaten','${today.id}')">אכלנו</button><div class="btn-row mt">${today.flex ? '' : `<button class="btn soft" onclick="MilaLife.weekSwap('${today.id}')">להחליף</button>`}<button class="btn text" onclick="MilaLife.weekAct('skip','${today.id}')">לא הערב</button></div>`}</div>` : '';
    const prep = wkv.prepTomorrow ? `<div class="wk-prep">${icon('clock', 14)}<span>למחר: ${esc(wkv.prepTomorrow.prep)}</span></div>` : '';
    const rest = p.days.filter(m => !m.isToday);
    const row = (m) => `<button class="wk-day ${m.past ? 'past' : ''}" onclick="MilaLife.dayOpen('${m.id}')"><span class="d">${esc(m.dow)}</span><span class="t">${esc(m.flex ? 'ערב גמיש' : m.title)}${m.prep && !m.past ? ` <span class="muted">${icon('clock', 12)}</span>` : ''}</span><span class="s">${mealStatus(m) || icon('chev', 14)}</span></button>`;
    return `${hero}${prep}
      <div class="section-title">כל השבוע</div><div class="card tight">${rest.map(row).join('')}</div>
      ${p.batch.length ? `<div class="section-title">לבשל פעם אחת לכמה ימים</div><div class="card">${p.batch.map(b => `<div class="small wk-batch">${esc(b)}</div>`).join('')}</div>` : ''}
      <button class="list-row clickable card mt" onclick="MilaLife.newWeek()"><span class="tile sm peach">${icon('calendar', 16)}</span><div class="body"><div class="t">לבנות שבוע חדש</div><div class="m">אפשר לספר לי מה מיוחד השבוע</div></div>${icon('chev', 16)}</button>
      <div class="tiny muted mt">"אכלנו", "אהבנו", "לא שוב" ו"להחליף" נכנסים לליווי, והשבוע הבא יתאים יותר.</div>`;
  }
  function dayOpen(id) {
    const m = wkv && wkv.plan && wkv.plan.days.find(x => x.id === id); if (!m) return;
    const canAct = m.status === 'planned';
    U().sheet(`<div class="sheet-title">${m.isToday ? 'היום' : `יום ${esc(m.dow)}`}: ${esc(m.flex ? 'ערב גמיש' : m.title)}</div>${m.note ? `<div class="sheet-sub">${esc(m.note)}</div>` : ''}
      ${m.prep ? `<div class="wk-prep">${icon('clock', 14)}<span>יום קודם: ${esc(m.prep)}</span></div>` : ''}
      ${m.status === 'eaten' ? `<div class="bold small mt">איך היה?</div><div class="chips mt">${[['loved', 'אהבנו'], ['ok', 'בסדר'], ['no', 'לא שוב']].map(([v, l]) => `<button class="chip select ${m.feedback === v ? 'on' : ''}" onclick="MilaLife.weekAct('feedback','${m.id}','${v}')">${l}</button>`).join('')}</div>` : ''}
      ${canAct && (m.isToday || m.past) ? `<button class="btn primary mt" onclick="MilaLife.weekAct('eaten','${m.id}')">אכלנו</button>` : ''}
      ${canAct && !m.past && !m.flex ? `<button class="btn ${m.isToday ? 'soft' : 'primary'} mt" onclick="App.closeSheet(); MilaLife.weekSwap('${m.id}')">להחליף</button>` : ''}
      ${canAct ? `<button class="btn text mt" onclick="MilaLife.weekAct('skip','${m.id}')">${m.past ? 'לא אכלנו את זה' : 'לא הפעם'}</button>` : ''}`);
  }
  function newWeek() {
    U().sheet(`<div class="sheet-title">שבוע חדש</div><div class="sheet-sub">משהו מיוחד השבוע? לא חובה. התוכנית הנוכחית תוחלף, ומה שכבר אכלתם נשאר ביומן.</div>
      <textarea id="wk-note" class="input" rows="3" maxlength="300" placeholder="למשל: יום הולדת ביום שלישי, אין זמן בחמישי"></textarea>
      <button class="btn primary mt" onclick="MilaLife.weekBuild()">לבנות שבוע חדש</button>`);
  }
  async function weekBuild() {
    const note = (document.getElementById('wk-note') || {}).value || ''; U().closeSheet(true); wkTab = 'meals';
    wkv = { ...(wkv || {}), building: true }; U().render();
    try { const r = await call('week', { build: true, note }); if (r && r.ok === false) { U().toast(r.hint); wkv = null; wkLoad(); return; } wkv = r.plan; refresh(); U().render(); } catch (e) { wkv = null; U().fail(e); wkLoad(); }
  }
  async function weekAct(action, id, feedback) {
    try { const r = await call('weekAct', { action, id, feedback }); if (r && r.line) U().toast(r.line, 'lime'); U().closeSheet(true); wkv = null; refresh(); U().render(); } catch (e) { U().fail(e); }
  }
  function weekSwap(id) {
    U().sheet(`<div class="sheet-title">משהו אחר</div><div class="sheet-sub">למה זה לא מתאים? לא חובה, אבל זה עוזר לי לכוון.</div>
      <input id="wk-why" class="input" maxlength="200" placeholder="למשל: אין לי זמן ביום הזה">
      <button class="btn primary mt" onclick="MilaLife.weekSwapGo('${id}')">להציע משהו אחר</button>`);
  }
  async function weekSwapGo(id) {
    const why = (document.getElementById('wk-why') || {}).value || ''; U().closeSheet(true); U().toast('מחפשת משהו אחר…');
    try { const r = await call('weekAct', { action: 'swap', id, why }); if (r && r.ok === false) U().toast(r.hint); else { U().toast(r.line, 'lime'); wkv = r.plan || null; refresh(); } U().render(); } catch (e) { U().fail(e); }
  }
  /* ---------- רשימת הקניות: זוכרת מה סימנת, ולא מציעה מה שיש בבית ---------- */
  function shopTab(p) {
    if (!p) return `${U().emptyState({ mood: 'wink', title: 'הרשימה נבנית מהתוכנית', text: 'אחרי שנבנה את השבוע, אכין רשימה רק עם מה שחסר בבית.' })}<button class="btn primary mt" onclick="MilaLife.wkTabGo('meals')">לתכנן את השבוע</button>`;
    const sh = p.shopping || { groups: [], home: [], total: 0, left: 0, prefs: {} };
    const pr = sh.prefs || {}; const where = [pr.store ? `קונה ב${pr.store}` : null, pr.produce === 'online' ? 'ירקות ופירות באונליין' : null].filter(Boolean).join(' · ');
    const J = (i) => esc(JSON.stringify(JSON.stringify({ name: i.name, cat: i.cat })));
    const item = (i) => `<div class="shop-row"><div class="checkbox-row ${i.bought ? 'on' : ''}" onclick="MilaLife.shop(${J(i)}, '${i.bought ? 'unbought' : 'bought'}')"><span class="box">${i.bought ? icon('check', 12) : ''}</span><div class="body"><div class="${i.bought ? 'muted strike' : ''}">${esc(i.name)}</div>${i.why ? `<div class="tiny muted">${esc(i.why)}</div>` : ''}</div></div>${i.bought ? '' : `<button class="btn text xs" onclick="MilaLife.shop(${J(i)}, '${i.why === 'בדרך כלל קונה' ? 'hide' : 'have'}')">${i.why === 'בדרך כלל קונה' ? 'לא הפעם' : 'יש בבית'}</button>`}</div>`;
    const pct = sh.total ? Math.round((sh.total - sh.left) / sh.total * 100) : 0;
    const head = `<div class="card"><div class="wk-sum"><div><div class="bold">${!sh.total ? 'אין מה לקנות' : sh.left ? `נשארו ${sh.left} מתוך ${sh.total}` : 'הכול נקנה'}</div><div class="tiny muted">${where ? esc(where) : 'איפה את קונה? כך אסדר את הרשימה'}</div></div><button class="btn text xs" onclick="MilaLife.shopWhere()">${where ? 'לשנות' : 'לבחור'}</button></div>${sh.total ? `<div class="bar mt"><i style="width:${pct}%"></i></div>` : ''}</div>`;
    // הקבוצות: "להזמנה אונליין" לבד, ואחריה כל השאר תחת שם הסופר
    let out = ''; let open = false;
    for (const g of sh.groups) {
      if (g.title === 'להזמנה אונליין') { out += `<div class="section-title">להזמנה אונליין</div><div class="card tight">${g.items.map(item).join('')}</div>`; continue; }
      if (!open) { out += `<div class="section-title">${esc(g.head || (pr.produce === 'online' ? (pr.store ? `ב${pr.store}` : 'בסופר') : 'הרשימה'))}</div><div class="card tight">`; open = true; }
      out += `<div class="shop-cat">${esc(g.title)}</div>${g.items.map(item).join('')}`;
    }
    if (open) out += '</div>';
    return `${head}${out}
      ${sh.home.length ? `<button class="list-row clickable card mt" onclick="MilaLife.wkTabGo('home')"><span class="tile sm lime">${icon('check', 16)}</span><div class="body"><div class="t">${sh.home.length === 1 ? 'דבר אחד כבר יש בבית' : `${sh.home.length} דברים כבר יש בבית`}</div><div class="m">${esc(sh.home.slice(0, 6).join(', '))}${sh.home.length > 6 ? '…' : ''}</div></div>${icon('chev', 16)}</button>` : ''}
      ${p.allergies ? '<div class="tiny muted mt">כדאי לבדוק רכיבים על האריזה.</div>' : ''}
      <button class="list-row clickable card mt" onclick="MilaLife.wkTabGo('home')"><span class="tile sm peach">${icon('camera', 16)}</span><div class="body"><div class="t">קניתי? להוסיף קבלה</div><div class="m">כך אדע מה יש בבית בשבוע הבא</div></div>${icon('chev', 16)}</button>`;
  }
  async function shop(json, state) {
    const it = JSON.parse(json);
    try { const r = await call('shopMark', { ...it, state }); if (wkv && wkv.plan && r.shopping) wkv.plan.shopping = r.shopping; pan = null; if (state === 'have') U().toast('שמרתי שיש בבית', 'lime'); U().render({ keepSheet: true }); } catch (e) { U().fail(e); }
  }
  function shopWhere() {
    const pr = (wkv && wkv.plan && wkv.plan.shopping && wkv.plan.shopping.prefs) || (pan && pan.prefs) || {};
    const stores = (pan && pan.stores) || ['אושר עד', 'שופרסל', 'רמי לוי', 'ויקטורי', 'יוחננוף', 'יינות ביתן', 'טיב טעם', 'חצי חינם', 'קרפור'];
    U().sheet(`<div class="sheet-title">איפה את קונה?</div><div class="sheet-sub">כך הרשימה מסודרת לפי איך שאת קונה בפועל.</div>
      <div class="bold small mt">הסופר</div><div class="chips mt">${stores.map(x => `<button class="chip select ${pr.store === x ? 'on' : ''}" onclick="MilaLife.shopPrefs({ store: '${x}' })">${x}</button>`).join('')}</div>
      <div class="bold small mt">ירקות ופירות</div><div class="chips mt">${[['online', 'בהזמנה אונליין'], ['store', 'בסופר']].map(([v, l]) => `<button class="chip select ${pr.produce === v ? 'on' : ''}" onclick="MilaLife.shopPrefs({ produce: '${v}' })">${l}</button>`).join('')}</div>
      <button class="btn primary mt" onclick="App.closeSheet()">סיום</button>`);
  }
  async function shopPrefs(b) {
    try { const r = await call('pantryPrefs', b); if (wkv && wkv.plan && wkv.plan.shopping) wkv.plan.shopping.prefs = r.prefs; if (pan) pan.prefs = r.prefs; shopWhere(); if (wkv && wkv.plan) wkLoad(); } catch (e) { U().fail(e); }
  }

  /* ---------- מה יש בבית ---------- */
  let pan = null, panBusy = false, rc = null;
  function panLoad() { if (panBusy) return; panBusy = true; call('pantry').then(r => { pan = r; }).catch(e => { pan = { error: e.userMessage || 'לא הצלחנו לטעון' }; }).finally(() => { panBusy = false; U().render({ keepSheet: true }); }); }
  const ago = (d) => { if (!d) return ''; const n = Math.round((Date.now() - Date.parse(d + 'T12:00:00')) / 864e5); return n <= 0 ? 'נקנה היום' : n === 1 ? 'נקנה אתמול' : `נקנה לפני ${n} ימים`; };
  function homeTab() {
    if (!pan) return `<div class="empty"><div class="muted small">טוען…</div></div>`;
    if (pan.error) return U().emptyState({ title: esc(pan.error) });
    const add = `<div class="card"><div class="bold">קבלה חדשה</div>
      <div class="small muted">פתחי את החשבונית מה-SMS וצלמי מסך, גם כמה צילומים אם היא ארוכה. גם אישור של הזמנת ירקות מתאים.</div>
      <div class="btn-row mt"><label class="btn primary">${icon('camera', 16)} צילומי מסך<input type="file" accept="image/*" multiple hidden onchange="MilaLife.receiptFiles(this)"></label><button class="btn soft" onclick="MilaLife.receiptText()">טקסט</button></div>
      <div class="tiny muted mt">${icon('lock', 11)} נשמרים רק שמות של מוצרי מזון ותאריך. לא התמונה, לא מחירים ולא פרטי תשלום.</div></div>`;
    const row = (i) => `<button class="pan-row" onclick="MilaLife.panItem('${i.id}')"><span>${esc(i.name)}</span><span class="tiny ${i.state === 'maybe_out' ? '' : 'muted'}">${i.staple ? 'תמיד יש' : i.state === 'maybe_out' ? 'אולי נגמר' : esc(ago(i.lastBought).replace('נקנה ', ''))}</span></button>`;
    const pr = pan.prefs || {};
    const list = pan.groups.length ? pan.groups.map(g => `<div class="section-title">${esc(g.title)} <small class="muted">${g.items.length}</small></div><div class="card tight">${g.items.map(row).join('')}</div>`).join('')
      : `<div class="card"><div class="small muted">עוד אין כאן כלום. אחרי קבלה אחת אדע מה יש בבית, ואחרי כמה שבועות אכיר מה את קונה בקביעות.</div></div>`;
    return `${add}${list}
      ${pan.out.length ? `<div class="section-title">נגמר <small class="muted">ייכנס לרשימת הקניות</small></div><div class="card tight">${pan.out.map(i => `<button class="pan-row" onclick="MilaLife.panAct('${i.id}','have')"><span>${esc(i.name)}</span><span class="tiny muted">יש שוב</span></button>`).join('')}</div>` : ''}
      <button class="list-row clickable card mt" onclick="MilaLife.shopWhere()"><span class="tile sm peach">${icon('bag', 16)}</span><div class="body"><div class="t">${pr.store ? `קונה ב${esc(pr.store)}` : 'איפה את קונה?'}</div><div class="m">ירקות ופירות: ${pr.produce === 'online' ? 'בהזמנה אונליין' : 'בסופר'}</div></div>${icon('chev', 16)}</button>
      <div class="tiny muted mt">"יש בבית" זו הערכה לפי תאריך הקנייה. מה שקונים כמעט כל שבוע ונגמר ייכנס לרשימה לבד.</div>`;
  }
  function panItem(id) {
    const i = pan && pan.groups.flatMap(g => g.items).find(x => x.id === id); if (!i) return;
    U().sheet(`<div class="sheet-title">${esc(i.name)}</div><div class="sheet-sub">${i.staple ? 'תמיד יש בבית' : esc(ago(i.lastBought))}</div>
      <button class="btn primary mt" onclick="MilaLife.panAct('${id}','out')">נגמר</button>
      <div class="btn-row mt"><button class="btn soft" onclick="MilaLife.panAct('${id}','${i.staple ? 'unstaple' : 'staple'}')">${i.staple ? 'לא תמיד יש' : 'תמיד יש בבית'}</button><button class="btn text" onclick="MilaLife.panAct('${id}','remove')">להסיר</button></div>`);
  }
  async function panAct(id, action) { try { await call('pantryAct', { id, action }); U().closeSheet(true); pan = null; wkv = null; U().render(); } catch (e) { U().fail(e); } }
  // צילום מסך ארוך נחתך לכמה חלקים, כדי שהטקסט יישאר קריא
  function tiles(img) {
    const out = []; const w = img.width, h = img.height; const step = Math.round(w * 1.8), over = Math.round(w * 0.15);
    for (let y = 0; y < h && out.length < 6; y += step - over) {
      const hh = Math.min(step, h - y); const k = Math.min(1, 1568 / Math.max(w, hh));
      const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(hh * k);
      c.getContext('2d').drawImage(img, 0, y, w, hh, 0, 0, c.width, c.height); out.push(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
      if (y + hh >= h) break;
    }
    return out;
  }
  const loadImg = (f) => new Promise((res, rej) => { const u = URL.createObjectURL(f); const im = new Image(); im.onload = () => { URL.revokeObjectURL(u); res(im); }; im.onerror = rej; im.src = u; });
  async function receiptFiles(inp) {
    const files = [...(inp.files || [])].slice(0, 4); inp.value = ''; if (!files.length) return;
    const parts = []; for (const f of files) { try { parts.push(...tiles(await loadImg(f))); } catch { } }
    if (!parts.length) { U().toast('לא הצלחתי לפתוח את התמונה'); return; }
    await receiptRun(parts.map(b64 => ({ mime: 'image/jpeg', b64 })).slice(0, 8));
  }
  function receiptText() {
    U().sheet(`<div class="sheet-title">להדביק או לכתוב</div><div class="sheet-sub">אפשר להדביק את הטקסט של הקבלה, או לכתוב מה יש בבית ("יש אורז, טחינה, ביצים").</div>
      <textarea id="rc-text" class="input" rows="6" maxlength="6000"></textarea><button class="btn primary mt" onclick="MilaLife.receiptTextGo()">להמשיך</button>`);
  }
  function receiptTextGo() { const t = ((document.getElementById('rc-text') || {}).value || '').trim(); if (!t) return; U().closeSheet(true); receiptRun([{ text: t }]); }
  async function receiptRun(parts) {
    const all = new Map(); let date = null, kind = 'receipt', hint = null;
    for (let n = 0; n < parts.length; n++) {
      U().sheet(`<div class="sheet-title">קוראת את הקבלה…</div><div class="co-wait"><span class="co-typing"><i></i><i></i><i></i></span><span class="co-wait-t">${parts.length > 1 ? `חלק ${n + 1} מתוך ${parts.length}` : 'רגע'}</span></div>`);
      try { const r = await call('pantryParse', parts[n]);
        if (r.needConsent) { U().closeSheet(true); U().toast(r.hint); return; }
        if (!r.ok) { hint = r.hint; continue; }
        date = date || r.date; kind = r.kind; for (const it of r.items) { const k = it.name.replace(/\s+/g, ' '); if (!all.has(k)) all.set(k, { ...it, on: true }); }
      } catch (e) { U().closeSheet(true); U().fail(e); return; }
    }
    if (!all.size) { U().closeSheet(true); U().toast(hint || 'לא מצאתי מוצרים'); return; }
    rc = { items: [...all.values()], date, kind }; receiptConfirm();
  }
  function receiptConfirm() {
    const n = rc.items.filter(i => i.on).length;
    U().sheet(`<div class="sheet-title">${rc.kind === 'list' ? 'זה מה שיש בבית?' : 'זה מה שקנית?'}</div><div class="sheet-sub">אפשר להוריד סימון ממה שלא נכון.${rc.date && rc.kind !== 'list' ? ` תאריך: ${esc(rc.date.split('-').reverse().join('.'))}` : ''}</div>
      <div class="rc-list">${rc.items.map((i, x) => `<div class="checkbox-row ${i.on ? 'on' : ''}" onclick="MilaLife.rcToggle(${x})"><span class="box">${i.on ? icon('check', 12) : ''}</span><div>${esc(i.name)}</div></div>`).join('')}</div>
      <button class="btn primary mt" ${n ? '' : 'disabled'} onclick="MilaLife.rcSave()">לשמור ${n} מוצרים</button>`);
  }
  function rcToggle(x) { rc.items[x].on = !rc.items[x].on; receiptConfirm(); }
  async function rcSave() {
    try { const r = await call('pantrySave', { items: rc.items.filter(i => i.on).map(({ name, cat, staple }) => ({ name, cat, staple })), date: rc.date, kind: rc.kind }); rc = null; U().closeSheet(true); U().toast(r.line, 'lime'); pan = null; wkv = null; U().render(); } catch (e) { U().fail(e); }
  }

  function tonight() {
    const t = T(); const w = t && t.life && t.life.week; if (!w || !w.tonight) return;
    const m = w.tonight;
    U().sheet(`<div class="sheet-title">הערב: ${esc(m.flex ? 'ערב גמיש' : m.title)}</div>${m.note ? `<div class="sheet-sub">${esc(m.note)}</div>` : ''}
      <button class="btn primary mt" onclick="MilaLife.weekAct('eaten','${m.id}')">אכלנו</button>
      <div class="btn-row mt">${m.flex ? '' : `<button class="btn soft" onclick="App.closeSheet(); MilaLife.weekSwap('${m.id}')">משהו אחר</button>`}<button class="btn text" onclick="MilaLife.weekAct('skip','${m.id}')">לא הערב</button></div>
      <button class="btn text sm mt" onclick="App.closeSheet(); App.ui.go('lifeWeek')">לכל השבוע</button>`);
  }

  /* ---------- שורות במסך "המסע" ---------- */
  function journeyRows(st) {
    if (!F('life_log')) return '';
    const r = (go, ic, tile, t, m) => `<button class="list-row clickable card" onclick="App.ui.go('${go}')"><span class="tile sm ${tile}">${icon(ic, 18)}</span><div class="body"><div class="t">${t}</div>${m ? `<div class="m">${m}</div>` : ''}</div>${icon('chev', 18)}</button>`;
    const w = st && st.weight; const t = T(); const lesson = t && t.life && t.life.lesson;
    return (lesson ? lessonCard(lesson) : '') + (F('nutrition_estimates') ? r('foods', 'search', 'mint', 'חיפוש מזון', 'ערכים תזונתיים לפי כמות, או לפי ברקוד') : '') + (F('nutrition_plan') ? r('lifeWeek', 'calendar', 'peach', 'התוכנית של השבוע', 'ארוחות ערב לפי מה שאני מכירה עלייך') : '') + (F('nutrition_plan') ? r('lifeFood', 'sparkle', 'peach', 'המלווה שלך לאוכל', 'מה אני מבינה על האוכל שלך, והצעד הבא') : '')
      + r('lifeWins', 'star', 'lime', 'הניצחונות שלי', 'דברים טובים שלא קשורים למשקל')
      + r('lifeInsights', 'sparkle', 'mint', 'קשרים בנתונים שלי', 'שינה, אנרגיה, הרגלים ואוכל, יחד')
      + r('lifeTimeline', 'clock', 'lav', 'ציר הזמן שלי', 'כל מה שרשמת, עם תיקון ומחיקה')
      + (w && w.goal ? r('lifeWeight', 'chart', 'peach', 'מגמת המשקל', 'מדידות מול מגמה, שבועי וחודשי') : '')
      + (w && w.hidden === 'user' ? `<button class="list-row clickable card" onclick="MilaLife.hide(false)"><span class="tile sm">${icon('eyeOff', 18)}</span><div class="body"><div class="t">המידע על משקל מוסתר</div><div class="m">להציג שוב</div></div>${icon('chev', 18)}</button>` : '');
  }

  function register() { const S = App.ui.SCREENS; S.lifeTimeline = screenTimeline; S.lifeWins = screenWins; S.lifeWeight = screenWeight; S.lifeInsights = screenInsights; S.lifeFood = screenFood; S.lifeWeek = screenWeek; S.lifePantry = () => { wkTab = 'home'; return screenWeek(); }; }
  register();
  const foodReset = () => { food = null; };
  return { weekBuild, weekAct, weekSwap, weekSwapGo, tonight, wkTabGo, dayOpen, newWeek, shop, shopWhere, shopPrefs, panItem, panAct, receiptFiles, receiptText, receiptTextGo, rcToggle, rcSave, foodReset, homeCompanion, foodAct, foodDecline, foodAnswer, foodWrong, foodRefresh, sl, slSave, homeLog, homeProgress, showFriends, lessonDone, water, sheet, mv, mvSave, sleepH, sleepQ, level, cat, winSave, understand, toggle, confirm, listen, prefsSheet, pfm, pfs, pfSave,
    filter, editSheet, editSave, del, feel, fset, fstep, fwhy, fclear, fsave, share, doShare, wtv, wtt, smooth, hide, wEdit, addPast, addPastSave, journeyRows };
})();
