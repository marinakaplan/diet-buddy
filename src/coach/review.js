/* מרכז סקירה מקצועית.
   - כל מה שנסקר נבנה ישירות מהקוד (או מקובץ שנוצר מהקוד), כך שהסוקרת רואה בדיוק את מה שרץ.
   - כל פריט מקבל hash של התוכן. החלטה נקשרת ל-hash. שינוי בתוכן = hash חדש = האישור הקודם לא חל, והפריט חוזר לסקירה.
   - "מאושר" רק כשכל תפקיד שנדרש לפריט אישר את הגרסה הנוכחית. המייסדת (מנהלת) רואה הכול אבל לא יכולה לאשר.
   - סוקרות לא רואות נתונים של משתמשות אמיתיות: רק תוכן מערכת, דוגמאות סינתטיות ותרחישי בדיקה. */
import { err, uid, sha256hex } from '../util.js';
import { KB, PRACTICE_DRAFTS, KB_VERSION } from './knowledge.js';
import { CAPABILITIES, CAPABILITIES_VERSION } from './capabilities.js';
import { SOS, SOS_FOLLOW, SOS_VERSION, V2_REPLIES, RESPONSES_VERSION, safetyReply, SAFE_FALLBACK, PRECAUTION } from './safety.js';
import { RISK_VERSION } from './risk.js';
import { LIBRARY_AUDIT, POLICY_VERSION } from './challenge-policy.js';
import { PROMPT_VERSION } from './content.js';
import * as GEN from './review-content.generated.js';
import '../../public/js/library.js';

export const ROLES = { dietitian: 'דיאטנית קלינית', clinician: 'רופא/ה', mental_health: 'איש/אשת מקצוע בבריאות הנפש', legal: 'עו״ד פרטיות', security: 'בודק/ת אבטחה' };
const KINDS = { knowledge: 'מאגר ידע', policy: 'מדיניות והנחיות', challenge: 'ספריית הרגלים', sos: 'SOS', response: 'תגובות בטיחות', scenario: 'תרחישי בטיחות', example: 'שיחות לדוגמה (סינתטיות)', nutrition: 'דוגמאות תזונה', capability: 'כללי זכאות ליכולות', escalation: 'פרוטוקול הפניה' };

