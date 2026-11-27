/* ============================================================
   מילה — מרכז הסקירה המקצועית (review.js)
   לסוקרות מוסמכות (דיאטנית, רופא/ה, בריאות הנפש, עו״ד, אבטחה) ולמנהלת המערכת (צפייה בלבד).
   כל פריט מוצג בדיוק כפי שהוא רץ בקוד, עם hash של הגרסה. אישור חל רק על הגרסה הזו; שינוי מבטל אותו.
   אין כאן שיחות של משתמשות אמיתיות — רק תוכן מערכת, דוגמאות סינתטיות ותרחישי בדיקה.
   ============================================================ */
const MilaReview = (() => {
  'use strict';
  const U = () => App.ui;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ST = { approved: ['אושר', 'lime'], partial: ['אושר חלקית', 'lav'], pending: ['ממתין לסקירה', 'gray'], changes_requested: ['נדרשים שינויים', 'pink'], rejected: ['נדחה', 'pink'], changed_since_approval: ['השתנה מאז האישור', 'pink'] };
  const DEC = { approve: 'אישרה', reject: 'דחתה', changes: 'ביקשה שינויים' };
  let data = null, loading = false, err = null, filter = 'all', cur = null, curLoading = false;
  async function load() { if (loading) return; loading = true; try { data = await Api.call('review/list'); err = null; } catch (e) { err = (e && e.hint) || 'לא נטען'; } loading = false; U().render(); }
  const chip = (s) => { const [l, c] = ST[s] || [s, 'gray']; return `<span class="chip ${c === 'gray' ? '' : c}">${esc(l)}</span>`; };
  function screenList() {
    if (!data && !err) { load(); return `${U().topbar({ title: 'מרכז הסקירה' })}<div class="empty"><div class="muted small">טוען…</div></div>`; }
    if (err) return `${U().topbar({ title: 'מרכז הסקירה' })}<div class="card empty"><div class="t">${esc(err)}</div></div>`;
    const kinds = [...new Set(data.items.map(i => i.kindLabel))];
    const items = data.items.filter(i => filter === 'all' || (filter === 'mine' ? data.me && i.roles.includes(data.me.role) && i.status !== 'approved' : filter === 'clinical' ? i.clinical : filter === 'changed' ? i.status === 'changed_since_approval' : true));
    const count = (s) => data.items.filter(i => i.status === s).length;
    return `${U().topbar({ title: 'מרכז הסקירה המקצועית' })}
      <p class="small muted">${data.me ? `את מחוברת כ${esc(data.me.roleLabel)} (${esc(data.me.name)}).` : data.admin ? 'מנהלת המערכת: צפייה בלבד. רק סוקרת מוסמכת יכולה לאשר.' : ''} כל אישור חל על גרסה מדויקת. שינוי בתוכן מחזיר את הפריט לסקירה. אין כאן נתונים של משתמשות אמיתיות.</p>
      <div class="card"><div class="small">${data.items.length} פריטים · אושרו ${count('approved')} · ממתינים ${count('pending') + count('partial')} · נדרשים שינויים ${count('changes_requested') + count('rejected')} · השתנו מאז אישור ${count('changed_since_approval')}</div></div>
      <div class="chips mb">${[['all', 'הכול'], ['mine', 'ממתינים לי'], ['clinical', 'רגישים קלינית'], ['changed', 'השתנו מאז אישור']].map(([k, l]) => `<button class="chip select ${filter === k ? 'on' : ''}" onclick="MilaReview.filter('${k}')">${l}</button>`).join('')}</div>
      ${kinds.map(k => { const list = items.filter(i => i.kindLabel === k); return list.length ? `<div class="section-title">${esc(k)}</div><div class="card tight">${list.map(i => `<button class="list-row clickable" onclick="MilaReview.open('${esc(i.key)}')"><div class="body"><div class="t">${i.clinical ? '⚕ ' : ''}${esc(i.title)}</div><div class="m">${esc(i.roles.map(r => data.roles[r]).join(' + '))} · גרסה ${esc(i.hash.slice(0, 8))}</div></div>${chip(i.status)}</button>`).join('')}</div>` : ''; }).join('')}`;
  }
  async function open(key) { cur = null; curLoading = true; U().go('reviewItem'); try { cur = await Api.call('review/item', { method: 'POST', body: { key } }); } catch (e) { U().fail(e); } curLoading = false; U().render(); }
  function screenItem() {
    if (curLoading || !cur) return `${U().topbar({ title: 'פריט לסקירה' })}<div class="empty"><div class="muted small">טוען…</div></div>`;
    const me = data && data.me; const mayDecide = me && cur.roles.includes(me.role);
    return `${U().topbar({ title: cur.title, subtitle: `${cur.kindLabel} · גרסה ${cur.hash.slice(0, 8)}` })}
      <div class="card"><div class="small">נדרשת סקירה של: <b>${esc(cur.roles.map(r => data.roles[r]).join(' + '))}</b>${cur.clinical ? ' · ⚕ רגיש קלינית' : ''}</div></div>
      ${cur.diffSinceApproval ? `<div class="section-title">מה השתנה מאז הגרסה שאושרה (${esc(cur.approvedHash.slice(0, 8))})</div><div class="card"><pre class="co-pre rv-diff">${cur.diffSinceApproval.map(l => `<span class="${l[0] === '+' ? 'add' : 'del'}">${esc(l)}</span>`).join('\n')}</pre></div>` : ''}
      <div class="section-title">התוכן כפי שהוא רץ</div><div class="card"><pre class="co-pre rv-pre">${esc(cur.text)}</pre></div>
      ${mayDecide ? `<div class="section-title">ההחלטה שלך</div><div class="card"><textarea id="rv-notes" class="input" rows="3" maxlength="2000" placeholder="הערות (חובה בדחייה או בבקשת שינויים)"></textarea>
        <div class="btn-row mt"><button class="btn soft" onclick="MilaReview.decide('changes')">נדרשים שינויים</button><button class="btn soft" onclick="MilaReview.decide('reject')">דחייה</button><button class="btn primary" onclick="MilaReview.decide('approve')">אישור הגרסה הזו</button></div>
        <div class="tiny muted mt">האישור נרשם עם שמך, תפקידך, התאריך וה-hash. הוא לא פותח יכולת נעולה בייצור — זו החלטה נפרדת של המייסדת.</div></div>` : `<div class="tiny muted">${me ? 'הפריט הזה דורש סקירה בתפקיד אחר.' : 'צפייה בלבד.'}</div>`}
      <div class="section-title">היסטוריית החלטות</div>
      ${cur.decisions.length ? `<div class="card tight">${cur.decisions.map(d => `<div class="list-row"><div class="body"><div class="t">${esc(d.reviewer_name)} (${esc(data.roles[d.reviewer_role] || d.reviewer_role)}) ${DEC[d.decision]}</div><div class="m">${esc(d.created_at.slice(0, 10))} · גרסה ${esc(d.hash.slice(0, 8))}${d.hash !== cur.hash ? ' (קודמת)' : ''}${d.notes ? ` · ${esc(d.notes)}` : ''}</div></div></div>`).join('')}</div>` : '<div class="tiny muted">עוד לא נסקר.</div>'}`;
  }
  async function decide(decision) {
    const notes = ((document.getElementById('rv-notes') || {}).value || '').trim();
    try { await Api.call('review/decide', { method: 'POST', body: { key: cur.key, hash: cur.hash, decision, notes } }); U().toast('נרשם'); data = null; await open(cur.key); } catch (e) { U().fail(e); }
  }
  function setFilter(k) { filter = k; U().render(); }
  /* מנהלת: הוספת סוקרת ובדיקת זכאות ליכולות (לפי מזהה משתמשת; קודי סיבה בלבד) */
  let capRes = null;
  function adminTools() {
    return `<div class="section-title">סוקרות מוסמכות</div><div class="card">
      <div class="tiny muted">הוספת סוקרת לפי מזהה המשתמשת שלה (אחרי שנכנסה פעם אחת). התפקיד קובע אילו פריטים היא יכולה לאשר. פרטי ההסמכה לא מאומתים אוטומטית — יש לבדוק אותם ידנית.</div>
      <input id="rv-uid" class="input mt" placeholder="מזהה משתמשת"><input id="rv-name" class="input mt" placeholder="שם מלא"><input id="rv-cred" class="input mt" placeholder="מספר רישיון / הסמכה">
      <select id="rv-role" class="input mt"><option value="dietitian">דיאטנית קלינית</option><option value="clinician">רופא/ה</option><option value="mental_health">בריאות הנפש</option><option value="legal">עו״ד פרטיות</option><option value="security">אבטחה</option></select>
      <div class="btn-row mt"><button class="btn primary" onclick="MilaReview.addReviewer()">הוספה</button><button class="btn soft" onclick="App.go('review')">למרכז הסקירה</button></div></div>
      <div class="section-title">למה יכולת לא זמינה למשתמשת</div><div class="card"><div class="tiny muted">מציג רק קודי סיבה ("אמצעי זהירות פעיל"), בלי פירוט ובלי תוכן.</div>
      <div class="input-row co-row mt"><input id="rv-cap-uid" class="input" placeholder="מזהה משתמשת"><button class="btn soft" onclick="MilaReview.capCheck()">בדיקה</button></div>
      ${capRes ? `<div class="co-tbl mt"><table><thead><tr><th>יכולת</th><th>זמינה</th><th>למה לא</th></tr></thead><tbody>${capRes.capabilities.map(c => `<tr><td>${esc(c.name)}</td><td>${c.allowed ? 'כן' : 'לא'}</td><td>${esc(c.reasons.map(r => r.label).join(', '))}</td></tr>`).join('')}</tbody></table></div>` : ''}</div>`;
  }
  const v = (id) => ((document.getElementById(id) || {}).value || '').trim();
  async function addReviewer() { try { await Api.call('admin/reviewerAdd', { method: 'POST', body: { userId: v('rv-uid'), name: v('rv-name'), credentials: v('rv-cred'), role: v('rv-role') } }); U().toast('נוספה'); } catch (e) { U().fail(e); } }
  async function capCheck() { try { capRes = await Api.call('admin/capabilityCheck', { method: 'POST', body: { userId: v('rv-cap-uid') } }); U().render(); } catch (e) { U().fail(e); } }
  function register() { App.ui.SCREENS.review = screenList; App.ui.SCREENS.reviewItem = screenItem; }
  register();
  return { open, decide, filter: setFilter, adminTools, addReviewer, capCheck };
})();
