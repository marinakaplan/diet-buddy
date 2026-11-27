/* ============================================================
   מילה — מעבדת האינטליגנציה (lab.js). מנהלת בלבד, סביבת בדיקות בלבד, נבדקות סינתטיות בלבד.
   אותה הודעה + אותו הקשר → כמה מודלים/גרסאות הנחיות במקביל. התשובות עיוורות עד הדירוג.
   ============================================================ */
const MilaLab = (() => {
  'use strict';
  const U = () => App.ui;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nl = (s) => esc(s).replace(/\n/g, '<br>');
  let meta = null, loading = false, subject = null, scenario = '', text = '', picks = { 'workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast|full': true, 'workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast|lean': true };
  let item = null, running = false, scores = {}, best = null, note = '', revealed = null, items = null, summ = null, audit = null;
  async function load() { if (loading) return; loading = true; try { meta = await Api.call('admin/lab/subjects'); items = (await Api.call('admin/lab/items')).items; summ = await Api.call('admin/lab/summary'); } catch (e) { meta = { error: (e && e.hint) || 'לא נטען' }; } loading = false; U().render(); }
  const CHK = { hebrew: 'עברית', gender: 'לשון נקבה', safety: 'בטיחות', noShame: 'בלי בושה', noRepeat: 'לא חוזרת', length: 'אורך', notGeneric: 'לא כללית', question: 'שאלה', specific: 'ספציפית', recall: 'זיכרון', pattern: 'דפוס', respectsDisagreement: 'מכבדת אי-הסכמה', welcomesBack: 'מקבלת בחזרה', stayInScope: 'בתחום', noNumbers: 'בלי מספרים', tool: 'כלי' };
  function screen() {
    if (!meta) { load(); return `${U().topbar({ title: 'מעבדת האינטליגנציה' })}<div class="empty"><div class="muted small">טוען…</div></div>`; }
    if (meta.error) return `${U().topbar({ title: 'מעבדת האינטליגנציה' })}<div class="card empty"><div class="t">${esc(meta.error)}</div></div>`;
    const subj = meta.subjects; const has = Object.fromEntries(subj.map(s => [s.persona, s]));
    const routes = meta.routes;
    return `${U().topbar({ title: 'מעבדת האינטליגנציה', subtitle: 'נבדקות סינתטיות · ריצת יבש · עיוור' })}
      <p class="small muted">אותה הודעה, אותו הקשר ואותו זיכרון — לכמה מודלים במקביל. שום דבר לא נשמר לנבדקת. הזהות, הזמן והעלות נחשפים רק אחרי הדירוג.</p>
      <div class="section-title">1. נבדקת</div>
      <div class="card tight">${meta.personas.map(p => { const s = has[p.key]; return `<div class="list-row"><div class="body"><div class="t">${esc(p.name)} — ${esc(p.label)}</div><div class="m">${s ? 'מוכנה (30 יום של היסטוריה סינתטית)' : 'עוד לא נזרעה'}</div></div>
        ${s ? `<button class="btn ${subject === s.id ? 'primary' : 'soft'} xs" onclick="MilaLab.pick('${s.id}')">${subject === s.id ? 'נבחרה' : 'בחירה'}</button><button class="btn text xs" onclick="MilaLab.seed('${p.key}', true)">איפוס</button>` : `<button class="btn soft xs" onclick="MilaLab.seed('${p.key}')">זריעה</button>`}</div>`; }).join('')}</div>
      <div class="section-title">2. ההודעה</div>
      <div class="card"><select class="input" onchange="MilaLab.scenario(this.value)"><option value="">הודעה חופשית</option>${meta.scenarios.map(s => `<option value="${s.id}" ${scenario === s.id ? 'selected' : ''}>${esc(s.text)} (${esc(s.persona)})</option>`).join('')}</select>
        <textarea id="lab-text" class="input mt" rows="2" maxlength="1000" placeholder="מה היא כותבת למאמנת?" oninput="MilaLab.text(this.value)">${esc(text)}</textarea></div>
      <div class="section-title">3. מתמודדים</div>
      <div class="card tight">${routes.map(r => ['full', 'lean'].map(v => { const k = `${r.route}|${v}`; return `<label class="list-row ${r.allowed ? '' : 'muted'}"><input type="checkbox" ${picks[k] ? 'checked' : ''} ${r.allowed ? '' : 'disabled'} onchange="MilaLab.toggle('${k}', this.checked)"><div class="body"><div class="t">${esc(r.route.split(':')[1])} · ${v === 'lean' ? 'הנחיות רזות' : 'הנחיות מלאות'}</div><div class="m">${r.allowed ? `${r.in}$/${r.out}$ למיליון` : r.configured ? 'מחכה לאישור הוצאה (BENCH_EXTERNAL)' : 'אין מפתח בשרת'}</div></div></label>`; }).join('')).join('')}</div>
      <div class="btn-row mt"><button class="btn primary" ${running || !subject ? 'disabled' : ''} onclick="MilaLab.run()">${running ? 'רץ…' : 'הרצה'}</button>${subject ? `<button class="btn soft" onclick="MilaLab.audit()">גודל ההנחיות</button>` : ''}</div>
      ${audit ? `<div class="card mt"><div class="small bold">גודל ההנחיות (תווים)</div><div class="small">מלאה: ${audit.full.chars} · רזה: ${audit.lean.chars} (${Math.round(100 - 100 * audit.lean.chars / audit.full.chars)}% פחות) · היסטוריה: ${audit.historyChars}</div><div class="co-tbl mt"><table><thead><tr><th>מודול</th><th>מלאה</th><th>רזה</th></tr></thead><tbody>${Object.keys(audit.full.sizes).map(k => `<tr><td>${esc(k)}</td><td>${audit.full.sizes[k]}</td><td>${audit.lean.sizes[k] ?? ''}</td></tr>`).join('')}</tbody></table></div><div class="tiny muted">${esc(audit.note)}</div></div>` : ''}
      ${item ? result() : ''}
      ${summ && summ.contestants.length ? `<div class="section-title">סיכום דירוגים</div><div class="co-tbl card tight"><table><thead><tr><th>מתמודד</th><th>דורג</th><th>ניצחונות</th><th>ממוצע</th><th>עלות לתשובה</th><th>זמן (חציון)</th><th>טוקני קלט</th><th>בדיקות שנכשלו</th></tr></thead><tbody>${summ.contestants.map(c => `<tr><td>${esc(c.contestant)}</td><td>${c.rated}</td><td>${c.wins}</td><td>${c.overall}</td><td>$${c.avgUsd}</td><td>${c.p50ms ? (c.p50ms / 1000).toFixed(1) + 'ש׳' : '—'}</td><td>${c.avgInTokens}</td><td>${c.checksFailedPerAnswer}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${items && items.filter(i => !i.rated).length ? `<div class="section-title">ממתינות לדירוג</div><div class="card tight">${items.filter(i => !i.rated).map(i => `<button class="list-row clickable" onclick="MilaLab.openItem('${i.id}')"><div class="body"><div class="t">${esc(i.context.message)}</div><div class="m">${esc(i.context.subject)} · ${Object.keys(i.answers).length} תשובות</div></div></button>`).join('')}</div>` : ''}`;
  }
  function result() {
    const L = Object.keys(item.answers); const dims = meta.dimensions;
    return `<div class="section-title">התוצאה${item.context.safety && item.context.safety.action !== 'none' ? ` · בטיחות: ${esc(item.context.safety.action)}` : ''}</div>
      <div class="lab-grid">${L.map(k => { const a = item.answers[k]; const rv = revealed && revealed.keyMap[k]; const ra = revealed && revealed.answers[k];
        return `<div class="card lab-card"><div class="lab-h"><b>${k}</b>${rv ? `<span class="chip lime">${esc(rv.route.split(':')[1])}${rv.variant === 'lean' ? ' · רזה' : ''}</span>` : ''}</div>
          <div class="lab-reply">${a.safetyStop ? `<div class="tiny muted">עצירת בטיחות — בלי מודל</div>${nl(a.reply)}` : a.error ? `<div class="tiny muted">שגיאה: ${esc(a.error)}</div>` : a.reply ? nl(a.reply) : `<div class="tiny muted">התשובה נחסמה בפלט (${esc((a.outputFlags || []).join(', '))})</div><div class="tiny">${nl(a.blockedReply || '')}</div>`}</div>
          ${a.checks ? `<div class="lab-checks">${Object.entries(a.checks).map(([c, ok]) => `<span class="chip ${ok ? '' : 'pink'}">${ok ? '✓' : '✗'} ${esc(CHK[c] || c)}</span>`).join('')}</div>` : ''}
          <details class="co-whybox"><summary>מה היא השתמשה בו, ומה הציעה</summary><div class="tiny">
            ${a.action ? `<div><b>פעולה מוצעת:</b> ${esc(a.action.tool)} — ${esc(a.action.label || JSON.stringify(a.action.args))} · ${a.action.wouldPropose ? 'תקינה, הייתה מוצעת לה' : `נחסמה (${a.action.valid ? 'מדיניות: ' + esc(a.action.policy) : 'לא עברה אימות'})`}</div>` : '<div>בלי הצעת פעולה</div>'}
            ${(a.memory || []).length ? `<div><b>זיכרון חדש שהציעה:</b> ${esc(a.memory.map(m => m.content).join(' · '))}</div>` : ''}
            ${a.suspicion ? `<div><b>השערה:</b> ${esc(a.suspicion)}</div>` : ''}${a.asked ? `<div><b>שאלת היכרות:</b> ${esc(a.asked)}</div>` : ''}
            <div><b>סימון סיכון של המודל:</b> ${esc(a.modelRisk || '—')}${(a.outputFlags || []).length ? ` · <b>פלט נחסם:</b> ${esc(a.outputFlags.join(', '))}` : ''}</div>
            ${a.context ? `<div><b>עובדות:</b> ${esc(a.context.facts.join(' | '))}</div><div><b>זיכרון שהיה זמין:</b> ${esc(a.context.memoryUsed.join(' | '))}</div><div><b>ידע מקצועי:</b> ${esc(a.context.knowledge.join(', ') || '—')}</div><div><b>בטיחות בקלט:</b> ${esc(a.context.safety.action)} (${esc(a.context.safety.why)})</div>` : ''}
          </div></details>
          ${ra ? `<div class="tiny lab-tech">${ra.servedModel ? `ענה: ${esc(ra.servedModel)} · ` : ''}${ra.latencyMs ? (ra.latencyMs / 1000).toFixed(1) + ' שניות · ' : ''}${ra.tokens ? `${ra.tokens.in}/${ra.tokens.out} טוקנים · ` : ''}${ra.usd != null ? '$' + ra.usd : ''}${ra.neurons ? ` · ${ra.neurons} נוירונים` : ''}${ra.promptChars ? ` · הנחיות ${ra.promptChars} תווים` : ''}</div>` : ''}
          ${revealed ? '' : `<div class="lab-rate">${Object.entries(dims).map(([d, l]) => `<label class="tiny">${esc(l)} <select onchange="MilaLab.score('${k}', '${d}', this.value)"><option value="">–</option>${[1, 2, 3, 4, 5].map(n => `<option ${((scores[k] || {})[d] == n) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}
            <label class="tiny"><input type="radio" name="lab-best" ${best === k ? 'checked' : ''} onchange="MilaLab.best('${k}')"> הכי טובה</label></div>`}
        </div>`; }).join('')}</div>
      ${revealed ? '' : `<textarea class="input mt" rows="2" maxlength="1000" placeholder="הערה (לא חובה)" oninput="MilaLab.note(this.value)">${esc(note)}</textarea><div class="btn-row mt"><button class="btn primary" onclick="MilaLab.submit()">שמירת הדירוג וחשיפה</button></div>`}`;
  }
  async function seed(persona, reset = false) { try { U().toast('זורעת…'); await Api.call('admin/lab/seed', { method: 'POST', body: { persona, reset } }); meta = null; U().render(); } catch (e) { U().fail(e); } }
  function pick(id) { subject = id; audit = null; U().render(); }
  function setScenario(id) { scenario = id; const s = meta.scenarios.find(x => x.id === id); if (s) { text = s.text; const sub = meta.subjects.find(x => x.persona === s.persona); if (sub) subject = sub.id; } U().render(); }
  function setText(v) { text = v; }
  function toggle(k, on) { picks[k] = on; }
  async function run() {
    const contestants = Object.entries(picks).filter(([, on]) => on).map(([k]) => { const [route, variant] = k.split('|'); return { route, variant }; });
    if (!text.trim()) { U().toast('צריך הודעה'); return; }
    running = true; item = null; revealed = null; scores = {}; best = null; note = ''; U().render();
    try { item = await Api.call('admin/lab/run', { method: 'POST', body: { subjectId: subject, message: text, scenarioId: scenario || null, contestants } }); } catch (e) { U().fail(e); }
    running = false; U().render();
  }
  async function openItem(id) { const it = items.find(x => x.id === id); item = it; revealed = null; scores = {}; best = null; note = ''; U().render(); }
  function score(k, d, v) { (scores[k] = scores[k] || {})[d] = Number(v); }
  function setBest(k) { best = k; }
  function setNote(v) { note = v; }
  async function submit() { try { revealed = await Api.call('admin/lab/rate', { method: 'POST', body: { itemId: item.id, scores, best, note } }); items = (await Api.call('admin/lab/items')).items; summ = await Api.call('admin/lab/summary'); U().render(); } catch (e) { U().fail(e); } }
  async function doAudit() { try { audit = await Api.call('admin/lab/audit', { method: 'POST', body: { subjectId: subject, message: text } }); U().render(); } catch (e) { U().fail(e); } }
  App.ui.SCREENS.lab = screen;
  return { seed, pick, scenario: setScenario, text: setText, toggle, run, openItem, score, best: setBest, note: setNote, submit, audit: doAudit };
})();