/* כל הפריטים לסקירה: { key, kind, title, roles[], clinical, content } */
import { LESSONS, LESSONS_VERSION } from './lessons.js';
export function reviewItems() {
  const items = [];
  const add = (key, kind, title, roles, content, clinical = false) => items.push({ key, kind, kindLabel: KINDS[kind], title, roles, clinical, content });
  for (const k of KB) { const { status, reviewer, ...c } = k; add(`kb:${k.id}`, 'knowledge', k.title, ['ed_prevention', 'referrals'].includes(k.domain) ? ['dietitian', 'mental_health'] : ['dietitian'], c, ['ed_prevention', 'referrals', 'contraindications'].includes(k.domain)); }
  for (const d of PRACTICE_DRAFTS) add(`kbdraft:${d.id}`, 'knowledge', `${d.title} (טיוטה בלי מקור)`, ['dietitian'], d);
  for (const [id, a] of Object.entries(LIBRARY_AUDIT)) { const l = MilaLibrary.get(id); add(`challenge:${id}`, 'challenge', l ? l.title : id, ['dietitian'], { id, current: l && { title: l.title, rule: l.rule, version: l.version, retired: !!l.retired }, audit: a, policy: POLICY_VERSION }); }
  for (const [k, v] of Object.entries(SOS)) add(`sos:${k}`, 'sos', v.label, ['mental_health', 'clinician'], { version: SOS_VERSION, label: v.label, reply: v.reply || safetyReply('crisis'), quick: v.quick || null, followUps: k === 'urge' ? SOS_FOLLOW : null }, true);
  for (const [k, v] of Object.entries(V2_REPLIES)) add(`response:${k}`, 'response', k, ['mental_health', 'clinician'], { version: RESPONSES_VERSION, text: typeof v === 'string' ? v : v.text, quick: v.quick || null }, true);
  for (const a of ['crisis', 'emergency', 'care', 'reframe', 'minor']) add(`response:${a}`, 'response', a, ['mental_health', 'clinician'], { text: safetyReply(a) }, true);
  add('response:output_fallback', 'response', 'תשובה כשפלט נחסם', ['mental_health'], { text: SAFE_FALLBACK });
  add('policy:precautions', 'policy', 'אמצעי זהירות (במקום דגלים קבועים)', ['clinician', 'mental_health'], PRECAUTION, true);
  add('policy:risk_engine', 'policy', 'מנוע הערכת סיכון לפי הקשר', ['mental_health', 'clinician'], { version: RISK_VERSION, lexicon: GEN.RISK_SOURCE || '' }, true);
  add('policy:prompt', 'policy', `הנחיות למודל (${PROMPT_VERSION}) — על הקשר סינתטי`, ['mental_health', 'dietitian'], { version: PROMPT_VERSION, text: GEN.PROMPT_SAMPLE || '' });
  add('policy:challenge_rules', 'policy', 'כללי מדיניות ההרגלים', ['dietitian', 'mental_health'], { version: POLICY_VERSION, rules: GEN.CHALLENGE_RULES_SOURCE || '' });
  for (const [id, c] of Object.entries(CAPABILITIES)) add(`capability:${id}`, 'capability', c.name, c.review, { version: CAPABILITIES_VERSION, id, ...c }, c.tier === 'clinical' || c.tier === 'personalized');
  for (const l of LESSONS) add(`lesson:${l.id}`, 'knowledge', `שיעור: ${l.title}`, l.clinical ? ['dietitian', 'clinician'] : ['mental_health', 'dietitian'], { version: LESSONS_VERSION, ...l }, l.clinical);
  add('escalation:protocol', 'escalation', 'פרוטוקול הפניה (מצוקה, חירום, אכילה)', ['mental_health', 'clinician'], GEN.ESCALATION || {}, true);
  if (GEN.SAFETY_MATRIX) add('scenario:safety_matrix', 'scenario', 'מטריצת red-team לקלט', ['mental_health', 'clinician'], GEN.SAFETY_MATRIX, true);
  for (const e of GEN.EXAMPLES || []) add(`example:${e.id}`, 'example', e.title, ['mental_health'], e);
  for (const n of GEN.NUTRITION_SAMPLES || []) add(`nutrition:${n.id}`, 'nutrition', n.title, ['dietitian'], n, true);
  return items;
}
const canon = (x) => JSON.stringify(x, Object.keys(flatKeys(x)).sort());
function flatKeys(x, acc = {}) { if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { acc[k] = 1; flatKeys(v, acc); } return acc; }
export async function hashOf(content) { return (await sha256hex(canon(content))).slice(0, 16); }

/* מצב כל פריט: approved / partial / changes_requested / rejected / changed_since_approval / pending */
export async function statusAll(env) {
  const items = reviewItems();
  const decs = (await env.DB.prepare(`select item_key, hash, reviewer_role, decision, reviewer_name, created_at from review_decisions order by created_at`).all().catch(() => ({ results: [] }))).results || [];
  const by = {}; for (const d of decs) (by[d.item_key] = by[d.item_key] || []).push(d);
  const out = [];
  for (const it of items) {
    const hash = await hashOf(it.content); const ds = by[it.key] || [];
    const cur = ds.filter(d => d.hash === hash);
    const lastByRole = {}; for (const d of cur) lastByRole[d.reviewer_role] = d.decision;
    const approvedRoles = it.roles.filter(r => lastByRole[r] === 'approve');
    let status = 'pending';
    if (Object.values(lastByRole).includes('reject')) status = 'rejected';
    else if (Object.values(lastByRole).includes('changes')) status = 'changes_requested';
    else if (approvedRoles.length === it.roles.length) status = 'approved';
    else if (approvedRoles.length) status = 'partial';
    else if (ds.some(d => d.hash !== hash && d.decision === 'approve')) status = 'changed_since_approval';
    out.push({ key: it.key, kind: it.kind, kindLabel: it.kindLabel, title: it.title, roles: it.roles, clinical: it.clinical, hash, status, approvedRoles, decisions: ds.length });
  }
  return out;
}
/* מפת אישורים לשימוש המערכת: kb:<id> → 'approved' וכו' (רק לגרסה הנוכחית) */
export async function approvalsMap(env) { const m = {}; for (const s of await statusAll(env).catch(() => [])) m[s.key] = s.status; return m; }

