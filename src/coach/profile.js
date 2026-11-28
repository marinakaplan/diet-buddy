/* פרופיל אישי עמוק, חוזה אישי והסכמות.
   - הפרופיל נבנה בהדרגה מתוך הזיכרון (coach_memory), לפי תחומים (DOMAINS). שאלה אחת בכל פעם, לא שאלון.
   - החוזה האישי: במילים שלה. נשמר, ניתן לעריכה, והמאמנת משתמשת בו בהקשר מתאים, לא כדי להאשים.
   - הסכמות (גרסה 2): coach_core (חובה), health_info, meal_photos, ai_external. ביטול health_info מוחק את מה שנשמר בתחום הבריאות. */
import { err, nowISO, localDate, addDays } from '../util.js';
import { DOMAINS, DOMAIN_ORDER, domainOf, CONSENT_VERSION } from './content.js';

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];

export const CONSENT_KINDS = {
  coach_core: { label: 'המאמנת שומרת את מה שאני מספרת לה, כדי ללוות אותי', required: true },
  health_info: { label: 'מותר לשאול ולשמור מידע בריאותי שאבחר לספר (למשל הריון, סוכרת, תרופות)' },
  meal_photos: { label: 'מותר לנתח תמונות של ארוחות. התמונה לא נשמרת, רק הרכיבים שאאשר' },
  voice_transcript: { label: 'לשמור את התמלול של שיחות קוליות כמו שיחה בכתב (בלי זה — נמחק אחרי 24 שעות)' },
  ai_external: { label: 'מותר להיעזר במודל AI של ספק חיצוני (למשל Anthropic, OpenAI או Google) לפי מדיניות הפרטיות' },
};
export async function consents(env, userId) {
  const rows = await all(env, `select kind, granted, version, at from consents where user_id = ?`, userId);
  const out = {}; for (const k of Object.keys(CONSENT_KINDS)) out[k] = false;
  for (const r of rows) if (r.kind in out) out[r.kind] = !!r.granted;
  return out;
}
export async function hasConsent(env, userId, kind) { const r = await first(env, `select granted from consents where user_id = ? and kind = ?`, userId, kind); return !!(r && r.granted); }
export async function setConsent(env, user, b) {
  const kind = String(b.kind || ''); if (!CONSENT_KINDS[kind]) throw err('VALIDATION', 'הסכמה לא מוכרת');
  const granted = b.granted === true;
  await S(env, `insert into consents(user_id, kind, version, granted, at) values (?,?,?,?,?) on conflict(user_id, kind) do update set granted = excluded.granted, version = excluded.version, at = excluded.at`, user.id, kind, CONSENT_VERSION, granted ? 1 : 0, nowISO()).run();
  if (kind === 'health_info' && !granted) return { ok: true, revoked: await revokeHealth(env, user) };
  return { ok: true };
}

/* ביטול הסכמה למידע בריאותי — מה קורה בפועל, בכל מקום (מתועד ב-docs/review/PRIVACY-DATA-MAP.md):
   נמחק מיד: הערות בריאות בזיכרון; אמצעי זהירות שמקורם בהערות הבריאות או ביומן הארוחות; מדדי גוף; זיכרון שהמאמנת הסיקה בתחום "מה הכי קשה" עם מילים רפואיות.
   נשאר: אמצעי זהירות שמקורם בזיהוי סכנה בשיחה (הפרעת אכילה, מטרה קיצונית) — עד שתוקפם פג, כי הם הגנה עליה ולא שימוש במידע. ההחלטה הזו דורשת סקירה משפטית וקלינית.
   נשאר: הודעות שיחה שבהן כתבה על בריאות — אי אפשר לסנן אותן בוודאות; אפשר למחוק את כל השיחה ("תשכחי הכול"). נשאר בגיבויים עד 30 יום. */
