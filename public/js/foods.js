/* ============================================================
   מילה — מאגר המזון (foods.js)
   - חיפוש מזון תוך כדי הקלדה (צמרת, Open Food Facts, USDA), מסך מזון עם כמות ויחידה וטבלת רכיבים.
   - ברקוד: הקלדה, או סריקה במצלמה כשהדפדפן תומך (BarcodeDetector).
   - קרדיטים למקורות: במסך המזון, במסך "מקורות המידע התזונתי" ובהגדרות.
   הכול נאכף בשרת (היכולת nutrition_estimates). ערך חסר מוצג כ"אין נתון", לא כאפס.
   ============================================================ */
const MilaFoods = (() => {
  'use strict';
  const U = () => App.ui;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const call = (name, body) => Api.call('coach/' + name, { method: 'POST', body: body || {} });
  const ROWS = [['kcal', 'קלוריות', ''], ['protein_g', 'חלבון', 'גרם'], ['fat_g', 'שומן', 'גרם'], ['sat_fat_g', 'מתוכו שומן רווי', 'גרם', true], ['carbs_g', 'פחמימות', 'גרם'], ['sugar_g', 'מתוכן סוכרים', 'גרם', true], ['fiber_g', 'סיבים תזונתיים', 'גרם'], ['sodium_mg', 'נתרן', 'מ"ג']];
  const SRC = { tzameret: 'צמרת', off: 'Open Food Facts', usda: 'USDA' };
  const n1 = (v) => v === null || v === undefined ? null : (Math.round(v * 10) / 10).toLocaleString('he-IL');
  let q = '', results = null, timer = null, seq = 0, item = null, calc = null, calcTimer = null, stream = null;

  /* ---------- חיפוש ---------- */
  function screenSearch() {
    const top = U().topbar({ title: 'חיפוש מזון', subtitle: 'ערכים תזונתיים לפי כמות', end: `<button class="icon-btn" aria-label="ברקוד" onclick="MilaFoods.barcodeSheet()">${icon('barcode', 22)}</button>` });
    setTimeout(() => { const el = document.getElementById('fd-q'); if (el && !el.value && q) el.value = q; if (el && document.activeElement !== el && !q) el.focus(); }, 0);
    return `${top}
      <div class="fd-search"><span class="fd-search-ic">${icon('search', 18)}</span><input id="fd-q" class="input" type="search" inputmode="search" autocomplete="off" enterkeyhint="search" maxlength="60" placeholder="למשל: חומוס, לחם מלא, יוגורט" value="${esc(q)}" oninput="MilaFoods.type(this.value)" aria-label="חיפוש מזון" aria-controls="fd-results"></div>
      <div id="fd-results" aria-live="polite">${resultsHtml()}</div>
      <button class="list-row clickable fd-credits-row" onclick="App.ui.go('foodCredits')"><span class="tile sm gray">${icon('info', 16)}</span><div class="body"><div class="m">מקורות: צמרת (משרד הבריאות), Open Food Facts, USDA FoodData Central</div></div>${icon('chev', 16)}</button>`;
  }
  function resultsHtml() {
    if (!q.trim()) return `<div class="tiny muted mt">אפשר לחפש בעברית או באנגלית. הערכים הם ל־100 גרם, ובמסך המזון בוחרים כמות.</div>`;
    if (!results) return `<div class="tiny muted mt">מחפשת…</div>`;
    if (results.error) return `<div class="small mt">${esc(results.error)}</div>`;
    if (!results.items.length) return `<div class="small mt">לא מצאתי "${esc(q)}". אפשר לנסות מילה אחרת, או לסרוק ברקוד.</div>`;
    return `<div class="card tight mt">${results.items.map(r => `<button class="list-row clickable fd-row" onclick="MilaFoods.open(${r.id})"><div class="body"><div class="t">${esc(r.name)}</div><div class="m">${[r.brand, r.nameEn].filter(Boolean).map(esc).join(' · ')}</div></div><div class="fd-row-end"><div class="small">${r.kcal === null ? 'אין נתון' : `${n1(r.kcal)} קל׳`}</div><div class="tiny muted">${SRC[r.source]}</div></div></button>`).join('')}</div>
      <div class="tiny muted mt">קלוריות ל־100 גרם. ההתאמות מצמרת מופיעות קודם.</div>`;
  }
  function type(v) {
    q = String(v || ''); clearTimeout(timer);
    if (!q.trim()) { results = null; paint(); return; }
    results = results && !results.error ? results : null;
    timer = setTimeout(async () => {
      const my = ++seq;
      try { const r = await call('foodSearch', { q, limit: 25 }); if (my !== seq) return; results = r; }
      catch (e) { if (my !== seq) return; results = { error: e.userMessage || 'החיפוש לא זמין כרגע' }; }
      paint();
    }, 250);
  }
  const paint = () => { const el = document.getElementById('fd-results'); if (el) el.innerHTML = resultsHtml(); };

  /* ---------- מסך מזון ---------- */
  function open(id) { item = { id, loading: true }; calc = null; U().go('foodItem', { id }); }
  function screenItem({ id } = {}) {
    if (!item || item.id !== id) item = { id, loading: true };
    if (item.loading && !item.started) {
      item.started = true;
      call('foodGet', { id }).then(r => { item = { id, food: r.food, amount: 100, unit: r.food.units[0].unit_name }; recalc(true); U().render(); })
        .catch(e => { item = { id, error: e.userMessage || 'לא הצלחתי לטעון את המזון' }; U().render(); });
    }
    const f = item.food;
    const top = U().topbar({ title: f ? f.name : 'מזון', subtitle: f ? [f.brand, f.nameHe && f.nameEn ? f.nameEn : null].filter(Boolean).join(' · ') : '' });
    if (item.error) return `${top}${U().emptyState({ title: esc(item.error) })}`;
    if (!f) return `${top}<div class="empty"><div class="muted small">טוען…</div></div>`;
    const unitOpts = f.units.map(u => `<option value="${esc(u.unit_name)}" ${u.unit_name === item.unit ? 'selected' : ''}>${esc(u.unit_name)}${u.grams !== 1 ? ` (${n1(u.grams)} ${f.base})` : ''}</option>`).join('');
    return `${top}
      <div class="card">
        <div class="fd-amount">
          <div class="field"><label for="fd-amt">כמות</label><input id="fd-amt" class="input" type="number" inputmode="decimal" min="0" step="any" value="${esc(item.amount)}" oninput="MilaFoods.amount(this.value)"></div>
          <div class="field"><label for="fd-unit">יחידה</label><select id="fd-unit" class="input" onchange="MilaFoods.unit(this.value)">${unitOpts}</select></div>
        </div>
        <div id="fd-table">${tableHtml()}</div>
      </div>
      ${attributionHtml(f)}`;
  }
  function tableHtml() {
    const f = item && item.food; if (!f) return '';
    const c = calc && !calc.error ? calc : null;
    const head = c ? `${n1(c.amount)} ${esc(c.unit)}${c.unit !== f.base ? ` · ${n1(c.grams)} ${f.base}` : ''}` : 'הכמות שבחרת';
    return `<table class="nut-table"><caption class="sr-only">ערכים תזונתיים</caption>
      <thead><tr><th scope="col">רכיב</th><th scope="col">${head}</th><th scope="col">ל־100 ${f.base}</th></tr></thead>
      <tbody>${ROWS.map(([k, l, u, sub]) => `<tr class="${sub ? 'sub' : ''}"><th scope="row">${l}</th><td>${val(c ? c.values[k] : undefined, u, !!c)}</td><td>${val(f.values[k], u, true)}</td></tr>`).join('')}</tbody></table>
      ${calc && calc.error ? `<div class="small mt">${esc(calc.error)}</div>` : ''}
      ${ROWS.some(([k]) => f.values[k] === null) ? `<div class="tiny muted mt">"אין נתון": המקור לא מדד את הרכיב הזה. לא השלמנו ולא הערכנו.</div>` : ''}`;
  }
  const val = (v, u, ready) => !ready ? '…' : v === null || v === undefined ? '<span class="muted">אין נתון</span>' : `${n1(v)}${u ? ` <span class="muted tiny">${u}</span>` : ''}`;
  function attributionHtml(f) {
    const a = f.attribution || {};
    if (f.source === 'off') return `<div class="fd-attrib tiny muted"><div dir="ltr" style="text-align:left">Contains data from <a href="${esc(a.url)}" target="_blank" rel="noopener">Open Food Facts</a>, available under the <a href="${esc(a.license)}" target="_blank" rel="noopener">Open Database License</a>.</div><div class="mt">${a.productUrl ? `<a href="${esc(a.productUrl)}" target="_blank" rel="noopener">המוצר באתר Open Food Facts</a>. ` : ''}המידע נכתב בידי מתנדבים ועשוי להיות לא מדויק; כדאי להשוות לתווית על האריזה.</div></div>`;
    return `<div class="fd-attrib tiny muted">מקור: <a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)}</a>${f.source === 'usda' ? ' (נחלת הכלל)' : ''}. <a href="#" onclick="event.preventDefault(); App.ui.go('foodCredits')">על מקורות המידע</a></div>`;
  }
  function amount(v) { item.amount = v; recalc(); }
  function unit(v) { item.unit = v; recalc(true); }
  function recalc(now) {
    clearTimeout(calcTimer);
    const run = async () => {
      const a = Number(item.amount);
      if (!(a > 0)) { calc = { error: 'כמה? אפשר להקליד מספר גדול מאפס' }; paintTable(); return; }
      try { calc = await call('foodCalc', { id: item.id, amount: a, unit: item.unit }); } catch (e) { calc = { error: e.userMessage || 'לא הצלחתי לחשב' }; }
      paintTable();
    };
    now ? run() : (calcTimer = setTimeout(run, 250));
  }
  const paintTable = () => { const el = document.getElementById('fd-table'); if (el) el.innerHTML = tableHtml(); };

  /* ---------- ברקוד ---------- */
  function barcodeSheet() {
    const cam = 'BarcodeDetector' in window && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
    U().sheet(`<div class="sheet-title">ברקוד</div><div class="sheet-sub">הספרות שמתחת לפסים, בדרך כלל 13</div>
      <div class="input-row mt"><input id="fd-code" class="input ltr" inputmode="numeric" pattern="[0-9]*" maxlength="14" autocomplete="off" placeholder="7290000000000" onkeydown="if(event.key==='Enter')MilaFoods.lookup()"><button class="btn primary" onclick="MilaFoods.lookup()">לבדוק</button></div>
      ${cam ? `<button class="btn soft mt" style="width:100%" onclick="MilaFoods.scan()">${icon('camera', 18)} לסרוק במצלמה</button><div id="fd-cam" class="fd-cam"></div>` : ''}
      <div id="fd-code-msg" class="small mt" aria-live="polite"></div>`);
    setTimeout(() => { const el = document.getElementById('fd-code'); if (el) el.focus(); }, 50);
  }
  async function lookup(code) {
    const c = String(code || (document.getElementById('fd-code') || {}).value || '').replace(/\D/g, '');
    const msg = document.getElementById('fd-code-msg'); if (msg) msg.textContent = 'בודקת…';
    try {
      const r = await call('foodBarcode', { code: c });
      if (!r.food) { if (msg) msg.textContent = 'לא מצאתי את הברקוד הזה. אפשר לחפש את המוצר בשם.'; return; }
      stopCam(); U().closeSheet(); item = { id: r.food.id, food: r.food, amount: 100, unit: r.food.units[0].unit_name }; calc = null; U().go('foodItem', { id: r.food.id }); recalc(true);
    } catch (e) { if (msg) msg.textContent = e.userMessage || 'לא הצלחתי לבדוק כרגע'; }
  }
  async function scan() {
    const box = document.getElementById('fd-cam'); if (!box) return;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      box.innerHTML = '<video playsinline muted autoplay></video>'; const v = box.querySelector('video'); v.srcObject = stream; await v.play();
      const det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
      const tick = async () => {
        if (!stream) return;
        if (!document.getElementById('fd-cam') || !document.querySelector('#sheet.open')) return stopCam();   // הגיליון נסגר: המצלמה נכבית
        try { const codes = await det.detect(v); if (codes.length) { const c = codes[0].rawValue; const inp = document.getElementById('fd-code'); if (inp) inp.value = c; stopCam(); return lookup(c); } } catch { /* מסגרת לא מוכנה */ }
        setTimeout(tick, 250);
      };
      tick();
    } catch { box.innerHTML = '<div class="small">אין גישה למצלמה. אפשר להקליד את הספרות.</div>'; }
  }
  function stopCam() { if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } const box = document.getElementById('fd-cam'); if (box) box.innerHTML = ''; }

  /* ---------- מקורות המידע ---------- */
  function screenCredits() {
    const top = U().topbar({ title: 'מקורות המידע התזונתי' });
    return `${top}
      <div class="card"><div class="t bold">צמרת: המאגר הלאומי לנתוני תזונה</div><div class="small mt">משרד הבריאות. מאגר הנתונים התזונתי הישראלי: כ־4,600 מזונות ומתכונים, עם ערכים ל־100 גרם ויחידות מידה. פורסם באתר המידע הממשלתי.</div><a class="small" href="https://data.gov.il/he/datasets/ministry-health/nutrition-database" target="_blank" rel="noopener">המאגר ב־data.gov.il</a></div>
      <div class="card"><div class="t bold">Open Food Facts</div><div class="small mt" dir="ltr" style="text-align:left">Contains data from <a href="https://world.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a>, available under the <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">Open Database License</a>.</div><div class="small mt">מוצרים ארוזים לפי ברקוד. מאגר פתוח שמתנדבים כותבים, ולכן כדאי להשוות לתווית.</div><div class="small"><a href="https://world.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">Open Database License (ODbL)</a></div></div>
      <div class="card"><div class="t bold">USDA FoodData Central</div><div class="small mt" dir="ltr" style="text-align:left">U.S. Department of Agriculture, Agricultural Research Service. FoodData Central. Foundation Foods and SR Legacy. Public domain (CC0).</div><div class="small mt">גיבוי רחב, באנגלית בלבד.</div><a class="small" href="https://fdc.nal.usda.gov/" target="_blank" rel="noopener">fdc.nal.usda.gov</a></div>
      <div class="tiny muted mt">הערכים הם מידע כללי מהמקורות האלה ולא המלצה אישית. כשחסר ערך במקור, מופיע "אין נתון".</div>`;
  }

  function register() { const S = App.ui.SCREENS; S.foods = screenSearch; S.foodItem = screenItem; S.foodCredits = screenCredits; }
  register();
  return { type, open, amount, unit, barcodeSheet, lookup, scan, stopCam };
})();
