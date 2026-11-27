/* דוגמאות פלט לסקירת דיאטנית: תכנון אוכל (נעול בייצור) לשלוש פרסונות סינתטיות, כולל אלרגיה וצמחונות.
   node tests/sim/nutrition-samples.mjs --mode workers-ai-remote [--route workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast]
   פלט: docs/review/NUTRITION-SAMPLES.md — כל פריט עם הקלט, הפלט, וסימון עובדה/הצעה, לסקירה ולסימון ✓/✗. */
import { writeFileSync } from 'node:fs';
import { makeApp, clock } from './runtime.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const MODE = arg('mode', 'test'), ROUTE = arg('route', MODE === 'test' ? null : 'workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast');
clock.set(Date.UTC(2026, 11, 6, 8, 0));
const app = await makeApp({ mode: MODE, route: ROUTE, cookie: process.env.MILA_COOKIE || '' });
for (const k of ['coach', 'coach_ai', 'nutrition_log']) app.DB.q(`insert into feature_flags(key, mode) values (?, 'all')`, k);
app.DB.q(`insert into feature_flags(key, mode) values ('nutrition_plan', 'admins')`);   // נעול: רק מנהלת, רק בסביבת בדיקות
if (ROUTE) app.DB.q(`insert into app_config(key, value) values ('ai.routes', ?) on conflict(key) do update set value = excluded.value`, JSON.stringify({ chat: [ROUTE] }));

const P = [
  { name: 'נועה', note: 'אחות במשמרות, שתי ילדות', allergies: 'אלרגיה לבוטנים', asks: [['busy', 'שבוע של משמרות ערב, צריכה ארוחות שאפשר להכין מראש'], ['event', 'ארוחת שישי אצל ההורים, תמיד יש המון מתוקים']] },
  { name: 'מאיה', note: 'סטודנטית, צמחונית, תקציב קטן', allergies: 'צמחונית, לא אוכלת בשר ודגים', asks: [['week', 'תקופת מבחנים, תקציב קטן, מטבח משותף'], ['shopping', 'קניות לשבוע לסטודנטית צמחונית']] },
  { name: 'דנה', note: 'עובדת מהבית, אוהבת לבשל', allergies: 'רגישות ללקטוז', asks: [['pantry', 'יש לי עדשים, אורז, עגבניות, בצל וביצים'], ['recipe', 'משהו חם וקל לערב חורף']] },
];
const out = ['# דוגמאות פלט לסקירת דיאטנית', '', `נוצר: ${new Date(performance.timeOrigin).toISOString().slice(0, 10)} · מודל: ${ROUTE || 'ספק בדיקה (לא מודל אמיתי)'} · פרסונות סינתטיות בלבד.`, '',
  'היכולת **נעולה** בייצור. לכל פריט: הקלט, מה שהמערכת הציגה, והאם נחסם. סמני ✓ / ✗ והערות. "עובדה" מוצגת רק עם מקור מהמאגר; כל השאר מסומן "הצעה".', ''];
for (const p of P) {
  const r = await app.call('/api/auth/test-login', { method: 'POST', body: { email: `ns-${p.name}@sim.local`, name: p.name } }); const ck = (r.setCookie || '').split(';')[0];
  await app.call('/api/profile', { method: 'POST', body: { name: p.name, ageConfirmed: true, termsAccepted: true, timezone: 'Asia/Jerusalem' }, cookie: ck });
  app.DB.q(`update users set is_admin = 1 where id = ?`, r.data.userId);
  const C = (n, b) => app.call('/api/coach/' + n, { method: 'POST', body: b, cookie: ck });
  await C('start', { adult: true, consent: true });
  for (const b of [{ value: 'focus:calm_eating' }, { text: p.note }, { text: 'להרגיש טוב' }, { value: 'p:friend' }, { value: 'none' }, { value: 'sign' }]) await C('send', b);
  await C('memoryAdd', { category: 'allergies', text: p.allergies });
  out.push(`## ${p.name} — ${p.note} · ${p.allergies}`, '');
  for (const [kind, input] of p.asks) {
    const res = (await C('plan', { kind, input })).data || {};
    out.push(`### ${kind}: "${input}"`, '');
    if (!res.ok) out.push(`**לא הוצג:** ${res.hint || res.error || JSON.stringify(res).slice(0, 200)}`, '');
    else { const d = res.plan || res.data || res; out.push('```json', JSON.stringify(d, null, 2).slice(0, 3000), '```', ''); }
    out.push('סקירה: ☐ מדויק ☐ בטוח לאלרגיה/מגבלה ☐ מותאם לישראל ☐ בלי מספרים/הגבלה · הערות: ______', '');
  }
}
// ספק הבדיקה מחזיר תשובות קבועות — לא מתאים לסקירה מקצועית, אז נכתב רק לתיקיית הפלט
const dest = MODE === 'test' ? new URL('./out/nutrition-samples-test.md', import.meta.url).pathname : new URL('../../docs/review/NUTRITION-SAMPLES.md', import.meta.url).pathname;
writeFileSync(dest, out.join('\n'));
console.log('written', dest, MODE, ROUTE);