export async function revokeHealth(env, user) {
  const out = {};
  out.healthNotes = (await S(env, `delete from coach_memory where user_id = ? and category = 'health_note'`, user.id).run()).meta.changes || 0;
  try { out.metrics = (await S(env, `delete from body_metrics where user_id = ?`, user.id).run()).meta.changes || 0; } catch (e) { out.metrics = 0; }
  try { out.weightGoal = (await S(env, `delete from weight_goals where user_id = ?`, user.id).run()).meta.changes || 0; } catch (e) { out.weightGoal = 0; }   // יעד, גובה ומשקל התחלה הם מידע בריאותי
  const p = await first(env, `select care from coach_profiles where user_id = ?`, user.id);
  if (p) { let care = {}; try { care = JSON.parse(p.care || '{}'); } catch { care = {}; } let n = 0;
    for (const [k, v] of Object.entries(care)) if ((v && typeof v === 'object' && /^(health_note|meal_log)/.test(v.source || '')) || ['pregnancy', 'medical', 'no_numbers'].includes(k) && v === true) { delete care[k]; n++; }
    await S(env, `update coach_profiles set care = ? where user_id = ?`, JSON.stringify(care), user.id).run(); out.precautions = n; }
  out.kept = ['safety_precautions_until_expiry', 'chat_messages', 'backups_30d'];
  return out;
}
/* הפרופיל לפי תחומים */
export async function profileView(env, userId) {
  const mem = await all(env, `select id, category, content, source, certainty, updated_at from coach_memory where user_id = ? and status = 'active' order by updated_at desc limit 200`, userId);
  const by = {};
  for (const m of mem) { const d = domainOf(m.category); (by[d] = by[d] || []).push({ id: m.id, text: m.content, source: m.source, certainty: m.certainty, updatedAt: m.updated_at, category: m.category }); }
  const domains = Object.entries(DOMAINS).map(([k, v]) => ({ key: k, label: v.label, items: by[k] || [] }));
  const known = DOMAIN_ORDER.filter(k => (by[k] || []).length).length;
  return { domains, coverage: Math.round(100 * known / DOMAIN_ORDER.length) };
}
/* השאלה הבאה: תחום שעוד לא ידוע, שלא נשאל ביומיים האחרונים */
export async function nextQuestion(env, user) {
  const view = await profileView(env, user.id);
  const known = new Set(view.domains.filter(d => d.items.length).map(d => d.key));
  const since = new Date(Date.now() - 2 * 86400000).toISOString();
  // לא שואלות שוב תחום שנשאל ביומיים האחרונים, ולא תחום שנשאל פעמיים בשבועיים בלי תשובה
  const rows = await all(env, `select meta, created_at from coach_messages where user_id = ? and role = 'coach' and created_at > ? and meta like '%"ask"%'`, user.id, new Date(Date.now() - 14 * 86400000).toISOString());
  const cnt = {}; const asked = new Set();
  for (const r of rows) { let k = null; try { k = JSON.parse(r.meta).ask; } catch { /* */ } if (!k) continue; cnt[k] = (cnt[k] || 0) + 1; if (r.created_at > since || cnt[k] >= 2) asked.add(k); }
  const order = [...DOMAIN_ORDER];
  if (await hasConsent(env, user.id, 'health_info')) order.push('health_note');
  const key = order.find(k => !known.has(k) && !asked.has(k));
  return key ? { key, q: DOMAINS[key].q, quick: DOMAINS[key].quick } : null;
}
/* שאלת פרופיל אחת ביום לכל היותר, כשאין משהו דחוף יותר */
export async function askedToday(env, user) {
  const today = localDate(user.timezone);
  const r = await first(env, `select count(*) as n from coach_messages where user_id = ? and role = 'coach' and meta like '%"ask"%' and created_at > ?`, user.id, new Date(Date.now() - 20 * 3600000).toISOString());
  return r.n > 0 || !today;
}

/* ---------- החוזה האישי ---------- */
const clip = (s) => { const t = String(s || '').trim().slice(0, 300); return t || null; };
export async function contractOf(env, userId) { return first(env, `select why, matters, hard_day, promise, version, signed_at, updated_at from personal_contracts where user_id = ?`, userId); }
export async function contractSave(env, user, b) {
  const cur = await contractOf(env, user.id);
  const next = { why: b.why !== undefined ? clip(b.why) : cur && cur.why, matters: b.matters !== undefined ? clip(b.matters) : cur && cur.matters, hard_day: b.hardDay !== undefined ? clip(b.hardDay) : cur && cur.hard_day, promise: b.promise !== undefined ? clip(b.promise) : cur && cur.promise };
  if (!cur) await S(env, `insert into personal_contracts(user_id, why, matters, hard_day, promise) values (?,?,?,?,?)`, user.id, next.why, next.matters, next.hard_day, next.promise).run();
  else await S(env, `update personal_contracts set why = ?, matters = ?, hard_day = ?, promise = ?, version = version + 1, updated_at = ? where user_id = ?`, next.why, next.matters, next.hard_day, next.promise, nowISO(), user.id).run();
  return { ok: true };
}
export async function contractSign(env, user) {
  const c = await contractOf(env, user.id); if (!c || !(c.why || c.matters)) throw err('VALIDATION', 'קודם צריך לכתוב למה זה חשוב לך');
  await S(env, `update personal_contracts set signed_at = ?, updated_at = ? where user_id = ?`, nowISO(), nowISO(), user.id).run();
  return { ok: true };
}
/* שורה מהחוזה שמתאימה לרגע: לא בכל הודעה, ורק כשזה עוזר */
export function contractLine(c, moment) {
  if (!c || !c.signed_at) return null;
  if (moment === 'hard' && c.hard_day) return `את כתבת לעצמך ליום כזה: "${c.hard_day}"`;
  if ((moment === 'hard' || moment === 'review') && c.why) return `כשהתחלנו כתבת: "${c.why}"`;
  if (moment === 'weekly' && c.matters) return `ומה שחשוב לך: "${c.matters}"`;
  return null;
}
export const daysAgo = (date, today) => (date ? Math.round((Date.parse(today) - Date.parse(date)) / 86400000) : null);
export { addDays };
