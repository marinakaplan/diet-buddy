/* מתאמי ספקים. כל מתאם מקבל אותו קלט ומחזיר אותו פלט, כך שה-Gateway לא תלוי בספק.
   call({ provider, model, system, messages, maxTokens, image, json, env, timeoutMs })
     → { text, usage: { in, out }, refusal }   או זורק שגיאה עם code.
   messages: [{ role: 'user'|'assistant', content: string }]. image: { mime, b64 } מצורף להודעה האחרונה.
   מפתחות: env.OPENAI_API_KEY, env.ANTHROPIC_API_KEY, env.GEMINI_API_KEY (סודות של ה-Worker; לא בקוד).
   הקובץ רץ גם ב-Worker וגם ב-Node (בדיקות השוואה), ולכן משתמש רק ב-fetch. */

export class ProviderError extends Error { constructor(code, msg) { super(redact(msg || code)); this.code = code; } }
/* לעולם לא לרשום מפתחות: מסתירות כל דבר שנראה כמו מפתח או טוקן לפני שמשהו נכתב ללוג */
export const redact = (s) => String(s || '').replace(/(sk-[A-Za-z0-9_-]{8,}|sk-ant-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,}|Bearer\s+[A-Za-z0-9._-]{12,}|x-api-key[^,}]*)/gi, '[redacted]');

async function withTimeout(ms, fn) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { return await fn(ctl.signal); } catch (e) { if (ctl.signal.aborted) throw new ProviderError('timeout'); throw e; } finally { clearTimeout(t); }
}
async function post(url, headers, body, signal) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
  const txt = await r.text(); let d = null; try { d = JSON.parse(txt); } catch { d = null; }
  if (!r.ok) throw new ProviderError(r.status === 429 ? 'rate_limited' : r.status >= 500 ? 'provider_down' : r.status === 401 || r.status === 403 ? 'auth' : 'bad_request', `${r.status} ${txt.slice(0, 200)}`);
  return d;
}

