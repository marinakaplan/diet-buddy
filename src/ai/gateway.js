/* AI Model Gateway — שכבה אחת לכל קריאה למודל, בלי תלות בספק.
   complete(env, { task, system, messages, maxTokens, userId, perUser, image, json, external })
     → { ok, text, json, model, route, usage, fallback } או { ok:false, reason }.
   - ניתוב לכל משימה (chat / weekly / group / vision / extract): רשימת מודלים לפי סדר, מתוך app_config (ai.routes) או ברירת מחדל.
   - נפילה למודל הבא כשמודל נכשל, מסרב או חוזר בלי JSON תקין. מפסק זרם: מודל שנכשל 4 פעמים ב-10 דקות בלי הצלחה — מדלגות עליו.
   - ספק חיצוני (OpenAI / Anthropic / Google) רק אם הקורא מאשר (external=true: דגל ai_external + הסכמת המשתמשת) ויש מפתח.
   - תקרות: Neurons ביום (Workers AI, מתחת להקצאה החינמית), דולרים ביום (ספקים חיצוניים), וקריאות ביום לכל משתמשת.
   - כל ניסיון נרשם ב-ai_calls (זמן, הצלחה, JSON תקין, נפילה, טוקנים) — בלי תוכן. מתג חירום: הדגל ai_kill. */
import { aiKilled } from '../flags.js';
import { localDate, uid } from '../util.js';
import { call, available, parseRoute } from './providers.js';
import { costOf, optionsOf } from './pricing.js';
import { redact } from './providers.js';
import { sha256hex } from '../util.js';

export const DEFAULT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const DEFAULT_ROUTES = {
  chat: [`workers-ai:${DEFAULT_MODEL}`, 'workers-ai:@cf/meta/llama-4-scout-17b-16e-instruct'],
  weekly: [`workers-ai:${DEFAULT_MODEL}`],
  group: [`workers-ai:${DEFAULT_MODEL}`],
  extract: [`workers-ai:${DEFAULT_MODEL}`],
  vision: ['workers-ai:@cf/meta/llama-4-scout-17b-16e-instruct', 'workers-ai:@cf/meta/llama-3.2-11b-vision-instruct'],
};
export const DAILY_NEURONS_DEFAULT = 8000;   // ההקצאה החינמית: 10,000 ביום
export const DAILY_USD_DEFAULT = 2;          // ספקים חיצוניים: תקרה יומית למערכת
const day = () => localDate('UTC');

export function estimateNeurons(model, inTok, outTok) { return costOf(model.includes(':') ? model : `workers-ai:${model}`, inTok, outTok).neurons || (inTok * 60000 + outTok * 260000) / 1e6; }
export function modelOf(env) { return env.AI_PROVIDER === 'test' && env.APP_ENV !== 'production' ? 'test' : String(env.AI_MODEL || DEFAULT_MODEL); }

