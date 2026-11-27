/* קול. ממשק השיחה הקולית רץ בדפדפן (זיהוי דיבור והקראה), והשרת נותן:
   - תמלול גיבוי (Workers AI Whisper) כשאין זיהוי דיבור בדפדפן (למשל אפליקציה מותקנת באייפון). ההקלטה לא נשמרת.
   - העדפות קול (קול, קצב, הקשבה אוטומטית, הקראה).
   תמלול השיחה נשמר כרגיל רק בהסכמה voice_transcript; בלעדיה הודעות קוליות נמחקות אחרי 24 שעות (retention.js). */
import { err, uid, localDate, nowISO } from '../util.js';
import { can } from '../flags.js';
import { aiKilled } from '../flags.js';
import { redact } from '../ai/providers.js';

const STT_MODEL = '@cf/openai/whisper-large-v3-turbo';
export async function transcribe(env, user, b) {
  if (!(await can(env, user, 'voice'))) throw err('NOT_AVAILABLE', 'השיחה הקולית עוד לא פתוחה אצלך', 403);
  if (await aiKilled(env)) throw err('UNAVAILABLE', 'התמלול לא זמין כרגע. אפשר לכתוב.', 503);
  const b64 = String(b.b64 || ''); if (!/^[A-Za-z0-9+/=]+$/.test(b64) || b64.length < 200 || b64.length > 2_000_000) throw err('VALIDATION', 'ההקלטה לא תקינה או ארוכה מדי (עד דקה בערך)');
  if (!env.AI || typeof env.AI.run !== 'function') throw err('UNAVAILABLE', 'התמלול לא זמין כאן. אפשר לכתוב.', 503);
  const t0 = Date.now();
  try {
    const r = await env.AI.run(STT_MODEL, { audio: b64, language: 'he', vad_filter: true });
    const text = String((r && r.text) || '').trim().slice(0, 1000);
    try { await env.DB.prepare(`insert into ai_calls(id, day, task, provider, model, latency_ms, ok, json_ok, in_tokens, out_tokens) values (?,?, 'voice_stt', 'workers-ai', ?, ?, 1, 1, ?, 0)`).bind(uid(), localDate('UTC'), STT_MODEL, Date.now() - t0, Math.round(b64.length * 0.75 / 16000)).run(); } catch { /* מדד בלבד */ }
    return { ok: true, text };
  } catch (e) {
    console.warn('stt failed', redact(String(e && e.message || e)).slice(0, 120));
    return { ok: false, hint: 'לא הצלחתי לשמוע. אפשר לנסות שוב או לכתוב.' };
  }
}
const VOICE_KEYS = { voiceName: 'string', rate: 'number', autoListen: 'boolean', speak: 'boolean', driving: 'boolean' };
export async function voicePrefs(env, user, b) {
  const p = await env.DB.prepare(`select voice from coach_profiles where user_id = ?`).bind(user.id).first();
  if (!p) throw err('NOT_STARTED', 'צריך להתחיל קודם', 409);
  let cur = {}; try { cur = JSON.parse(p.voice || '{}'); } catch { cur = {}; }
  for (const [k, t] of Object.entries(VOICE_KEYS)) if (typeof b[k] === t) cur[k] = t === 'number' ? Math.min(1.5, Math.max(0.7, b[k])) : t === 'string' ? b[k].slice(0, 80) : b[k];
  await env.DB.prepare(`update coach_profiles set voice = ?, updated_at = ? where user_id = ?`).bind(JSON.stringify(cur), nowISO(), user.id).run();
  return { ok: true, voice: cur };
}
