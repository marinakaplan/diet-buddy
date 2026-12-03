/* כלים של המאמנת. המאמנת (מודל או כללים) רק מציעה. כל הצעה:
   1. נבדקת מול סכמה (validate) — ערכים לא תקינים נדחים, לא "מתוקנים" בשקט.
   2. נבדקת מול הרשאה (feature) — כלי שהיכולת שלו כבויה לא מוצע.
   3. נשמרת ב-coach_actions כ"proposed" — זה גם התיעוד.
   4. מתבצעת רק כשהמשתמשת מאשרת, פעם אחת בלבד (idempotent לפי מזהה ההצעה).
   כל ביצוע עובר דרך הפעולות הקיימות של המשחק (כולל תקרת 3 הרגלים ביום). */
import '../../public/js/library.js';
import { err, uid, nowISO, localDate, addDays } from '../util.js';
import { can } from '../flags.js';
import * as game from '../game.js';
import { avoidSet, avoid, itemKey, recommend } from './strategy.js';
import { checkChallenge } from './challenge-policy.js';
import * as life from './life.js';

const MilaLibrary = globalThis.MilaLibrary;
const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ICONS = new Set(['walk', 'run', 'dumbbell', 'book', 'noPhone', 'water', 'sleep', 'moon', 'noSugar', 'leaf', 'meditate', 'pencil', 'heart', 'smile', 'home', 'coffee', 'star']);
const PLAN_KINDS = new Set(['family_meal', 'restaurant', 'event', 'travel', 'hard_day', 'other']);
const MEALS = { breakfast: 'ארוחת בוקר', lunch: 'ארוחת צהריים', dinner: 'ארוחת ערב', snack: 'נשנוש', other: 'אחר' };
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/* נימוק אמיתי בלבד: מודלים מעתיקים לפעמים את הדוגמה מההנחיות ("למה עכשיו", "...") — זה לא נימוק */
const PLACEHOLDER = /^(למה עכשיו|למה|reason|\.{2,}|…|נימוק|סיבה|why|<.*>)$/i;
export const reasonOf = (v) => { const r = str(v, 200); return r && r.length >= 6 && !PLACEHOLDER.test(r) ? r : null; };

