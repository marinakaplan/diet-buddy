/* דגלים ומסלולים.
   דגל: off / admins / beta / all. שורה חסרה במסד = off. הדגל ai_kill הפוך: כשהוא דולק, כל קריאה למודל נחסמת.
   מסלול (entitlement): free / coach / coach_plus / together. בלי תשלומים. בטא = together (הכול) ל-30 יום. */
import { err, nowISO } from './util.js';

export const FLAGS = {
  coach: 'לשונית המאמנת, שיחת היכרות, זיכרון ובדיקה יומית',
  coach_ai: 'תשובות של מודל שפה (בלי הדגל: כללים קבועים בלבד)',
  journey_weight: 'המסע "משקל ואורח חיים בריא"',
  proactive: 'הודעות יזומות מהמאמנת (פוש), עם שעות שקטות ותקרה',
  nutrition_log: 'רישום ארוחות בטקסט ובקול',
  nutrition_estimates: 'הערכת קלוריות וערכים תזונתיים (דורש בדיקה מקצועית — לא ממומש)',
  nutrition_photo: 'זיהוי ארוחה מתמונה (דורש בדיקה מקצועית — לא ממומש)',
  group_coach: 'המאמנת של הקבוצה: סיכום שבועי משותף',
  ai_kill: 'מתג חירום: חוסם כל קריאה למודל',
};
/* יכולות שלא יידלקו מהממשק עד שיש מימוש ובדיקה מקצועית */
export const LOCKED = new Set(['nutrition_estimates', 'nutrition_photo']);
const MODES = new Set(['off', 'admins', 'beta', 'all']);

export const PLANS = {
  free: [],
  coach: ['coach', 'coach_ai', 'journey_weight', 'proactive'],
  coach_plus: ['coach', 'coach_ai', 'journey_weight', 'proactive', 'nutrition_log', 'nutrition_estimates', 'nutrition_photo'],
  together: ['coach', 'coach_ai', 'journey_weight', 'proactive', 'nutrition_log', 'nutrition_estimates', 'nutrition_photo', 'group_coach'],
};
export const AI_DAILY_PER_USER = { free: 0, coach: 20, coach_plus: 40, together: 40 };
export const BETA_DAYS = 30;

/* נטען פעם אחת לכל בקשה */
export async function loadFlags(env) {
  if (env.__flags) return env.__flags;
  let rows = [];
  try { rows = (await env.DB.prepare(`select key, mode from feature_flags`).all()).results || []; } catch (e) { rows = []; }   // לפני המיגרציה: הכול כבוי
  const out = Object.fromEntries(Object.keys(FLAGS).map(k => [k, 'off']));
  for (const r of rows) if (r.key in out) out[r.key] = r.mode;
  env.__flags = out;
  return out;
}
export async function planOf(env, user) {
  if (user.__plan !== undefined) return user.__plan;
  let row = null;
  try { row = await env.DB.prepare(`select plan, expires_at from entitlements where user_id = ?`).bind(user.id).first(); } catch (e) { row = null; }
  const plan = row && (!row.expires_at || row.expires_at > nowISO()) ? row.plan : 'free';
  user.__plan = plan; user.__planExpires = row && row.expires_at;
  return plan;
}
/* האם היכולת פתוחה למשתמשת: הדגל מאפשר אותה, והמסלול שלה כולל אותה. מנהלת המערכת: כשהדגל לא כבוי. */
export async function can(env, user, key) {
  if (!user || LOCKED.has(key)) return false;
  const flags = await loadFlags(env); const mode = flags[key] || 'off';
  if (mode === 'off') return false;
  if (user.is_admin) return true;
  if (mode === 'admins') return false;
  const plan = await planOf(env, user);
  if (!PLANS[plan] || !PLANS[plan].includes(key)) return false;
  return mode === 'all' || (mode === 'beta' && plan !== 'free');
}
export async function features(env, user) {
  const out = {};
  for (const k of Object.keys(FLAGS)) if (k !== 'ai_kill') out[k] = await can(env, user, k);
  return out;
}
export async function aiKilled(env) { return (await loadFlags(env)).ai_kill !== 'off'; }

/* ---------- ניהול (מנהלת המערכת בלבד; נבדק ב-index.js) ---------- */
export async function setFlag(env, admin, b) {
  const key = String(b.key || ''); const mode = String(b.mode || '');
  if (!(key in FLAGS) || !MODES.has(mode)) throw err('VALIDATION', 'דגל או מצב לא מוכרים');
  if (LOCKED.has(key) && mode !== 'off') throw err('LOCKED', 'היכולת הזו לא ממומשת ודורשת בדיקה מקצועית לפני שמדליקים אותה', 409);
  await env.DB.prepare(`insert into feature_flags(key, mode, updated_at, updated_by) values (?,?,?,?) on conflict(key) do update set mode = excluded.mode, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(key, mode, nowISO(), admin.id).run();
  env.__flags = null;
  return { ok: true };
}
export async function grantBeta(env, admin, b) {
  const userId = String(b.userId || ''); const on = b.on !== false;
  const u = await env.DB.prepare(`select id from users where id = ? and status = 'active'`).bind(userId).first();
  if (!u) throw err('NOT_FOUND', 'המשתמשת לא נמצאה', 404);
  if (!on) { await env.DB.prepare(`delete from entitlements where user_id = ?`).bind(userId).run(); return { ok: true }; }
  const plan = PLANS[b.plan] && b.plan !== 'free' ? b.plan : 'together';
  const exp = new Date(Date.now() + BETA_DAYS * 86400000).toISOString();
  await env.DB.prepare(`insert into entitlements(user_id, plan, source, starts_at, expires_at, granted_by) values (?,?,?,?,?,?) on conflict(user_id) do update set plan = excluded.plan, source = excluded.source, starts_at = excluded.starts_at, expires_at = excluded.expires_at, granted_by = excluded.granted_by`).bind(userId, plan, 'beta', nowISO(), exp, admin.id).run();
  return { ok: true, expiresAt: exp };
}