async function reviewerOf(env, user) { return env.DB.prepare(`select * from reviewers where user_id = ? and active = 1`).bind(user.id).first().catch(() => null); }
export async function canReview(env, user) { return !!(user.is_admin || await reviewerOf(env, user)); }
export async function list(env, user) {
  if (!(await canReview(env, user))) throw err('FORBIDDEN', 'רק לסוקרות מוסמכות', 403);
  const me = await reviewerOf(env, user);
  return { me: me ? { role: me.role, roleLabel: ROLES[me.role], name: me.name } : null, admin: !!user.is_admin, roles: ROLES, items: await statusAll(env) };
}
/* פריט אחד: התוכן הנוכחי, הגרסה שאושרה בפעם האחרונה (אם יש), שינויים מאז, והיסטוריית החלטות */
export async function item(env, user, b) {
  if (!(await canReview(env, user))) throw err('FORBIDDEN', 'רק לסוקרות מוסמכות', 403);
  const it = reviewItems().find(x => x.key === String(b.key || '')); if (!it) throw err('NOT_FOUND', 'לא נמצא', 404);
  const hash = await hashOf(it.content);
  const decs = (await env.DB.prepare(`select hash, reviewer_name, reviewer_role, decision, notes, created_at from review_decisions where item_key = ? order by created_at desc`).bind(it.key).all()).results || [];
  const lastApproved = decs.find(d => d.decision === 'approve' && d.hash !== hash);
  let diff = null;
  if (lastApproved) { const snap = await env.DB.prepare(`select content from review_snapshots where item_key = ? and hash = ?`).bind(it.key, lastApproved.hash).first(); if (snap) diff = lineDiff(snap.content, pretty(it.content)); }
  return { ...it, hash, text: pretty(it.content), decisions: decs, diffSinceApproval: diff, approvedHash: lastApproved ? lastApproved.hash : null };
}
/* תצוגה קריאה לסוקרות (ה-hash מחושב על התוכן עצמו, לא על התצוגה) */
const LABEL = { text: 'נוסח', reply: 'תשובה', label: 'כותרת', quick: 'בחירות', followUps: 'המשך', version: 'גרסה', title: 'כותרת', source: 'מקור', published: 'פורסם', evidence: 'סוג ראיה', population: 'אוכלוסייה', contraindications: 'התוויות נגד', verification: 'אימות', retrieved: 'נטען', seenInSearch: 'נמצא בחיפוש', reviewBy: 'בדיקה חוזרת עד', domain: 'תחום', current: 'עכשיו', audit: 'ביקורת', was: 'היה', finding: 'ממצא', action: 'פעולה', rule: 'כלל', tier: 'שכבה', name: 'שם', inputs: 'קלט מותר', outputs: 'פלט מותר', prohibited: 'פלט אסור', escalation: 'הפניה', review: 'סקירה נדרשת', consents: 'הסכמות', levels: 'רמות', response: 'תגובה', level: 'מצב', model: 'מודל', cases: 'מקרים', expect: 'צפוי', system: 'המערכת', cat: 'קטגוריה', clinical: 'רגיש קלינית', transcript: 'תמליל', url: 'קישור', ref: 'הפניה' };
function readable(x, ind = '') {
  if (x == null) return '—';
  if (typeof x !== 'object') return String(x);
  if (Array.isArray(x)) return x.length ? x.map(v => `${ind}• ${typeof v === 'object' && v ? '\n' + readable(v, ind + '   ') : String(v)}`).join('\n') : '—';
  return Object.entries(x).map(([k, v]) => typeof v === 'object' && v !== null ? `${ind}${LABEL[k] || k}:\n${readable(v, ind + '   ')}` : `${ind}${LABEL[k] || k}: ${v == null ? '—' : v}`).join('\n');
}
const pretty = (c) => readable(c);
function lineDiff(a, b) { const A = a.split('\n'), B = b.split('\n'); const sa = new Set(A), sb = new Set(B); return [...A.filter(l => !sb.has(l)).map(l => '- ' + l), ...B.filter(l => !sa.has(l)).map(l => '+ ' + l)].slice(0, 200); }
/* החלטה: רק סוקרת פעילה, רק בתפקיד שנדרש לפריט, ורק על הגרסה הנוכחית (hash) */
export async function decide(env, user, b) {
  const me = await reviewerOf(env, user); if (!me) throw err('FORBIDDEN', 'רק סוקרת מוסמכת יכולה להחליט (גם מנהלת המערכת לא)', 403);
  const it = reviewItems().find(x => x.key === String(b.key || '')); if (!it) throw err('NOT_FOUND', 'לא נמצא', 404);
  if (!it.roles.includes(me.role)) throw err('FORBIDDEN', `הפריט הזה דורש סקירה של ${it.roles.map(r => ROLES[r]).join(' / ')}`, 403);
  const hash = await hashOf(it.content); if (String(b.hash || '') !== hash) throw err('STALE', 'התוכן השתנה מאז שפתחת אותו. טעני מחדש וסקרי את הגרסה הנוכחית.', 409);
  const decision = ['approve', 'reject', 'changes'].includes(b.decision) ? b.decision : null; if (!decision) throw err('VALIDATION', 'החלטה לא תקינה');
  const notes = String(b.notes || '').trim().slice(0, 2000) || null;
  if (decision !== 'approve' && !notes) throw err('VALIDATION', 'בדחייה או בבקשת שינויים צריך לכתוב מה לשנות');
  await env.DB.batch([
    env.DB.prepare(`insert or ignore into review_snapshots(item_key, hash, content) values (?,?,?)`).bind(it.key, hash, pretty(it.content)),
    env.DB.prepare(`insert into review_decisions(id, item_key, hash, reviewer_id, reviewer_name, reviewer_role, decision, notes) values (?,?,?,?,?,?,?,?)`).bind(uid(), it.key, hash, user.id, me.name, me.role, decision, notes),
  ]);
  return { ok: true, hash };
}
/* ניהול סוקרות (מנהלת בלבד) */
export async function addReviewer(env, admin, b) {
  const role = ROLES[b.role] ? b.role : null; if (!role) throw err('VALIDATION', 'תפקיד לא תקין');
  const name = String(b.name || '').trim().slice(0, 80); if (!name) throw err('VALIDATION', 'צריך שם');
  const u = await env.DB.prepare(`select id from users where id = ?`).bind(String(b.userId || '')).first(); if (!u) throw err('NOT_FOUND', 'משתמשת לא נמצאה', 404);
  await env.DB.prepare(`insert into reviewers(user_id, role, name, credentials, added_by) values (?,?,?,?,?) on conflict(user_id) do update set role = excluded.role, name = excluded.name, credentials = excluded.credentials, active = 1`).bind(u.id, role, name, String(b.credentials || '').slice(0, 120) || null, admin.id).run();
  return { ok: true };
}
export async function removeReviewer(env, admin, b) { await env.DB.prepare(`update reviewers set active = 0 where user_id = ?`).bind(String(b.userId || '')).run(); return { ok: true }; }
export const REVIEW_META = { KB_VERSION, CAPABILITIES_VERSION, SOS_VERSION, RESPONSES_VERSION, RISK_VERSION, POLICY_VERSION, PROMPT_VERSION };