export async function routesFor(env, task) {
  if (!env.__routes) {
    let cfg = {}; try { const r = await env.DB.prepare(`select value from app_config where key = 'ai.routes'`).first(); cfg = r ? JSON.parse(r.value) : {}; } catch { cfg = {}; }
    let off = []; try { const r = await env.DB.prepare(`select value from app_config where key = 'ai.disabled_providers'`).first(); off = r ? JSON.parse(r.value) : []; } catch { off = []; }
    env.__disabledProviders = new Set(off);
    env.__routes = { ...DEFAULT_ROUTES, ...(env.AI_MODEL ? { chat: [`workers-ai:${env.AI_MODEL}`, ...DEFAULT_ROUTES.chat] } : {}), ...cfg };
  }
  return (env.__routes[task] || env.__routes.chat).filter(r => !env.__disabledProviders.has(parseRoute(r).provider));
}
async function bump(env, model, f) {
  try {
    await env.DB.prepare(`insert into ai_usage(day, model, calls, in_tokens, out_tokens, errors, blocked) values (?,?,?,?,?,?,?)
      on conflict(day, model) do update set calls = calls + excluded.calls, in_tokens = in_tokens + excluded.in_tokens, out_tokens = out_tokens + excluded.out_tokens, errors = errors + excluded.errors, blocked = blocked + excluded.blocked`)
      .bind(day(), model, f.calls || 0, f.in || 0, f.out || 0, f.errors || 0, f.blocked || 0).run();
  } catch (e) { console.warn('ai usage', e.message); }
}
async function logCall(env, row) {
  try {
    await env.DB.prepare(`insert into ai_calls(id, day, task, provider, model, latency_ms, ok, json_ok, fallback, safety, in_tokens, out_tokens, error, user_hash) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(uid(), day(), row.task, row.provider, row.model, row.latency || null, row.ok ? 1 : 0, row.jsonOk ? 1 : 0, row.fallback || 0, row.safety || null, row.in || 0, row.out || 0, row.error || null, row.userHash || null).run();
  } catch (e) { /* לפני מיגרציה 0012 */ }
}
/* שימוש היום: Neurons (Workers AI), דולרים (חיצוני), וקריאות של המשתמשת */
export async function budget(env, userId, perUser) {
  const rows = (await env.DB.prepare(`select model, in_tokens, out_tokens from ai_usage where day = ?`).bind(day()).all()).results || [];
  let neurons = 0, usd = 0;
  for (const r of rows) { const route = r.model.includes(':') ? r.model : `workers-ai:${r.model}`; const c = costOf(route, r.in_tokens, r.out_tokens); if (route.startsWith('workers-ai:')) neurons += c.neurons || estimateNeurons(r.model, r.in_tokens, r.out_tokens); else usd += c.usd; }
  const cap = Number(env.AI_DAILY_NEURONS || DAILY_NEURONS_DEFAULT); const usdCap = Number(env.AI_DAILY_USD || DAILY_USD_DEFAULT);
  const mine = userId ? ((await env.DB.prepare(`select calls from ai_user_usage where day = ? and user_id = ?`).bind(day(), userId).first()) || {}).calls || 0 : 0;
  return { model: modelOf(env), neuronsUsed: Math.round(neurons), neuronsCap: cap, usdUsed: Math.round(usd * 1000) / 1000, usdCap, systemOk: neurons < cap, externalOk: usd < usdCap, userCalls: mine, userCap: perUser, userOk: mine < perUser };
}
/* מפסק זרם */
async function tripped(env, route) {
  try {
    const { provider, model } = parseRoute(route);
    const r = await env.DB.prepare(`select sum(case when ok = 0 then 1 else 0 end) as bad, sum(ok) as good from ai_calls where provider = ? and model = ? and created_at > ?`).bind(provider, model, new Date(Date.now() - 600000).toISOString()).first();
    return r && r.bad >= 4 && !r.good;
  } catch { return false; }
}

export async function complete(env, { task = 'chat', system, messages, maxTokens = 500, userId = null, perUser = 0, image = null, json = true, schema = null, external = false, routes = null, noFallback = false }) {
  if (await aiKilled(env)) { await bump(env, modelOf(env), { blocked: 1 }); return { ok: false, reason: 'killed' }; }
  if (env.AI_PROVIDER === 'test' && env.APP_ENV !== 'production') return testProvider(env, { task, system, messages, userId });
  const b = await budget(env, userId, perUser);
  if (userId && !b.userOk) { await bump(env, modelOf(env), { blocked: 1 }); return { ok: false, reason: 'user_cap' }; }
  const list = (routes || await routesFor(env, task)).filter(r => available(env, r) && (r.startsWith('workers-ai:') ? b.systemOk : external && b.externalOk));
  if (!list.length) return { ok: false, reason: b.systemOk ? 'no_provider' : 'system_cap' };
  if (userId) await env.DB.prepare(`insert into ai_user_usage(day, user_id, calls) values (?,?,1) on conflict(day, user_id) do update set calls = calls + 1`).bind(day(), userId).run();
  let i = 0;
  for (const route of list) {
    if (list.length > 1 && await tripped(env, route)) { i++; continue; }
    const { provider, model } = parseRoute(route);
    try {
      // מודל חושב מקבל תקציב פלט מתאים (לא 600 שרירותי) ומאמץ נמוך בשיחה; מסלול יכול לעקוף דרך app_config
      const o = { ...optionsOf(route), ...((env.__routeOpts || {})[route] || {}) };
      const budgetOut = o.reasoning ? Math.max(maxTokens, o.maxOut || 4000) : maxTokens;
      const args = { noFallback, system, messages, maxTokens: budgetOut, image, json, schema: o.native === 'json_schema' || /workers-ai:.*(scout|mistral)/.test(route) ? schema : null, effort: o.reasoning ? (o.effort || 'low') : null, env, timeoutMs: image ? 60000 : o.reasoning ? 60000 : 25000 };
      // סימולטור בלבד: קריאה לספק דרך נקודת הבדיקה של סביבת הבדיקות (המפתח נשאר ב-Cloudflare). פונקציה לא יכולה להגיע מהגדרות, ובייצור זה חסום.
      const r = typeof env.__remoteCall === 'function' && env.APP_ENV !== 'production' && !route.startsWith('workers-ai:') ? await env.__remoteCall(route, args) : await call(route, args);
      const parsed = json ? parseJson(r.text) : null;
      const okJson = !json || (parsed && typeof parsed === 'object');
      await bump(env, route.startsWith('workers-ai:') ? model : route, { calls: 1, in: r.usage.in || Math.ceil(system.length / 3), out: r.usage.out || Math.ceil(r.text.length / 3) });
      await logCall(env, { task, provider, model, latency: r.latency, ok: !r.refusal && okJson, jsonOk: okJson, fallback: i, in: r.usage.in, out: r.usage.out, error: r.refusal ? 'refusal' : okJson ? null : 'bad_json', userHash: userId ? (await sha256hex('u:' + userId)).slice(0, 16) : null });
      if (r.refusal || !okJson) { i++; continue; }
      return { ok: true, text: r.text, json: parsed, model, servedModel: r.servedModel || model, route, usage: r.usage, latency: r.latency, fallback: i };
    } catch (e) {
      await bump(env, route.startsWith('workers-ai:') ? model : route, { calls: 1, errors: 1 });
      await logCall(env, { task, provider, model, ok: false, fallback: i, error: redact(String(e.code || e.message || e)).slice(0, 60) });
      console.warn('ai call failed', route, redact(String(e && e.message || e)).slice(0, 160));
      i++;
    }
  }
  return { ok: false, reason: 'error' };
}

/* ספק בדיקה (לא בייצור): תשובות קבועות שמאפשרות לבדוק את כל הצינור בלי מודל אמיתי */
async function testProvider(env, { task, messages, userId }) {
  const last = String((messages[messages.length - 1] || {}).content || '');
  let out;
  if (task === 'weekly') out = { learned: [{ text: 'בדיקה: יש לך דפוס בערבים', facts: ['f1'] }], patterns: [{ text: 'בדיקה: דפוס', facts: ['f1', 'nope'] }], helped: [], didnt: [], change: [], focus: { text: 'בדיקה: להתמקד בבוקר', facts: ['f1'] } };
  else if (task === 'vision') out = { items: ['ביצים', 'רוטב עגבניות', 'לחם'], meal: 'lunch', confidence: 'medium' };
  else if (task === 'week') { const d = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }); out = { days: [{ date: d(0), title: 'שקשוקה עם לחם וסלט', note: 'מהיר ואהוב בבית', prep: null, flex: false }, { date: d(1), title: 'עוף בתנור עם בטטה', note: null, prep: 'להוציא עוף מהמקפיא', flex: false }, { date: d(2), title: 'פסטה ברוטב שומשום וטחינה', note: null, prep: null, flex: false }, { date: d(3), title: 'מרק עדשים ולחם מלא', note: null, prep: 'להשרות עדשים', flex: false }, { date: d(4), title: 'דג בתנור עם אורז', note: null, prep: null, flex: false }, { date: d(5), title: 'ארוחת שישי משפחתית', note: null, prep: null, flex: false }, { date: d(6), title: 'פיצה ביתית', note: null, prep: null, flex: false }], batch: ['אורז לשלושה ימים', 'לחם דיאטטי'], shopping: [{ name: 'בטטה', cat: 'produce' }, { name: 'עגבניות', cat: 'produce' }, { name: 'טחינה גולמית', cat: 'dry' }, { name: 'ביצים', cat: 'dairy' }, { name: 'אורז', cat: 'dry' }, { name: 'יוגורט 3% 200 גרם', cat: 'dairy' }] }; }
  else if (task === 'receipt') out = /מצרכים/.test(JSON.stringify(messages)) ? { kind: 'list', date: null, items: [{ name: 'שמן זית', cat: 'dry', staple: true }] } : { kind: 'receipt', date: null, items: [{ name: 'עגבניות שרי', cat: 'produce', staple: false }, { name: 'עגבניה', cat: 'produce', staple: false }, { name: 'אורז', cat: 'dry', staple: true }, { name: 'קוקה קולה דיאט', cat: 'drinks', staple: false }, { name: 'משלשל', cat: 'other', staple: false }, { name: 'חלב 3%', cat: 'dairy', staple: false }] };
  else if (task === 'week_swap') out = { title: 'חביתה עם ירקות', note: 'קל להכין', prep: null };
  else if (task === 'estimate' && /בדוי/.test(last)) { const it = (name, amount, unit) => ({ name, sure: true, query: name, query_en: '', amount, unit }); out = { items: /רכיבים שהיא אישרה/.test(last) ? [it('פלפלון בדוי', null, null)] : [it('זרדונית בדויה', null, null), it('פלפלון בדוי', 1, 'פרוסה'), it('מרסס בדוי', null, null), ...(/2 כפות שקדונה/.test(last) ? [it('שקדונה בדויה', 2, 'כף')] : [])], kcal_low: 400, kcal_high: 480, confidence: 'medium' }; }
  else if (task === 'estimate') { const amt = /2 כפות טחינה/.test(last); out = { items: [{ name: 'שקשוקה', sure: true, query: 'שקשוקה', query_en: 'shakshuka', amount: null, unit: null }, { name: 'לחם', sure: true, query: 'לחם', query_en: 'bread', amount: 1, unit: 'פרוסה' }, { name: 'שמן זית', sure: false, query: 'שמן זית', query_en: 'olive oil', amount: null, unit: null }, { name: 'מזון דיאטטי', sure: false, query: '', query_en: '', amount: null, unit: null }, ...(amt ? [{ name: 'טחינה', sure: true, query: 'טחינה', query_en: 'tahini', amount: 2, unit: 'כף' }] : [])], kcal_low: 452, kcal_high: 470, confidence: 'medium' }; }
  else if (task === 'food_match') { let j = {}; try { j = JSON.parse(last); } catch { j = {}; } out = { matches: (j.items || []).map(x => { const c = (x.candidates || [])[0]; const [a, ...u] = String(x.said || '').split(' '); const unit = u.join(' '); return { i: x.i, food_id: c ? c.id : null, amount: c && x.said && c.units.includes(unit) ? Number(a) : null, unit: c && x.said && c.units.includes(unit) ? unit : null }; }) }; }
  else if (task === 'food') out = { summary: 'בדיקה: את אוכלת שלוש ארוחות ביום, הבוקר קצר והערב משפחתי.', usual: [{ slot: 'breakfast', text: 'בבוקר בדרך כלל פרוסה עם גבינה', meals: ['m1', 'm2'] }, { slot: 'dinner', text: 'חסר מזהה', meals: ['m99'] }],
    patterns: [{ text: 'לארוחת הערב את מגיעה רעבה מאוד', kind: 'observed', meals: ['m3', 'm4', 'm5'] }, { text: 'בדיקה: 1800 קלוריות ביום', kind: 'observed', meals: ['m1', 'm2', 'm3'] }, { text: 'דפוס עם שתי ארוחות בלבד', kind: 'observed', meals: ['m1', 'm2'] }],
    strengths: [{ text: 'יש ירק כמעט בכל צהריים', meals: ['m2', 'm4'] }], question: 'מה הכי מקשה עלייך בבוקר?',
    suggestion: { text: 'להוסיף ביצה קשה או גבינה לפרוסה של הבוקר', why: 'בבוקר את אוכלת פרוסה, ובימים האלה את מגיעה רעבה מאוד לצהריים', slot: 'breakfast', kind: 'add', meals: ['m1', 'm2'] } };
  else if (task === 'group') out = { reply: 'בדיקה: אני כאן בשביל כולכן', suggest: /אתגר|הרגל/.test(last) ? { libraryId: 'move_walk_30', why: 'בדיקה' } : null };
  else if (task === 'extract') out = { facts: /משמרות/.test(last) ? [{ domain: 'work', text: 'עובדת במשמרות', certainty: 'confirmed' }] : [] };
  else out = { reply: 'תשובת בדיקה: ' + last.slice(0, 60), memory: /אוהבת/.test(last) ? [{ category: 'preference', content: /מוקדם/.test(last) ? last.slice(0, 120) : 'נראה שזמן קבוע ביום מתאים לה יותר', certainty: 'likely' }] : [], propose: /הרגל/.test(last) ? { tool: 'create_challenge', args: { title: 'הליכה 20 דקות', rule: '20 דקות הליכה ברצף.', days: 14, icon: 'walk', reason: /reason-placeholder/.test(last) ? 'למה עכשיו' : 'בדיקה: את אמרת שבבוקר יותר קל' } } : null };
  if (userId) await env.DB.prepare(`insert into ai_user_usage(day, user_id, calls) values (?,?,1) on conflict(day, user_id) do update set calls = calls + 1`).bind(day(), userId).run();
  await bump(env, 'test', { calls: 1, in: 100, out: 40 });
  await logCall(env, { task, provider: 'test', model: 'test', latency: 1, ok: true, jsonOk: true, in: 100, out: 40 });
  return { ok: true, text: JSON.stringify(out), json: out, model: 'test', route: 'test:test', usage: { in: 100, out: 40 }, latency: 1, fallback: 0 };
}

/* JSON מתוך תשובת מודל: גם אם עטוף בטקסט או ב-```json */
export function parseJson(s) {
  if (s && typeof s === 'object') return s;
  const t = String(s || '').replace(/<think>[\s\S]*?<\/think>/g, ''); try { return JSON.parse(t); } catch { /* ממשיכות */ }
  const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* לא JSON */ } }
  return null;
}