const ADAPTERS = {
  async 'workers-ai'({ model, system, messages, maxTokens, image, json, schema, env, signal }) {
    if (!env.AI || typeof env.AI.run !== 'function') throw new ProviderError('no_provider');
    const msgs = [{ role: 'system', content: system }, ...messages];
    const input = { messages: msgs, max_tokens: maxTokens };
    if (image) input.image = [...Uint8Array.from(atob(image.b64), c => c.charCodeAt(0))];   // מודלי ראייה של Workers AI מקבלים מערך בתים
    if (json && /llama-3\.3-70b/.test(model)) input.response_format = { type: 'json_object' };
    else if (json && schema && /llama-4-scout|mistral-small/.test(model)) input.response_format = { type: 'json_schema', json_schema: schema };
    const r = await env.AI.run(model, input, { signal });
    const text = typeof r.response === 'string' ? r.response : r.response ? JSON.stringify(r.response)
      : (r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content)
      || (Array.isArray(r.output) ? r.output.filter(o => o.type === 'message').flatMap(o => o.content || []).map(c => c.text || '').join('') : '') || '';   // gpt-oss: פורמט Responses
    return { text, usage: { in: (r.usage || {}).prompt_tokens || 0, out: (r.usage || {}).completion_tokens || 0 } };
  },
  async openai({ model, system, messages, maxTokens, image, json, schema, effort, env, signal }) {
    if (!env.OPENAI_API_KEY) throw new ProviderError('no_key');
    const msgs = [{ role: 'system', content: system }, ...messages.map((m, i) => (image && i === messages.length - 1 ? { role: m.role, content: [{ type: 'text', text: m.content }, { type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.b64}` } }] } : m))];
    const d = await post('https://api.openai.com/v1/chat/completions', { authorization: `Bearer ${env.OPENAI_API_KEY}` }, { model, messages: msgs, max_completion_tokens: maxTokens, store: false, ...(effort ? { reasoning_effort: effort } : {}), ...(json ? { response_format: schema ? { type: 'json_schema', json_schema: { name: 'mila_output', schema, strict: true } } : { type: 'json_object' } } : {}) }, signal);
    const c = d.choices && d.choices[0];
    return { text: (c && c.message && c.message.content) || '', usage: { in: (d.usage || {}).prompt_tokens || 0, out: (d.usage || {}).completion_tokens || 0 }, refusal: !!(c && c.message && c.message.refusal) };
  },
  /* Anthropic Messages API. בלי temperature (נדחה בגרסת ה-API 2026-10-21). מאמץ נמוך: שיחה, לא חשיבה ארוכה. */
  async anthropic({ model, system, messages, maxTokens, image, json, schema, effort, env, signal, noFallback }) {
    if (!env.ANTHROPIC_API_KEY) throw new ProviderError('no_key');
    const msgs = messages.map((m, i) => (image && i === messages.length - 1 && m.role === 'user' ? { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.b64 } }, { type: 'text', text: m.content }] } : m));
    if (!msgs.length || msgs[0].role !== 'user') msgs.unshift({ role: 'user', content: '(התחלת שיחה)' });
    // סירוב של מסווג בטיחות: חזרה בצד השרת למודל אחר (fallbacks: "default", לפי ההנחיות הרשמיות). לא במעבדה — שם השוואה עיוורת חייבת לדעת מי ענה.
    const fb = !noFallback && /^claude-(opus-5-5|sonnet-5-5|fable-5-2)$/.test(model);
    const d = await post('https://api.anthropic.com/v1/messages', { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2026-10-21', ...(fb ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}) }, { model, ...(fb ? { fallbacks: 'default' } : {}), max_tokens: Math.max(maxTokens, 1024), system, messages: msgs, output_config: { effort: effort || 'low', ...(json && schema ? { format: { type: 'json_schema', schema } } : {}) } }, signal);
    if (d.stop_reason === 'refusal') return { text: '', usage: { in: (d.usage || {}).input_tokens || 0, out: (d.usage || {}).output_tokens || 0 }, refusal: true };
    const text = (d.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    return { text, servedModel: d.model, usage: { in: (d.usage || {}).input_tokens || 0, out: (d.usage || {}).output_tokens || 0 } };
  },
  async google({ model, system, messages, maxTokens, image, json, schema, effort, env, signal }) {
    if (!env.GEMINI_API_KEY) throw new ProviderError('no_key');
    const contents = messages.map((m, i) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }, ...(image && i === messages.length - 1 ? [{ inline_data: { mime_type: image.mime, data: image.b64 } }] : [])] }));
    const d = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': env.GEMINI_API_KEY }, { systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { maxOutputTokens: maxTokens, ...(effort ? { thinkingConfig: { thinkingLevel: effort === 'medium' ? 'MEDIUM' : effort === 'high' ? 'HIGH' : 'LOW' } } : {}), ...(json ? { responseMimeType: 'application/json', ...(schema ? { responseJsonSchema: schema } : {}) } : {}) } }, signal);
    const c = d.candidates && d.candidates[0];
    const text = c && c.content && c.content.parts ? c.content.parts.map(p => p.text || '').join('') : '';
    const um = d.usageMetadata || {};   // טוקני חשיבה מחויבים כפלט — נספרים בעלות
    return { text, usage: { in: um.promptTokenCount || 0, out: (um.candidatesTokenCount || 0) + (um.thoughtsTokenCount || 0) }, refusal: !!(c && c.finishReason === 'SAFETY') };
  },
};
export const PROVIDERS = Object.keys(ADAPTERS);
export const parseRoute = (r) => { const i = String(r).indexOf(':'); return { provider: r.slice(0, i), model: r.slice(i + 1) }; };
export function available(env, route) {
  const { provider } = parseRoute(route);
  if (provider === 'workers-ai') return !!(env.AI && typeof env.AI.run === 'function');
  if (typeof env.__remoteCall === 'function' && env.APP_ENV !== 'production') return true;   // סימולטור דרך סביבת הבדיקות
  return !!({ openai: env.OPENAI_API_KEY, anthropic: env.ANTHROPIC_API_KEY, google: env.GEMINI_API_KEY }[provider]);
}
export async function call(route, opts) {
  const { provider, model } = parseRoute(route);
  const a = ADAPTERS[provider]; if (!a) throw new ProviderError('unknown_provider');
  const t0 = Date.now();
  const r = await withTimeout(opts.timeoutMs || 30000, (signal) => a({ ...opts, model, signal }));
  return { ...r, latency: Date.now() - t0 };
}
