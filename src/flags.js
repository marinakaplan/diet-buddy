/* דגלים ומסלולים.
   דגל: off / admins / beta / all. שורה חסרה במסד = off. הדגל ai_kill הפוך: כשהוא דולק, כל קריאה למודל נחסמת.
   מסלול (entitlement): free / coach / coach_plus / together. בלי תשלומים. בטא = together (הכול) ל-30 יום. */
import { err, nowISO } from './util.js';

export const FLAGS = {
  coach: 'לשונית המאמנת, שיחת היכרות, פרופיל, זיכרון, אסטרטגיה, חוזה אישי ובדיקה יומית',
  coach_ai: 'תשובות של מודל שפה (בלי הדגל: כללים קבועים בלבד)',
  journey_weight: 'המסע "משקל ואורח חיים בריא"',
  proactive: 'פניות יזומות מהמאמנת (פוש), עם שעות שקטות, תקרה והשהיה',
  nutrition_log: 'יומן ארוחות בטקסט ובקול, ארוחות שמורות ודפוסים',
  nutrition_photo: 'זיהוי רכיבי ארוחה מתמונה (נעול עד בדיקה מקצועית)',
  nutrition_plan: 'תכנון ארוחות, מתכונים, קניות, מה יש בבית, אירועים ומסעדות (נעול עד בדיקה מקצועית)',
  nutrition_estimates: 'הערכת קלוריות בטווח לכל ארוחה, למי שהפעילה (החלטת המייסדת; נעול בייצור עד סקירה מקצועית)',
  body_metrics: 'מעקב משקל והיקפים (נעול; ובנוסף דורש אישור מקצועי לכל משתמשת)',
  weight_goals: 'יעד משקל, קצב ושקילה שבועית (החלטת המייסדת; נעול בייצור עד סקירה מקצועית)',
  group_coach: 'המאמנת של הקבוצה: סיכום שבועי, שאלות והצעת הרגל משותף',
  circle_plus: 'מעגל חברות: פיד הצלחות, בקשות תמיכה, תיאום פעילות, שותפת מחויבות, התחייבות זוגית',
  voice: 'שיחה קולית עם המאמנת (זיהוי דיבור והקראה בדפדפן; תמלול בשרת כגיבוי)',
  ai_external: 'ספקי מודל חיצוניים (OpenAI / Anthropic / Google) — רק עם הסכמת המשתמשת ומפתח',
  life_log: 'רישום מהיר (מים, שינה, אנרגיה, מצב רוח, תנועה), ניצחונות שלא קשורים למשקל, ציר זמן ותובנות חוצות-תחומים',
  hunger_fullness: 'רעב, שובע והקשר על ארוחות (נעול עד סקירה מקצועית)',
  lessons: 'מיקרו-למידה לפי מצב (נעול: התוכן עוד לא נסקר מקצועית)',
  cycle_context: 'הקשר מחזור חודשי (נעול; לא נבנה; דורש הסכמה נפרדת וסקירה מקצועית)',
  ai_kill: 'מתג חירום: חוסם כל קריאה למודל',
};
/* יכולות רגישות: בייצור תמיד כבויות. בסביבת הבדיקות אפשר רק "admins" — לבדיקה פנימית, לא למשתמשות. */
export const LOCKED = new Set(['nutrition_photo', 'nutrition_plan', 'nutrition_estimates', 'body_metrics', 'weight_goals', 'hunger_fullness', 'lessons', 'cycle_context']);
const NOT_BUILT = new Set(['cycle_context']);
const MODES = new Set(['off', 'admins', 'beta', 'all']);
const isProd = (env) => env.APP_ENV === 'production';
/* סביבת הבדיקות פתוחה לחברות שהמייסדת מזמינה (החלטת המייסדת, 29.11.2026): כל היכולות, גם הנעולות, לכל מי שנכנסת.
   רק כש-STAGING_OPEN_ALL="true" ב-[vars] של סביבת הבדיקות. בייצור אין לזה שום השפעה: שם הנעולות תמיד כבויות. */
export const stagingOpen = (env) => !isProd(env) && env.STAGING_OPEN_ALL === 'true';

const CORE = ['coach', 'coach_ai', 'journey_weight', 'proactive', 'voice', 'life_log', 'lessons'];
const NUTR = ['nutrition_log', 'nutrition_photo', 'nutrition_plan', 'nutrition_estimates', 'body_metrics', 'weight_goals', 'hunger_fullness', 'cycle_context'];
export const PLANS = {
  free: [],
  coach: [...CORE],
  coach_plus: [...CORE, ...NUTR, 'ai_external'],
  together: [...CORE, ...NUTR, 'ai_external', 'group_coach', 'circle_plus'],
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
  // מנהלת המערכת (המייסדת) בלי מסלול מוגדר: חוויה מלאה, כדי לראות את מה שהמשתמשות רואות (כולל מכסת שיחה עם מודל)
  const plan = row && (!row.expires_at || row.expires_at > nowISO()) ? row.plan : (user.is_admin || stagingOpen(env) ? 'together' : 'free');
  user.__plan = plan; user.__planExpires = row && row.expires_at;
  return plan;
}
/* האם היכולת פתוחה למשתמשת: הדגל מאפשר אותה, והמסלול שלה כולל אותה. מנהלת המערכת: כשהדגל לא כבוי. */
export async function can(env, user, key) {
  if (!user) return false;
  const flags = await loadFlags(env); const mode = flags[key] || 'off';
  if (mode === 'off') return false;
  if (LOCKED.has(key)) {
    if (isProd(env) || NOT_BUILT.has(key)) return false;                       // ייצור: תמיד כבוי. לא נבנה: תמיד כבוי
    if (!stagingOpen(env)) return mode === 'admins' && !!user.is_admin;       // נעול: רק בדיקה פנימית בסביבת הבדיקות
  }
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
  if (LOCKED.has(key) && mode !== 'off' && (isProd(env) || NOT_BUILT.has(key) || (mode !== 'admins' && !stagingOpen(env)))) throw err('LOCKED', 'היכולת הזו נעולה עד בדיקה מקצועית. בסביבת הבדיקות אפשר רק "רק אני", לבדיקה פנימית.', 409);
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
