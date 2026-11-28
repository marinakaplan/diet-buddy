/* ============================================================
   מילה — המאמנת, שלב 3 (coach3.js)
   - שיחה קולית: דיבור → טקסט (בדפדפן, או תמלול בשרת כגיבוי), הקראה בעברית, עצירה בנגיעה, מצב "בלי ידיים" ומצב נהיגה.
   - "מה אני יודעת עלייך, ואיך": לפי סוג ידיעה (אמרת / התחייבת / דיווחת / עבד / לא עבד / חשד / לא ידוע), אישור או דחייה של חשד.
   - החלטות באסטרטגיה: מה שינינו, למה, על סמך מה, מה ניסינו, איך נדע — ותוצאה.
   - בקבוצה: מילה של היום, כוונה לשבוע, יעד משותף, רגעים לחגוג.
   - מרכז שליטה למייסדת: עלויות, ספקים, ניתוב והחזרה לאחור, פניות יזומות, כלים שנכשלו, בטיחות, הערכה עיוורת.
   הכול נאכף בשרת; כאן רק תצוגה.
   ============================================================ */
const MilaCoach3 = (() => {
  'use strict';
  const C = () => MilaCoach; const U = () => App.ui; const st = () => MilaCoach.state();
  const esc = (s) => MilaCoach.esc(s);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const synth = window.speechSynthesis || null;
  const REC = typeof MediaRecorder !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
  const AREA = { routine: 'השגרה שלך', preferences: 'מה את אוהבת', obstacles: 'מה מקשה', motivations: 'מה מניע אותך', communication: 'איך לדבר איתך', resources: 'מה עוזר לך', history: 'מה ניסית', social: 'חברתי', support_response: 'איך את מגיבה לתמיכה', unknown: 'עוד לא ידוע לי' };
  const ORDER = ['told', 'committed', 'reported', 'worked', 'didnt', 'suspected', 'unknown'];
  const OUTCOME = { pending: 'עוד בודקות', helped: 'עזר', not_helped: 'לא עזר', unclear: 'לא ברור', cancelled: 'בוטל' };

  /* ---------- שיחה קולית ---------- */
  const v = { on: false, phase: 'idle', interim: '', rec: null, media: null, chunks: [], stream: null, lastSeen: null, err: '' };
  const prefs = () => Object.assign({ rate: 1, autoListen: true, speak: true, driving: false, voiceName: '' }, ((st() || {}).profile || {}).voice || {});
  const canVoice = () => !!(SR || (REC && C().F('voice')));
  function voiceButton() { return canVoice() ? `<button class="co-tool" onclick="MilaCoach3.open()" aria-label="שיחה קולית עם המאמנת" title="שיחה קולית עם המאמנת">${icon('wave', 19)}</button>` : ''; }
  function panel() {
    if (!v.on) return '';
    const p = prefs(); const s = st(); const consent = !!(s && s.consents && s.consents.voice_transcript);
    const label = { idle: 'לחצי כדי לדבר', listen: 'מקשיבה…', think: 'חושבת…', speak: 'מדברת · נגיעה עוצרת' }[v.phase];
    return `<div class="co-voice ${p.driving ? 'drive' : ''}" role="dialog" aria-label="שיחה קולית">
      <div class="co-voice-top"><span class="tiny muted">שיחה קולית</span><button class="icon-btn" aria-label="סיום" onclick="MilaCoach3.close()">${icon('x', 20)}</button></div>
      <button class="co-voice-orb ${v.phase}" aria-label="${label}" onclick="MilaCoach3.tap()">${icon('mic', p.driving ? 56 : 40)}</button>
      <div class="co-voice-state" aria-live="polite">${esc(label)}</div>
      ${v.interim ? `<div class="co-voice-interim">${esc(v.interim)}</div>` : ''}
      ${v.err ? `<div class="tiny co-voice-err">${esc(v.err)}</div>` : ''}
      ${p.driving ? '<div class="tiny muted">מצב נהיגה: הכול בקול, בלי צורך להסתכל. אל תקראי את המסך בזמן נסיעה.</div>' : `
      <div class="co-voice-opts">
        <label class="co-tg"><input type="checkbox" ${p.autoListen ? 'checked' : ''} onchange="MilaCoach3.pref({ autoListen: this.checked })"> שיחה רציפה (מקשיבה שוב אחרי שאני עונה)</label>
        <label class="co-tg"><input type="checkbox" ${p.speak ? 'checked' : ''} onchange="MilaCoach3.pref({ speak: this.checked })"> להקריא את התשובות</label>
        <label class="co-tg"><input type="checkbox" ${p.driving ? 'checked' : ''} onchange="MilaCoach3.pref({ driving: this.checked, autoListen: this.checked || ${p.autoListen} })"> מצב נהיגה</label>
        <label class="co-tg">מהירות דיבור <input type="range" min="0.7" max="1.5" step="0.1" value="${p.rate}" onchange="MilaCoach3.pref({ rate: Number(this.value) })"></label>
        <label class="co-tg"><input type="checkbox" ${consent ? 'checked' : ''} onchange="MilaCoach.consent('voice_transcript', this.checked)"> לשמור את התמליל כמו שיחה רגילה</label>
        <div class="tiny muted">${consent ? 'התמליל נשמר כמו שיחה בכתב. אפשר למחוק אותו בכל רגע.' : 'בלי הסכמה, התמליל של שיחות קוליות נמחק אחרי 24 שעות. ההקלטה עצמה לא נשמרת אף פעם.'}${SR ? ' הזיהוי נעשה בדפדפן.' : ' הזיהוי נעשה בשרת שלנו (Cloudflare), וההקלטה לא נשמרת.'}</div>
      </div>`}
    </div>`;
  }
  const paint = () => { const el = document.querySelector('.co-voice'); if (el) el.outerHTML = panel(); else U().render(); };
  function open() {
    if (!canVoice()) { U().toast('השיחה הקולית לא נתמכת בדפדפן הזה. אפשר לכתוב.'); return; }
    v.on = true; v.err = ''; const s = st(); v.lastSeen = s && s.messages.length ? s.messages[s.messages.length - 1].id : null;
    U().render(); listen();
  }
  function close() { stopAll(); v.on = false; v.phase = 'idle'; v.interim = ''; U().render(); }
  function stopAll() {
    if (synth) synth.cancel();
    if (v.rec) { try { v.rec.abort(); } catch (e) { /* */ } v.rec = null; }
    if (v.media && v.media.state === 'recording') { try { v.media.stop(); } catch (e) { /* */ } }
    if (v.stream) { v.stream.getTracks().forEach(t => t.stop()); v.stream = null; }
  }
  /* נגיעה: בזמן דיבור — עוצרת ומקשיבה (התפרצות); בזמן הקלטה בשרת — מסיימת; אחרת — מתחילה להקשיב */
  function tap() {
    if (v.phase === 'speak') { if (synth) synth.cancel(); listen(); return; }
    if (v.phase === 'listen' && v.media && v.media.state === 'recording') { v.media.stop(); return; }
    if (v.phase === 'listen' && v.rec) { try { v.rec.stop(); } catch (e) { /* */ } return; }
    if (v.phase === 'idle') listen();
  }
  function listen() {
    if (!v.on) return; v.err = ''; v.interim = ''; stopAll();
    if (SR) {
      const r = new SR(); r.lang = 'he-IL'; r.interimResults = true; r.maxAlternatives = 1; r.continuous = false; v.rec = r;
      let finalText = '';
      r.onresult = (e) => { let t = ''; for (const res of e.results) { if (res.isFinal) finalText += res[0].transcript; else t += res[0].transcript; } v.interim = finalText + t; paint(); };
      r.onerror = (e) => { v.rec = null; v.phase = 'idle'; v.err = e.error === 'not-allowed' ? 'צריך לאשר גישה למיקרופון.' : e.error === 'no-speech' ? '' : 'לא הצלחתי לשמוע. אפשר לנסות שוב.'; paint(); };
      r.onend = () => { v.rec = null; const t = (finalText || v.interim).trim(); if (t) say(t); else if (v.phase === 'listen') { v.phase = 'idle'; paint(); } };
      v.phase = 'listen'; paint(); try { r.start(); } catch (e) { /* כבר מקשיבה */ }
      return;
    }
    record();
  }
  /* גיבוי בלי זיהוי בדפדפן: הקלטה קצרה (עד 30 שניות) → תמלול בשרת → אותה שיחה */
  async function record() {
    try {
      v.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const m = new MediaRecorder(v.stream); v.media = m; v.chunks = [];
      m.ondataavailable = (e) => { if (e.data.size) v.chunks.push(e.data); };
      m.onstop = async () => {
        if (v.stream) { v.stream.getTracks().forEach(t => t.stop()); v.stream = null; }
        const blob = new Blob(v.chunks, { type: m.mimeType || 'audio/webm' }); v.chunks = [];
        if (!v.on || blob.size < 2000) { v.phase = 'idle'; paint(); return; }
        v.phase = 'think'; paint();
        const b64 = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.readAsDataURL(blob); });
        try { const r = await Api.call('coach/transcribe', { method: 'POST', body: { b64 } }); if (r.ok && r.text) say(r.text); else { v.phase = 'idle'; v.err = r.hint || 'לא הצלחתי לשמוע.'; paint(); } }
        catch (e) { v.phase = 'idle'; v.err = (e && e.hint) || 'התמלול לא זמין כרגע. אפשר לכתוב.'; paint(); }
      };
      m.start(); v.phase = 'listen'; paint();
      setTimeout(() => { if (m.state === 'recording') m.stop(); }, 30000);
    } catch (e) { v.phase = 'idle'; v.err = 'צריך לאשר גישה למיקרופון.'; paint(); }
  }
  async function say(text) {
    v.phase = 'think'; v.interim = text; paint();
    await C().sendRaw({ text, voice: true });
    const s = st(); if (!s || !v.on) return;
    const idx = s.messages.findIndex(m => m.id === v.lastSeen);
    const fresh = s.messages.slice(idx + 1).filter(m => m.role === 'coach');
    v.lastSeen = s.messages.length ? s.messages[s.messages.length - 1].id : v.lastSeen; v.interim = '';
    speak(fresh.map(m => m.text).join('\n'));
  }
  function heVoice() { if (!synth) return null; const all = synth.getVoices().filter(x => /^he|iw/i.test(x.lang)); const p = prefs(); return all.find(x => x.name === p.voiceName) || all[0] || null; }
  function speak(text) {
    const p = prefs(); const t = String(text || '').replace(/[()]/g, '').trim();
    const next = () => { if (!v.on) return; if (p.autoListen || p.driving) listen(); else { v.phase = 'idle'; paint(); } };
    if (!t || !synth || p.speak === false) { next(); return; }
    // משפט-משפט: אפשר לעצור באמצע, וההקראה מתחילה מהר
    const parts = t.split(/(?<=[.!?\n])\s+/).filter(Boolean); const voice = heVoice();
    if (!voice) v.err = 'לא נמצא קול בעברית במכשיר. התשובה מופיעה בכתב.';
    v.phase = 'speak'; paint();
    parts.forEach((s, i) => { const u = new SpeechSynthesisUtterance(s); u.lang = 'he-IL'; if (voice) u.voice = voice; u.rate = p.rate || 1; if (i === parts.length - 1) u.onend = () => { if (v.phase === 'speak') next(); }; synth.speak(u); });
  }
  async function pref(patch) { try { const r = await C().post('voicePrefs', patch); const s = st(); if (s && s.profile) s.profile.voice = r.voice; paint(); } catch (e) { /* הוצג */ } }

  /* ---------- מה אני יודעת עלייך, ואיך ---------- */
  function screenKnow() {
    const s = st(); if (!s) { C().load(); return `${U().topbar({ title: 'מה אני יודעת עלייך' })}<div class="empty"><div class="muted small">טוען…</div></div>`; }
    const m = s.model || { items: [] }; const L = s.catalog.knowStatus || {};
    const by = {}; for (const it of m.items) (by[it.status] = by[it.status] || []).push(it);
    const row = (it) => `<div class="list-row"><div class="body"><div class="t">${esc(it.text)}</div><div class="m">${esc(AREA[it.area] || '')}</div></div>
      ${it.status === 'suspected' && it.id ? `<button class="btn text xs" onclick="MilaCoach3.hyp('${it.id}', true)">נכון</button><button class="btn text xs" onclick="MilaCoach3.hyp('${it.id}', false)">לא נכון</button>` : ''}</div>`;
    const threads = (s.threads || []);
    return `${U().topbar({ title: 'מה אני יודעת עלייך' })}
      <p class="small muted">מופרד לפי איך אני יודעת את זה: מה שאמרת, מה שהתחייבת, מה שדיווחת, מה שעבד ומה שלא — ומה שאני רק חושדת. חשד הוא לא עובדה עד שתאשרי. רק את רואה את זה.</p>
      ${ORDER.filter(k => by[k] && k !== 'unknown').map(k => `<div class="section-title">${esc(L[k] || k)}</div><div class="card tight">${by[k].map(row).join('')}</div>`).join('')}
      ${by.unknown ? `<div class="section-title">${esc(L.unknown || 'עוד לא ידוע לי')}</div><div class="card"><div class="small">${esc(by.unknown.map(u => u.text).join(' · '))}</div><div class="tiny muted mt">לא צריך למלא. אשאל לאט, שאלה אחת ביום לכל היותר — ולא שוב על מה שכבר ענית.</div></div>` : ''}
      ${threads.length ? `<div class="section-title">נושאים פתוחים בינינו</div><div class="card tight">${threads.map(t => `<div class="list-row"><div class="body"><div class="t">${esc(t.text)}</div><div class="m">${t.raised_count ? `העליתי ${t.raised_count === 1 ? 'פעם אחת' : t.raised_count + ' פעמים'}` : 'עוד לא העליתי'}</div></div><button class="btn text xs" onclick="MilaCoach3.closeThread('${t.id}')">לא רלוונטי</button></div>`).join('')}</div>` : ''}
      <button class="btn soft mt" onclick="App.ui.go('coachMemory')">לערוך, להוסיף או למחוק</button>`;
  }
  async function hyp(id, yes) { try { await C().post('hypothesis', { id, yes }); U().toast(yes ? 'עודכן: את אמרת את זה' : 'נמחק. לא אניח את זה יותר.'); U().render(); } catch (e) { /* הוצג */ } }
  async function closeThread(id) { try { await C().post('threadResolve', { id }); U().render(); } catch (e) { /* הוצג */ } }

  /* ---------- החלטות באסטרטגיה ---------- */
  function decisionsBlock() {
    const s = st(); if (!s || !(s.decisions || []).length) return '';
    const today = s.today || '';
    const strat = s.strategy || {};
    return `<div class="section-title">החלטות ולמה</div>
      ${s.decisions.map(d => `<div class="card co-dec">
        <div class="small bold">${esc(d.kindLabel || '')}: ${esc(d.what)}</div>
        <div class="tiny"><b>למה:</b> ${esc(d.why)}</div>
        ${(d.evidence || []).length ? `<div class="tiny"><b>על סמך:</b> ${esc(d.evidence.join(' · '))}</div>` : ''}
        ${(d.tried || []).length ? `<div class="tiny"><b>מה כבר ניסינו:</b> ${esc(d.tried.join(' · '))}</div>` : ''}
        <div class="tiny"><b>איך נדע שזה עוזר:</b> ${esc(d.measure || '—')}${d.reviewOn ? ` · נבדוק ב-${esc(d.reviewOn)}` : ''}</div>
        <div class="tiny muted">תוצאה: ${esc(OUTCOME[d.outcome] || d.outcome)}${d.outcomeNote ? ` · ${esc(d.outcomeNote)}` : ''}</div>
        ${d.outcome === 'pending' && d.reviewOn && d.reviewOn <= today ? `<div class="btn-row mt"><button class="btn soft xs" onclick="MilaCoach3.outcome('${d.id}', 'helped')">עוזר</button><button class="btn soft xs" onclick="MilaCoach3.outcome('${d.id}', 'not_helped')">לא עוזר</button><button class="btn soft xs" onclick="MilaCoach3.outcome('${d.id}', 'unclear')">עוד מוקדם</button></div>` : ''}
      </div>`).join('')}
      ${(strat.openQuestions || []).length ? `<div class="section-title">שאלות פתוחות</div><div class="card">${strat.openQuestions.map(q => `<div class="small co-li">${esc(typeof q === 'string' ? q : q.text)}</div>`).join('')}</div>` : ''}
      ${(strat.adjustments || []).length ? `<div class="section-title">התאמות שעשינו</div><div class="card">${strat.adjustments.map(q => `<div class="small co-li">${esc(typeof q === 'string' ? q : (q.what || q.text || ''))}</div>`).join('')}</div>` : ''}`;
  }
  async function outcome(id, o) { try { await C().post('decisionOutcome', { id, outcome: o }); U().render(); } catch (e) { /* הוצג */ } }

  /* ---------- בקבוצה: מילה של היום, כוונה, יעד, רגעים ---------- */
  const tg = {}; const tgAt = {};
  function loadTogether(cid) { tgAt[cid] = Date.now(); C().post('circleTogether', { circleId: cid }).then(r => { tg[cid] = r; U().render({ keepSheet: true }); }).catch(() => { tg[cid] = { error: true }; }); }
  function togetherBlock(cid) {
    if (!C().on() || !C().F('circle_plus')) return '';
    if (!tg[cid] || Date.now() - (tgAt[cid] || 0) > 60000) { if (!tgAt[cid] || Date.now() - tgAt[cid] > 60000) loadTogether(cid); }
    const t = tg[cid]; if (!t || t.error) return '';
    const g = t.goal; const pct = g ? Math.min(100, Math.round(100 * g.done / g.target)) : 0;
    return `<div class="section-title">ביחד השבוע</div>
      <div class="card co-tg-card">
        <div class="small">${t.here.length ? `כאן היום: ${t.here.map(h => `${esc(h.name)}${h.word ? ` (${esc(h.word)})` : ''}`).join(' · ')}` : 'עוד אף אחת לא אמרה שהיא כאן היום.'}</div>
        ${t.mine.ritual ? '' : `<div class="input-row co-row mt"><input id="co-rit-${cid}" class="input" maxlength="40" placeholder="מילה אחת על היום שלך (לא חובה)"><button class="btn soft" onclick="MilaCoach3.ritual('${cid}')">אני כאן</button></div>`}
      </div>
      <div class="card">
        <div class="small bold">כוונות לשבוע</div>
        ${t.intentions.length ? t.intentions.map(i => `<div class="small co-li">${esc(i.name)}: ${esc(i.text)}</div>`).join('') : '<div class="tiny muted">עוד אין. כוונה היא משפט אחד, לא התחייבות.</div>'}
        ${t.mine.intention ? '' : `<div class="input-row co-row mt"><input id="co-int-${cid}" class="input" maxlength="120" placeholder="מה הכוונה שלך השבוע?"><button class="btn soft" onclick="MilaCoach3.intention('${cid}')">לשתף</button></div>`}
      </div>
      ${g ? `<div class="card"><div class="small bold">יעד משותף: ${esc(g.title)}</div><div class="co-cov mt"><div style="width:${pct}%"></div></div><div class="tiny muted">${g.done} מתוך ${g.target}${g.done >= g.target ? ' — עשיתן את זה ביחד!' : ''}</div></div>`
        : `<div class="card"><div class="small bold">יעד משותף לשבוע</div><div class="tiny muted">סופרים פעמים שעמדתן במילה, ביחד. בלי משקל, בלי דירוג.</div><div class="input-row co-row mt"><input id="co-goal-t-${cid}" class="input" maxlength="80" placeholder="למשל: 30 הליכות ביחד"><input id="co-goal-n-${cid}" class="input" type="number" min="1" max="500" style="max-width:80px" placeholder="30"><button class="btn soft" onclick="MilaCoach3.goal('${cid}')">לקבוע</button></div></div>`}
      ${t.celebrations.length ? `<div class="card"><div class="small bold">רגעים לחגוג</div>${t.celebrations.map(c => `<div class="small co-li">${esc(c.name)}: ${esc(c.text)}</div>`).join('')}</div>` : ''}`;
  }
  const val = (id) => ((document.getElementById(id) || {}).value || '').trim();
  async function ritual(cid) { try { await C().post('circleRitual', { circleId: cid, word: val('co-rit-' + cid) || null }); loadTogether(cid); } catch (e) { /* הוצג */ } }
  async function intention(cid) { const text = val('co-int-' + cid); if (!text) return; try { await C().post('circleIntention', { circleId: cid, text }); loadTogether(cid); } catch (e) { /* הוצג */ } }
  async function goal(cid) { const title = val('co-goal-t-' + cid); const target = Number(val('co-goal-n-' + cid)); if (!title || !target) return; try { await C().post('circleGoal', { circleId: cid, title, target }); loadTogether(cid); } catch (e) { /* הוצג */ } }

  /* ---------- מרכז שליטה (מנהלת בלבד; הכול מצרפי, בלי תוכן ובלי זהות) ---------- */
  let cc = null, ccLoading = false, ev = null;
  async function ccLoad() { if (ccLoading) return; ccLoading = true; try { const [a, b] = await Promise.all([Api.call('admin/control'), Api.call('admin/evalItems')]); cc = a; ev = b; } catch (e) { cc = { error: (e && e.hint) || 'לא נטען' }; } ccLoading = false; U().render(); }
  function controlBody() {
    if (!cc) { ccLoad(); return '<div class="empty"><div class="muted small">טוענות…</div></div>'; }
    if (cc.error) return `<div class="card empty"><div class="t">${esc(cc.error)}</div></div>`;
    const P = cc.providers; const fm = Object.fromEntries((cc.features || []).map(f => [f.key, f.mode]));
    const tbl = (head, rows) => `<div class="card tight co-tbl"><table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${head.length}" class="muted">אין נתונים</td></tr>`}</tbody></table></div>`;
    const usd = (n) => n == null ? '—' : '$' + Number(n).toFixed(3);
    const item = ev && ev.items && ev.items[0];
    return `${typeof MilaLab !== 'undefined' ? `<div class="card clickable" onclick="App.ui.go('lab')"><div class="bold">מעבדת האינטליגנציה</div><div class="tiny muted">אותה הודעה לכמה מודלים, עיוור, עם דירוג וחשיפה</div></div>` : ''}<div class="tiny muted mb">נתונים מצרפיים בלבד: בלי שמות, בלי תוכן שיחות. 14 ימים אחרונים. עלות Workers AI מחושבת לפי מחיר רשמי לפני ההקצאה החינמית.</div>
      <div class="section-title">עלויות</div>
      <div class="card"><div class="small">סה״כ: <b>${usd(cc.costs.totalUsd)}</b> · משתמשות פעילות עם AI: ${cc.costs.activeUsers} · לכל משתמשת: ${usd(cc.costs.perActiveUser)}</div></div>
      ${tbl(['יכולת', 'קריאות', 'הצלחה', 'עלות'], cc.costs.byCapability.map(c => [esc(c.task), c.calls, c.okRate == null ? '—' : c.okRate + '%', usd(c.usd)]))}
      <div class="section-title">ספקים</div>
      ${tbl(['ספק', 'מוגדר (מפתח בשרת)', 'מצב', ''], ['workers-ai', 'openai', 'anthropic', 'google'].map(p => { const off = P.disabled.includes(p); return [esc(p), P.configured[p] ? 'כן' : 'לא', off ? 'כבוי' : 'פעיל', `<button class="btn text xs" onclick="MilaCoach3.provider('${p}', ${!off})">${off ? 'להפעיל' : 'לכבות'}</button>`]; }))}
      ${tbl(['מודל (שעה אחרונה)', 'קריאות', 'הצלחה'], P.lastHour.map(h => [esc(h.provider + ':' + h.model), h.calls, h.okRate + '%']))}
      <div class="btn-row"><button class="btn ${fm.ai_kill && fm.ai_kill !== 'off' ? 'primary' : 'soft'}" onclick="MilaCoach.adFlag('ai_kill', '${fm.ai_kill && fm.ai_kill !== 'off' ? 'off' : 'all'}')">${fm.ai_kill && fm.ai_kill !== 'off' ? 'להחזיר את המודלים' : 'עצירת חירום של כל המודלים'}</button></div>
      <div class="section-title">ניתוב לפי משימה</div>
      <div class="card"><div class="tiny muted">נוכחי</div>${cc.routing.current ? `<pre class="co-pre">${esc(JSON.stringify(cc.routing.current, null, 1))}</pre>` : '<div class="small">ברירת המחדל של הסביבה</div>'}</div>
      ${cc.routing.history.length ? tbl(['גרסה', 'ניתוב', ''], cc.routing.history.map(h => [esc(String(h.at).slice(0, 16).replace('T', ' ')), `<span class="tiny">${esc(JSON.stringify(h.value)).slice(0, 140)}</span>`, `<button class="btn text xs" onclick="MilaCoach3.rollback('${h.id}')">לחזור לזה</button>`])) : ''}
      <div class="section-title">פניות יזומות</div>
      ${tbl(['סוג', 'החלטה', 'כמה', 'התראות', 'נענו'], (cc.proactive.byCategory || []).map(r => [esc(r.category), r.decision === 'send' ? 'נשלח' : 'שתיקה', r.n, r.pushed || 0, r.replied || 0]))}
      ${tbl(['למה שתקנו', 'כמה'], (cc.proactive.skipReasons || []).map(r => [esc(r.reason), r.n]))}
      <div class="section-title">כלים שנכשלו</div>
      ${tbl(['כלי', 'כמה', 'אחרון'], (cc.tools.failed || []).map(r => [esc(r.tool), r.n, esc(String(r.last || '').slice(0, 10))]))}
      <div class="section-title">בטיחות</div>
      ${tbl(['כלל', 'חומרה', 'שלב', 'כמה'], (cc.safety || []).map(r => [esc(r.rule), esc(r.severity), esc(r.stage), r.n]))}
      <div class="section-title">גרסאות הנחיה</div>
      ${tbl(['גרסה', 'הודעות', 'אחרונה'], (cc.prompts || []).map(r => [esc(r.v || '—'), r.n, esc(String(r.last || '').slice(0, 10))]))}
      <div class="section-title">יכולות</div>
      ${tbl(['יכולת', 'מצב'], (cc.features || []).map(f => [esc(f.key), esc(f.mode)]))}
      <div class="section-title">הערכה עיוורת</div>
      <div class="card"><div class="tiny muted">תשובות של מודלים שונים לאותו רגע, בסדר אקראי ובלי שם המודל. בוחרים את הטובה ביותר — ההתאמה למודלים נחשפת רק בסיכום.</div>
        <div class="small mt">דורגו: ${ev ? ev.results.rated : 0}${ev && Object.keys(ev.results.winsByModel).length ? ' · ' + Object.entries(ev.results.winsByModel).map(([k, n]) => `${esc(k)}: ${n}`).join(' · ') : ''}</div></div>
      ${item ? `<div class="card co-eval"><div class="tiny muted">${esc(item.label)}</div><div class="small co-eval-ctx">${MilaCoach.nl(item.context)}</div>
        ${Object.entries(item.answers).map(([k, a]) => `<div class="co-eval-a"><div class="tiny bold">${esc(k)}</div><div class="small">${MilaCoach.nl(a)}</div><button class="btn soft xs" onclick="MilaCoach3.rate('${item.id}', '${k}')">זו הטובה ביותר</button></div>`).join('')}
        <button class="btn text xs" onclick="MilaCoach3.rate('${item.id}', null)">אין טובה / לדלג</button></div>` : '<div class="tiny muted">אין פריטים שמחכים לדירוג.</div>'}
      ${(cc.evals || []).length ? tbl(['ריצת השוואה', 'מתי'], cc.evals.map(e => [esc(e.label), esc(String(e.at).slice(0, 10))])) : ''}
      ${typeof MilaReview !== 'undefined' ? MilaReview.adminTools() : ''}`;
  }
  async function provider(p, off) { const cur = new Set(cc.providers.disabled); off ? cur.add(p) : cur.delete(p); try { await Api.call('admin/providers', { method: 'POST', body: { disabled: [...cur] } }); cc = null; U().render(); } catch (e) { U().fail(e); } }
  function rollback(id) { U().confirmSheet({ title: 'לחזור לניתוב הזה?', sub: 'השינוי נרשם בהיסטוריה, ואפשר לחזור שוב.', okText: 'לחזור', onOk: async () => { await Api.call('admin/routesRollback', { method: 'POST', body: { id } }); U().closeSheet(true); cc = null; U().render(); } }); }
  async function rate(id, best) { try { await Api.call('admin/evalRate', { method: 'POST', body: { itemId: id, best } }); cc = null; U().render(); } catch (e) { U().fail(e); } }

  /* ---------- רישום ---------- */
  function register() {
    const S = App.ui.SCREENS;
    S.coachKnow = screenKnow;
    const strat = S.coachStrategy; if (strat) S.coachStrategy = (p) => strat(p) + decisionsBlock();
    const circle = S.circle; if (circle) S.circle = (params) => { const html = circle(params); return params && params.id ? html.replace('<div class="section-title">ביחד</div>', togetherBlock(params.id) + '<div class="section-title">ביחד</div>') : html; };
    const coach = S.coach; if (coach) S.coach = (p) => { const html = coach(p); return v.on ? html + panel() : html.replace('<div class="co-tools-start">', '<div class="co-tools-start">' + voiceButton()); };
  }
  register();
  return { open, close, tap, pref, hyp, closeThread, outcome, ritual, intention, goal, controlBody, provider, rollback, rate };
})();
