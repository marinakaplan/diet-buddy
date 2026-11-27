/* AI Model Gateway — שכבה אחת לכל קריאה למודל שפה, בלי תלות בספק.
   complete({ system, messages, maxTokens }) → { ok, text, json, model, usage } או { ok:false, reason }.
   - ספקים: workers-ai (binding בשם AI בחשבון Cloudflare הקיים), off. ספק "test" קיים רק מחוץ לייצור, לבדיקות אוטומטיות.
   - תקרות: לכל משתמשת ביום (לפי המסלול), ולכל המערכת ביום (הערכת Neurons), כדי להישאר בתוך ההקצאה החינמית היומית.
   - מתג חירום: הדגל ai_kill.
   - כל קריאה נספרת ב-ai_usage (קריאות, טוקנים, שגיאות, חסימות). התוכן עצמו לא נשמר כאן. */
import { aiKilled } from '../flags.js';
import { localDate } from '../util.js';

export const DEFAULT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
/* Neurons למיליון טוקנים (קלט, פלט) — הערכה לפי מחירון Workers AI כפי שהיה ידוע בזמן הכתיבה. לאמת בלוח הבקרה.
   מודל שלא ברשימה מוערך לפי הערך הגבוה, כדי לא לחרוג. */
const RATES = {
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': [26668, 204805],
  '@cf/meta/llama-3.1-8b-instruct-fast': [4119, 34868],
};
const FALLBACK_RATE = [60000, 260000];
export const DAILY_NEURONS_DEFAULT = 8000;   // ההקצאה החינמית היא 10,000 ביום; משאירות מרווח
const day = () => localDate('UTC');

export function estimateNeurons(model, inTok, outTok) { const [a, b] = RATES[model] || FALLBACK_RATE; return (inTok * a + outTok * b) / 1e6; }
function provider(env) {
  const p = String(env.AI_PROVIDER || 'workers-ai');
  if (p === 'test' && env.APP_ENV !== 'production') return 'test';
  if (p === 'workers-ai' && env.AI && typeof env.AI.run === 'function') return 'workers-ai';
  return 'off';
}
export function modelOf(env) { return provider(env) === 'test' ? 'test' : String(env.AI_MODEL || DEFAULT_MODEL); }

async function bump(env, model, f) {
  try {
    await env.DB.prepare(`insert into ai_usage(day, model, calls, in_tokens, out_tokens, errors, blocked) values (?,?,?,?,?,?,?)
      on conflict(day, model) do update set calls = calls + excluded.calls, in_tokens = in_tokens + excluded.in_tokens, out_tokens = out_tokens + excluded.out_tokens, errors = errors + excluded.errors, blocked = blocked + excluded.blocked`)
      .bind(day(), model, f.calls || 0, f.in || 0, f.out || 0, f.errors || 0, f.blocked || 0).run();
  } catch (e) { console.warn('ai usage', e.message); }
}
/* האם מותר עוד קריאה היום: תקרת מערכת (Neurons) ותקרה אישית */
export async function budget(env, userId, perUser) {
  const model = modelOf(env);
  const sys = await env.DB.prepare(`select model, in_tokens, out_tokens from ai_usage where day = ?`).bind(day()).all();
  const used = (sys.results || []).reduce((s, r) => s + estimateNeurons(r.model, r.in_tokens, r.out_tokens), 0);
  const cap = Number(env.AI_DAILY_NEURONS || DAILY_NEURONS_DEFAULT);
  const mine = userId ? ((await env.DB.prepare(`select calls from ai_user_usage where day = ? and user_id = ?`).bind(day(), userId).first()) || {}).calls || 0 : 0;
  return { model, neuronsUsed: Math.round(used), neuronsCap: cap, systemOk: used < cap, userCalls: mine, userCap: perUser, userOk: mine < perUser };
}

export async function complete(env, { system, messages, maxTokens = 500, userId = null, perUser = 0, temperature = 0.5 }) {
  const p = provider(env); const model = modelOf(env);
  if (p === 'off') return { ok: false, reason: 'no_provider' };
  if (await aiKilled(env)) { await bump(env, model, { blocked: 1 }); return { ok: false, reason: 'killed' }; }
  const b = await budget(env, userId, perUser);
  if (!b.systemOk || !b.userOk) { await bump(env, model, { blocked: 1 }); return { ok: false, reason: b.systemOk ? 'user_cap' : 'system_cap' }; }
  if (userId) await env.DB.prepare(`insert into ai_user_usage(day, user_id, calls) values (?,?,1) on conflict(day, user_id) do update set calls = calls + 1`).bind(day(), userId).run();
  try {
    let raw, usage = {};
    if (p === 'test') {
      // ספק בדיקה (לא בייצור): מחזיר תשובה קבועה שמאפשרת לבדוק את הצינור (אימות, זיכרון, הצעת פעולה) בלי מודל אמיתי
      const last = String((messages[messages.length - 1] || {}).content || '');
      raw = JSON.stringify({ reply: 'תשובת בדיקה: ' + last.slice(0, 60), memory: /אוהבת/.test(last) ? [{ category: 'preference', content: last.slice(0, 120), certainty: 'likely' }] : [], propose: /אתגר/.test(last) ? { tool: 'create_challenge', args: { title: 'הליכה 20 דקות', rule: '20 דקות הליכה ברצף.', days: 14, icon: 'walk' } } : null });
      usage = { prompt_tokens: 100, completion_tokens: 40 };
    } else {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 25000);
      try {
        const r = await env.AI.run(model, { messages: [{ role: 'system', content: system }, ...messages], max_tokens: maxTokens, temperature, response_format: { type: 'json_object' } }, { signal: ctl.signal });
        raw = typeof r.response === 'string' ? r.response : JSON.stringify(r.response || {});
        usage = r.usage || {};
      } finally { clearTimeout(t); }
    }
    const inTok = usage.prompt_tokens || Math.ceil((system.length + messages.reduce((s, m) => s + String(m.content).length, 0)) / 3);
    const outTok = usage.completion_tokens || Math.ceil(String(raw).length / 3);
    await bump(env, model, { calls: 1, in: inTok, out: outTok });
    return { ok: true, text: raw, json: parseJson(raw), model, usage: { in: inTok, out: outTok } };
  } catch (e) {
    console.warn('ai call failed', String(e && e.message || e).slice(0, 200));
    await bump(env, model, { calls: 1, errors: 1 });
    return { ok: false, reason: 'error' };
  }
}
/* JSON מתוך תשובת מודל: גם אם עטוף בטקסט או ב-```json */
export function parseJson(s) {
  if (s && typeof s === 'object') return s;
  const t = String(s || ''); try { return JSON.parse(t); } catch { /* ממשיכות */ }
  const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* לא JSON */ } }
  return null;
}
