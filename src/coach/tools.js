/* כלים של המאמנת. המאמנת (מודל או כללים) רק מציעה. כל הצעה:
   1. נבדקת מול סכמה (validate) — ערכים לא תקינים נדחים, לא "מתוקנים" בשקט.
   2. נבדקת מול הרשאה (feature) — כלי שהיכולת שלו כבויה לא מוצע.
   3. נשמרת ב-coach_actions כ"proposed" — זה גם התיעוד.
   4. מתבצעת רק כשהמשתמשת מאשרת, פעם אחת בלבד (idempotent לפי מזהה ההצעה).
   כל ביצוע עובר דרך הפעולות הקיימות של המשחק (כולל תקרת 3 אתגרים ביום). */
import '../../public/js/library.js';
import { err, uid, nowISO, localDate, addDays } from '../util.js';
import { can } from '../flags.js';
import * as game from '../game.js';
import { avoidSet, avoid, itemKey } from './strategy.js';

const MilaLibrary = globalThis.MilaLibrary;
const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ICONS = new Set(['walk', 'run', 'dumbbell', 'book', 'noPhone', 'water', 'sleep', 'moon', 'noSugar', 'leaf', 'meditate', 'pencil', 'heart', 'smile', 'home', 'coffee', 'star']);
const PLAN_KINDS = new Set(['family_meal', 'restaurant', 'event', 'travel', 'hard_day', 'other']);
const MEALS = { breakfast: 'ארוחת בוקר', lunch: 'ארוחת צהריים', dinner: 'ארוחת ערב', snack: 'נשנוש', other: 'אחר' };
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export const TOOLS = {
  create_challenge: {
    feature: 'coach',
    describe: 'להציע אתגר יומי חדש ל-14 או 21 יום. args: {libraryId} מתוך הספרייה, או {title, rule, days, icon}.',
    validate(a) {
      const days = Number(a.days) === 21 ? 21 : 14; const reason = str(a.reason, 200) || null;
      if (a.libraryId) { const lib = MilaLibrary.get(String(a.libraryId)); if (!lib || MilaLibrary.isSensitive(lib.id)) return null; return { libraryId: lib.id, title: lib.title, rule: lib.rule, icon: lib.icon, days, reason }; }
      const title = str(a.title, 60), rule = str(a.rule, 200);
      if (!title || !rule) return null;
      return { title, rule, icon: ICONS.has(a.icon) ? a.icon : 'leaf', days, reason };
    },
    label: (a) => `אתגר חדש: ${a.title} · ${a.days} ימים`,
    detail: (a) => a.rule,
    why: (a) => a.reason || '',
    async run(env, user, a) {
      const r = await game.createPersonalWord(env, user, a.libraryId ? { libraryId: a.libraryId, days: a.days } : { title: a.title, rule: a.rule, icon: a.icon, days: a.days });
      return { defId: r.defId, commitmentId: r.commitmentId };
    },
  },
  log_meal: {
    feature: 'nutrition_log',
    describe: 'לרשום ארוחה שהמשתמשת תיארה. args: {meal: breakfast|lunch|dinner|snack|other, description}. בלי הערכת קלוריות.',
    validate(a) { const meal = MEALS[a.meal] ? a.meal : 'other'; const description = str(a.description, 300); return description ? { meal, description } : null; },
    label: (a) => `לרשום: ${MEALS[a.meal]}`,
    detail: (a) => a.description,
    async run(env, user, a) { const id = uid(); await env.DB.prepare(`insert into meal_logs(id, user_id, local_date, meal, description, input) values (?,?,?,?,?, 'text')`).bind(id, user.id, localDate(user.timezone), a.meal, a.description).run(); return { mealId: id }; },
  },
  set_checkin_time: {
    feature: 'coach',
    describe: 'לשנות את שעת הבדיקה היומית. args: {time: "HH:MM"}.',
    validate(a) { return HM.test(String(a.time || '')) ? { time: a.time } : null; },
    label: (a) => `בדיקה יומית ב-${a.time}`,
    detail: () => '',
    async run(env, user, a) { await env.DB.prepare(`update coach_profiles set checkin_time = ?, updated_at = ? where user_id = ?`).bind(a.time, nowISO(), user.id).run(); return {}; },
  },
  end_commitment: {
    feature: 'coach',
    describe: 'לסיים אתגר פעיל שכבר לא מתאים לה. args: {commitmentId, reason}. רק אחרי שהיא אמרה שזה לא מתאים.',
    validate(a) { const id = str(a.commitmentId, 60); return id ? { commitmentId: id, title: str(a.title, 60) || null, reason: str(a.reason, 200) || null } : null; },
    label: (a) => a.title ? `לסיים את "${a.title}"` : 'לסיים את האתגר',
    detail: () => 'הנקודות שצברת נשארות שלך.',
    why: (a) => a.reason || '',
    async run(env, user, a) { await game.endCommitment(env, user, { commitmentId: a.commitmentId }); return {}; },
  },
  add_plan: {
    feature: 'coach',
    describe: 'לרשום אירוע מתוכנן כדי להתכונן אליו (ארוחה משפחתית, מסעדה, אירוע, נסיעה, יום עמוס). args: {date: "YYYY-MM-DD", time: "HH:MM" אופציונלי, kind: family_meal|restaurant|event|travel|hard_day|other, title}.',
    validate(a) { const date = String(a.date || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null; const kind = PLAN_KINDS.has(a.kind) ? a.kind : 'other'; const title = str(a.title, 80); if (!title) return null; return { date, time: HM.test(String(a.time || '')) ? a.time : null, kind, title }; },
    label: (a) => `לרשום: ${a.title} · ${a.date.split('-').reverse().slice(0, 2).join('.')}`,
    detail: () => 'אזכיר לך להתכונן לזה מראש.',
    async run(env, user, a) { const id = uid(); await env.DB.prepare(`insert into coach_plans(id, user_id, local_date, time, kind, title) values (?,?,?,?,?,?)`).bind(id, user.id, a.date, a.time, a.kind, a.title).run(); return { planId: id }; },
  },
  share_win: {
    feature: 'circle_plus',
    describe: 'להציע לה לשתף הצלחה קטנה עם קבוצה שלה. args: {circleId, text}. בלי מידע בריאותי, בלי אוכל ובלי משקל. היא מאשרת לפני שזה נשלח.',
    validate(a) { const circleId = str(a.circleId, 60); const text = str(a.text, 200); return circleId && text ? { circleId, text } : null; },
    label: () => 'לשתף את הקבוצה בהצלחה',
    detail: (a) => `"${a.text}"`,
    async run(env, user, a) { const { createPost } = await import('./circle.js'); return createPost(env, user, { circleId: a.circleId, kind: 'win', text: a.text }); },
  },
  pause_coach: {
    feature: 'coach',
    describe: 'להשהות הודעות יזומות מהמאמנת. args: {days: 1-14}.',
    validate(a) { const d = Math.round(Number(a.days)); return d >= 1 && d <= 14 ? { days: d } : null; },
    label: (a) => `הפסקה מהודעות יזומות ל-${a.days === 1 ? 'יום אחד' : a.days + ' ימים'}`,
    detail: () => 'אפשר לדבר איתי גם בהפסקה. רק אני לא אפנה ראשונה.',
    async run(env, user, a) { await env.DB.prepare(`update coach_profiles set paused_until = ?, updated_at = ? where user_id = ?`).bind(addDays(localDate(user.timezone), a.days), nowISO(), user.id).run(); return {}; },
  },
};

/* תיאור הכלים לפרומפט: רק כלים שפתוחים למשתמשת */
export async function toolsFor(env, user) {
  const out = [];
  for (const [name, t] of Object.entries(TOOLS)) if (await can(env, user, t.feature)) out.push({ name, describe: t.describe });
  return out;
}

/* הצעה: אימות + הרשאה + שמירה. מחזירה null אם ההצעה לא תקינה או לא מותרת. */
export async function propose(env, user, tool, args, messageId) {
  const t = TOOLS[tool]; if (!t || !(await can(env, user, t.feature))) return null;
  const a = t.validate(args && typeof args === 'object' ? args : {}); if (!a) return null;
  // לא מציעות שוב אתגר שנדחה בחודש האחרון או שלא עבד שלוש פעמים
  if (tool === 'create_challenge' && (await avoidSet(env, user.id)).has(itemKey(a))) return null;
  // אירוע בעבר או רחוק מדי (מודלים טועים בתאריכים) — לא מציעות
  if (tool === 'add_plan') { const t = localDate(user.timezone); if (a.date < t || a.date > addDays(t, 60)) return null; }
  // הצעה פתוחה אחת לכל כלי: הצעה חדשה מחליפה את הקודמת שלא נענתה
  await env.DB.prepare(`update coach_actions set status = 'expired', decided_at = ? where user_id = ? and tool = ? and status = 'proposed'`).bind(nowISO(), user.id, tool).run();
  const id = uid();
  await env.DB.prepare(`insert into coach_actions(id, user_id, tool, args, status, message_id) values (?,?,?,?, 'proposed', ?)`).bind(id, user.id, tool, JSON.stringify(a), messageId || null).run();
  return view({ id, tool, args: JSON.stringify(a), status: 'proposed' });
}
export function view(row) {
  const t = TOOLS[row.tool]; let a = {}; try { a = JSON.parse(row.args || '{}'); } catch { a = {}; }
  let result = null; try { result = row.result ? JSON.parse(row.result) : null; } catch { result = null; }
  return { id: row.id, tool: row.tool, status: row.status, label: t ? t.label(a) : row.tool, detail: t ? t.detail(a) : '', why: t && t.why ? t.why(a) : '', result, at: row.created_at || null, decidedAt: row.decided_at || null };
}

/* אישור או דחייה. אותה בקשה פעמיים = אותה תוצאה (בלי ביצוע כפול). */
export async function decide(env, user, b) {
  const row = await env.DB.prepare(`select * from coach_actions where id = ? and user_id = ?`).bind(String(b.actionId || ''), user.id).first();
  if (!row) throw err('NOT_FOUND', 'ההצעה לא נמצאה', 404);
  if (row.status !== 'proposed') return { action: view(row), duplicate: true };
  const accept = b.accept === true;
  // נועלות את ההצעה לפני הביצוע: רק בקשה אחת "זוכה" במעבר מ-proposed
  const lock = await env.DB.prepare(`update coach_actions set status = ?, decided_at = ? where id = ? and status = 'proposed'`).bind(accept ? 'executed' : 'rejected', nowISO(), row.id).run();
  if (!lock.meta || lock.meta.changes !== 1) { const cur = await env.DB.prepare(`select * from coach_actions where id = ?`).bind(row.id).first(); return { action: view(cur), duplicate: true }; }
  if (!accept) {
    if (row.tool === 'create_challenge') { try { await avoid(env, user.id, itemKey(JSON.parse(row.args)), 'rejected'); } catch { /* לא קריטי */ } }
    return { action: view({ ...row, status: 'rejected' }) };
  }
  const t = TOOLS[row.tool]; let a = {}; try { a = JSON.parse(row.args); } catch { a = {}; }
  try {
    if (!t || !(await can(env, user, t.feature))) throw err('FORBIDDEN', 'הפעולה הזו לא זמינה כרגע', 403);
    const result = await t.run(env, user, a);
    await env.DB.prepare(`update coach_actions set result = ? where id = ?`).bind(JSON.stringify(result || {}), row.id).run();
    return { action: view({ ...row, status: 'executed', result: JSON.stringify(result || {}) }) };
  } catch (e) {
    const hint = e && e.hint ? e.hint : 'זה לא הצליח. נסי שוב אחר כך.';
    await env.DB.prepare(`update coach_actions set status = 'failed', result = ? where id = ?`).bind(JSON.stringify({ error: e && e.code || 'ERROR', hint }), row.id).run();
    return { action: view({ ...row, status: 'failed', result: JSON.stringify({ error: e && e.code || 'ERROR', hint }) }) };
  }
}