export const TOOLS = {
  create_challenge: {
    feature: 'coach',
    describe: 'להציע התחייבות: פעולה חד-פעמית (days:1), ניסוי של שבוע (7), 14 או 21 יום, או הרגל של חודש (30). args: {libraryId} מתוך הספרייה, או {title, rule, days, icon}. ניסוח חיובי וגמיש בלבד.',
    validate(a) {
      const days = [1, 7, 14, 21, 30].includes(Number(a.days)) ? Number(a.days) : 14; const reason = reasonOf(a.reason);
      const meta = a.meta && typeof a.meta === 'object' ? { kind: ['add', 'ease', 'shift_time', 'new_approach'].includes(a.meta.kind) ? a.meta.kind : 'add', tried: Array.isArray(a.meta.tried) ? a.meta.tried.map(x => str(x, 120)).filter(Boolean).slice(0, 3) : [], evidence: Array.isArray(a.meta.evidence) ? a.meta.evidence.map(x => str(x, 160)).filter(Boolean).slice(0, 3) : [], baseline: a.meta.baseline || null } : null;
      if (a.libraryId) { const lib = MilaLibrary.get(String(a.libraryId)); if (!lib || MilaLibrary.isSensitive(lib.id)) return null; return { libraryId: lib.id, title: lib.title, rule: lib.rule, icon: lib.icon, days, reason, meta }; }
      const title = str(a.title, 60), rule = str(a.rule, 200);
      if (!title || !rule) return null;
      return { title, rule, icon: ICONS.has(a.icon) ? a.icon : 'leaf', days, reason, meta };
    },
    label: (a) => `הרגל חדש: ${a.title} · ${a.days} ימים`,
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
    /* "אחר" רק כשבאמת לא ברור: שתייה → נשנוש; אחרת לפי השעה אצלה */
    async resolve(env, user, a) {
      if (a.meal !== 'other') return a;
      if (/(קפה|נס|תה|שוקו|מיץ|שייק|סודה|קולה)/.test(a.description) && a.description.length < 60) return { ...a, meal: 'snack' };
      const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: user.timezone, hourCycle: 'h23', hour: 'numeric' }).format(new Date())) % 24;
      return { ...a, meal: h >= 5 && h < 11 ? 'breakfast' : h >= 11 && h < 16 ? 'lunch' : h >= 16 && h < 22 ? 'dinner' : 'snack' };
    },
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
    describe: 'לסיים הרגל פעיל שכבר לא מתאים לה. args: {commitmentId, reason}. רק אחרי שהיא אמרה שזה לא מתאים.',
    validate(a) { const id = str(a.commitmentId, 60); return id ? { commitmentId: id, title: str(a.title, 60) || null, reason: reasonOf(a.reason) } : null; },
    label: (a) => a.title ? `לסיים את "${a.title}"` : 'לסיים את ההרגל',
    detail: () => 'ימי ההתמדה שצברת נשארים שלך.',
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
  report_outcome: {
    feature: 'coach',
    describe: 'כשהיא מספרת בשיחה שעמדה או לא עמדה בהרגל — לסמן את הדיווח. args: {title: שם ההרגל כפי שמופיע ברשימה, day: "today"|"yesterday", outcome: "success"|"miss"}. רק על הרגל פעיל שלה, ורק אם עוד לא דווח.',
    validate(a) { const outcome = ['success', 'miss'].includes(a.outcome) ? a.outcome : null; const day = a.day === 'yesterday' ? 'yesterday' : 'today'; const title = str(a.title, 60); const commitmentId = str(a.commitmentId, 60); return outcome && (title || commitmentId) ? { outcome, day, title, commitmentId } : null; },
    /* מוצאות את היום הנכון בהרגל הנכון, אצלה בלבד, ורק אם עוד פתוח */
    async resolve(env, user, a) {
      const date = a.day === 'yesterday' ? addDays(localDate(user.timezone), -1) : localDate(user.timezone);
      const rows = (await env.DB.prepare(`select o.id, d.title, k.id as kid from daily_obligations o join word_commitments k on k.id = o.commitment_id join word_definitions d on d.id = k.definition_id where o.user_id = ? and o.local_date = ? and o.outcome is null and o.status in ('scheduled','open') and k.status = 'active'`).bind(user.id, date).all()).results || [];
      const norm = (x) => String(x || '').replace(/["״׳']/g, '').trim();
      const hit = rows.find(r => r.kid === a.commitmentId) || rows.find(r => norm(r.title) === norm(a.title)) || rows.find(r => a.title && (norm(r.title).includes(norm(a.title)) || norm(a.title).includes(norm(r.title))));
      return hit ? { ...a, title: hit.title, obligationId: hit.id, date } : null;
    },
    label: (a) => `לסמן: "${a.title}" — ${a.outcome === 'success' ? 'עמדתי' : 'לא היום'} (${a.day === 'yesterday' ? 'אתמול' : 'היום'})`,
    detail: () => '',
    async run(env, user, a) { const r = await game.report(env, user, { obligationId: a.obligationId, outcome: a.outcome }); return { outcome: r.outcome, duplicate: !!r.duplicate }; },
  },
  quick_log: {
    feature: 'life_log',
    describe: 'לרשום כמה דברים שהיא סיפרה בהודעה אחת: שינה, מים, תנועה, אנרגיה, מצב רוח, ארוחה. args: {items:[{kind: sleep|water|movement|energy|mood|meal, value, unit, type, minutes, meal, description, hunger, fullness, day: today|yesterday}]}. רק מה שאמרה במפורש — בלי לנחש כמויות ובלי להוסיף. היא רואה מה הבנת ומאשרת.',
    validate(a) { const items = (Array.isArray(a.items) ? a.items : []).map(life.validateItem).filter(Boolean).filter(i => i.kind !== 'victory').slice(0, 6); return items.length ? { items, source: ['text', 'voice', 'coach'].includes(a.source) ? a.source : 'coach' } : null; },
    /* רק מה שבאמת כתבה: הפריטים נבנים מחדש מהטקסט שלה בקוד דטרמיניסטי. מה שהמודל הוסיף ולא כתוב אצלה — נופל */
    async resolve(env, user, a) {
      const recent = (await env.DB.prepare(`select content, meta from coach_messages where user_id = ? and role = 'user' and created_at > ? order by created_at desc limit 3`).bind(user.id, new Date(Date.now() - 6 * 3600000).toISOString()).all()).results || [];
      const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: user.timezone, hourCycle: 'h23', hour: 'numeric' }).format(new Date())) % 24;
      const ex = recent.flatMap(m => life.extract(m.content, { hour })).map(life.validateItem).filter(Boolean);
      const items = a.items.map(i => ex.find(e => e.kind === i.kind && (i.kind !== 'movement' || e.type === i.type || i.type === 'other')) || null).filter(Boolean);
      const uniq = [...new Map(items.map(i => [i.kind + (i.type || '') + (i.description || ''), i])).values()];
      if (!uniq.length) return null;
      const voice = recent.some(m => { try { return JSON.parse(m.meta || '{}').voice; } catch { return false; } });
      // תנועה שמתאימה להרגל פתוח היום — מציעות לסמן גם אותו (באותו אישור)
      const mv = uniq.find(i => i.kind === 'movement' && i.day === 'today'); let report = null;
      if (mv) { const rows = (await env.DB.prepare(`select o.id, d.title from daily_obligations o join word_commitments k on k.id = o.commitment_id join word_definitions d on d.id = k.definition_id where o.user_id = ? and o.local_date = ? and o.outcome is null and o.status in ('scheduled','open')`).bind(user.id, localDate(user.timezone)).all()).results || [];
        const words = { walk: /(הליכה|ללכת|צעדים)/, run: /(ריצה|לרוץ)/, strength: /(כוח|משקולות)/, yoga: /יוגה/, pilates: /פילאטיס/, swim: /שחי/, bike: /אופניים/, dance: /ריקוד/, stretch: /מתיחות/, workout: /(אימון|כושר|להתאמן)/ }[mv.type] || /(תנועה|אימון)/;
        const hit = rows.find(r => words.test(r.title)); if (hit) report = { obligationId: hit.id, title: hit.title }; }
      return { items: uniq, source: voice ? 'voice' : a.source === 'coach' ? 'text' : a.source, report };
    },
    label: (a) => `לרשום: ${a.items.map(i => life.itemLabel(i).split(':')[0]).join(' · ')}${a.report ? ` · ולסמן "${a.report.title}"` : ''}`,
    detail: (a) => a.items.map(life.itemLabel).join('\n'),
    why: () => 'זה מה שהבנתי ממה שכתבת. אם משהו לא נכון, אפשר לדחות ולכתוב שוב, או לתקן אחר כך בציר הזמן.',
    async run(env, user, a) {
      const r = await life.record(env, user, a.items, { source: a.source });
      if (a.report) { try { await game.report(env, user, { obligationId: a.report.obligationId, outcome: 'success' }); r.reported = a.report.title; } catch { /* כבר דווח */ } }
      return { recorded: r.recorded.length, line: r.line, reported: r.reported || null, mealIds: r.recorded.filter(x => x.kind === 'meal' && x.id && !x.duplicate).map(x => x.id) };
    },
  },
  save_victory: {
    feature: 'life_log',
    describe: 'כשהיא מספרת על הצלחה שלא קשורה למשקל (אנרגיה, שינה, כוח, תנועה, ביטחון, התמדה, דאגה לעצמה, שקט, הרגלים, תמיכה) — להציע לשמור אותה כניצחון. args: {text: המשפט שלה, במילים שלה, category}. לא ממציאה הישגים, לא מנסחת מחדש, ולא שומרת הגבלה, דילוג על אוכל, פיצוי, אימון מופרז או מספר על הגוף.',
    validate(a) { const v = life.checkVictory(a.text, a.category); return v.ok ? { text: v.text, category: v.category } : null; },
    /* לא ממציאות: הניצחון חייב להופיע במילים שלה, באחת ההודעות האחרונות */
    async resolve(env, user, a) {
      const recent = (await env.DB.prepare(`select content from coach_messages where user_id = ? and role = 'user' and created_at > ? order by created_at desc limit 3`).bind(user.id, new Date(Date.now() - 24 * 3600000).toISOString()).all()).results || [];
      const toks = (x) => new Set(String(x).replace(/[^\u0590-\u05FFa-z0-9 ]/gi, ' ').split(/\s+/).filter(w => w.length > 1));
      const mine = recent.find(m => { const d = life.detectVictory(m.content); if (!d) return false; const A = toks(a.text), B = toks(m.content); const common = [...A].filter(w => B.has(w)).length; return A.size && common / A.size >= 0.6; });
      if (!mine) return null;
      const d = life.detectVictory(mine.content); return { text: d.text, category: a.category && life.VICTORY_CATS[a.category] ? a.category : d.category };
    },
    label: (a) => `לשמור כניצחון: "${a.text}"`,
    detail: (a) => `תחום: ${life.VICTORY_CATS[a.category]}. נשמר רק אצלך. אפשר לשתף עם הקבוצה אחר כך, אם תרצי.`,
    async run(env, user, a) { return { victoryId: await life.saveVictory(env, user, a, { source: 'coach' }) }; },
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
  let a = t.validate(args && typeof args === 'object' ? args : {}); if (!a) return null;
  if (t.resolve) { a = await t.resolve(env, user, a); if (!a) return null; }   // בדיקה מול הנתונים שלה (למשל: ההרגל קיים ועוד לא דווח)
  // לא מציעות שוב הרגל שנדחה בחודש האחרון או שלא עבד שלוש פעמים
  if (tool === 'create_challenge' && (await avoidSet(env, user.id)).has(itemKey(a))) return null;
  // מדיניות הרגלים: הצעה של המאמנת חייבת להיות חיובית וגמישה (caution לא מותר כאן), ולא הרגל שהוסר
  if (tool === 'create_challenge') { if (a.libraryId && MilaLibrary.isRetired(a.libraryId)) return null; if (!checkChallenge({ title: a.title, rule: a.rule }, { context: 'ai' }).allowed) return null; }
  // בלי נימוק אמיתי — הנימוק מגיע מהמנוע (למה דווקא זה, לפי מה שידוע עליה), לא מומצא
  if (tool === 'create_challenge' && !a.reason) { const rec = await recommend(env, user, { limit: 8 }).catch(() => ({ items: [] })); const m = (rec.items || []).find(i => i.libraryId && i.libraryId === a.libraryId); a.reason = m ? m.reason : 'צעד קטן שמתאים למיקוד שבחרת'; }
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
  return { id: row.id, messageId: row.message_id || null, tool: row.tool, status: row.status, label: t ? t.label(a) : row.tool, detail: t ? t.detail(a) : '', why: t && t.why ? t.why(a) : '', result, at: row.created_at || null, decidedAt: row.decided_at || null };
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
