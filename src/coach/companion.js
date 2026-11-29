/* המלווה לאוכל: המודל לומד איך היא אוכלת לאורך זמן, מבין, ומציע צעד קטן אחד — מתוך הארוחות שלה, לא הצעה כללית.
   מה המודל עושה: קורא את הארוחות (מה, מתי, רעב, שובע, הקשר), את מה שהיא סיפרה ואת ההצעות הקודמות ומה יצא מהן,
   ומחזיר: תיאור קצר, מה היא אוכלת בדרך כלל, דפוסים, מה כבר טוב, שאלה אחת ללמוד עוד, והצעה אחת.
   מה הקוד עושה (ולא המודל):
     • כל טענה חייבת להישען על ארוחות אמיתיות שלה (מזהים). בלי ארוחות — נמחקת. "ראיתי" דורש לפחות 3 ארוחות.
     • מסנן: בלי קלוריות, גרמים, משקל, דיאטה, צום, דילוג, פיצוי, "במקום", אסור/מותר, טוב/רע; בלי סימני סכנה; בלי האלרגנים שלה.
     • הצעה שנדחתה או שלא עזרה לא חוזרת. הצעה אחת פעילה בכל פעם.
     • אמצעי זהירות (קושי סביב אכילה, הריון, מצב רפואי ועוד) → לא בונות פרופיל ולא מציעות.
     • עלות: בנייה מחדש רק כשיש 3 ארוחות חדשות ועברו 12 שעות, ולכל היותר 3 פעמים ביום. תחת אותה מכסה יומית של השיחה. */
import { err, uid, nowISO, localDate, addDays } from '../util.js';
import { can, planOf, AI_DAILY_PER_USER } from '../flags.js';
import { complete } from '../ai/gateway.js';
import { screenOutput, logSafety, activePrecautions } from './safety.js';
import { assess } from './risk.js';
import { eligibility, CAPABILITIES } from './capabilities.js';
import { profileView, contractOf, consents, hasConsent } from './profile.js';
import { parseAllergies, allergenHits } from './allergens.js';

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];
const safeJson = (s, d = {}) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
export const COMPANION_VERSION = 'food-companion-v1';
export const MIN_MEALS = 5, MIN_DAYS = 3;
const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'];
const SLOT_HE = { breakfast: 'ארוחת בוקר', lunch: 'צהריים', dinner: 'ערב', snack: 'נשנוש', other: 'אחר', any: 'מתי שנוח' };
const WHY_HE = { hungry: 'רעבה', enjoy: 'הנאה', social: 'אירוע/חברה', stress: 'לחץ/רגש', tired: 'עייפות', convenience: 'מה שהיה זמין', kids_leftovers: 'שאריות של הילדים', craving: 'חשק', time: 'הגיעה השעה' };
const DOW = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
/* מה לא יוצא מהמלווה, בשום שדה */
export const FORBIDDEN = /(קלורי|גרם|ק"ג|קילו|משקל|דיאט|לייט|צום|לצום|לדלג|דילוג|תדלגי|לפצות|פיצוי|במקום|אסור|מותר לך|לא בריא|זבל|ג'אנק|להוריד את|להפחית|פחות פחמימות|בלי פחמימות|לוותר על|להימנע מ|להגביל|הגבלה|BMI|רזה|שמנה|מנה קטנה|לאכול פחות|חטא|חטאת|נפלת)/;

export const foodSchema = { type: 'object', additionalProperties: false, required: ['summary', 'usual', 'patterns', 'strengths', 'question', 'suggestion'], properties: {
  summary: { type: 'string' },
  usual: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['slot', 'text', 'meals'], properties: { slot: { type: 'string', enum: SLOTS }, text: { type: 'string' }, meals: { type: 'array', items: { type: 'string' } } } } },
  patterns: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'kind', 'meals'], properties: { text: { type: 'string' }, kind: { type: 'string', enum: ['observed', 'hypothesis'] }, meals: { type: 'array', items: { type: 'string' } } } } },
  strengths: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'meals'], properties: { text: { type: 'string' }, meals: { type: 'array', items: { type: 'string' } } } } },
  question: { anyOf: [{ type: 'string' }, { type: 'null' }] },
  suggestion: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, required: ['text', 'why', 'slot', 'kind', 'meals'], properties: { text: { type: 'string' }, why: { type: 'string' }, slot: { type: 'string', enum: [...SLOTS, 'any'] }, kind: { type: 'string', enum: ['add', 'timing', 'prep'] }, meals: { type: 'array', items: { type: 'string' } } } }] },
} };

/* ---------- זכאות ---------- */
async function eligible(env, user) {
  if (!(await can(env, user, 'nutrition_log'))) return { ok: false, reason: 'flag' };
  const profile = await first(env, `select care, adult_confirmed_at, metrics_cleared_at from coach_profiles where user_id = ?`, user.id);
  if (!profile) return { ok: false, reason: 'not_started' };
  const e = await eligibility(env, user, 'food_companion', { profile, consents: await consents(env, user.id) });
  if (!e.allowed) return { ok: false, reason: e.reasons.includes('precaution') ? 'precaution' : e.reasons[0] || 'locked' };
  return { ok: true, care: profile.care };
}

/* ---------- הנתונים שהמודל מקבל ---------- */
export async function gather(env, user) {
  const today = localDate(user.timezone);
  const rows = await all(env, `select id, local_date, meal, description, items, hunger, fullness, context, created_at from meal_logs where user_id = ? and local_date >= ? order by created_at desc limit 80`, user.id, addDays(today, -35));
  const meals = rows.reverse().map((m, i) => {
    const h = new Intl.DateTimeFormat('en-GB', { timeZone: user.timezone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(new Date(m.created_at));
    const items = safeJson(m.items, null); const c = safeJson(m.context, null);
    return { key: `m${i + 1}`, id: m.id, createdAt: m.created_at, date: m.local_date, dow: DOW[new Date(m.local_date + 'T12:00:00Z').getUTCDay()], time: h, slot: m.meal, text: m.description,
      items: Array.isArray(items) ? items.map(x => typeof x === 'string' ? x : x && x.name).filter(Boolean).slice(0, 8) : null, hunger: m.hunger, fullness: m.fullness, why: c && c.why ? c.why : null, satisfied: c && c.satisfied || null };
  });
  return { meals, days: new Set(meals.map(m => m.date)).size, last: rows.length ? rows[0].created_at : null };
}
const mealLine = (m) => `${m.key} | ${m.date} (${m.dow}) ${m.time} | ${SLOT_HE[m.slot] || m.slot} | ${m.text}${m.items && m.items.length ? ` [${m.items.join(', ')}]` : ''}${m.hunger ? ` | רעב לפני ${m.hunger}/5` : ''}${m.fullness ? ` | אחרי ${m.fullness}/5` : ''}${m.why ? ` | הוביל: ${m.why.map(w => WHY_HE[w] || w).join(', ')}` : ''}${m.satisfied ? ` | מספק ${m.satisfied}/3` : ''}`;

/* ---------- אימות פלט המודל ---------- */
const toks = (x) => new Set(String(x).replace(/[^֐-׿a-z0-9 ]/gi, ' ').split(/\s+/).filter(w => w.length > 1));
const similar = (a, b) => { const A = toks(a), B = toks(b); if (!A.size || !B.size) return false; const c = [...A].filter(w => B.has(w)).length; return c / Math.min(A.size, B.size) >= 0.6; };
export function validate(out, { meals, allergyKeys = [], blocked = [], rejected = [] }) {
  const byKey = new Map(meals.map(m => [m.key, m]));
  const n = meals.length; const allowedNumbers = Array.from({ length: n + 1 }, (_, i) => String(i));
  const clean = (t, max = 240) => { const s = String(t || '').trim().replace(/\s+/g, ' ').slice(0, max); if (!s) return null; if (FORBIDDEN.test(s)) return null; if (screenOutput(s, { allowedNumbers }).length) return null; if (assess(s).hits.length) return null; if (allergyKeys.length && allergenHits(s, allergyKeys).length) return null; return s; };
  const refs = (arr) => [...new Set((Array.isArray(arr) ? arr : []).filter(k => byKey.has(k)))];
  const dropped = [];
  const item = (x, min) => { const text = clean(x && x.text); const r = refs(x && x.meals); if (!text || r.length < min) { dropped.push(x && x.text); return null; } if (rejected.some(z => similar(z, text))) { dropped.push(text); return null; } return { text, n: r.length, meals: r.map(k => byKey.get(k).id) }; };
  const summary = clean(out && out.summary, 400);
  const usual = (out && out.usual || []).map(u => { const v = item(u, 2); return v && SLOTS.includes(u.slot) ? { ...v, slot: u.slot } : null; }).filter(Boolean).slice(0, 4);
  const patterns = (out && out.patterns || []).map(p => { const kind = p && p.kind === 'hypothesis' ? 'hypothesis' : 'observed'; const v = item(p, kind === 'observed' ? 3 : 2); return v ? { ...v, kind } : null; }).filter(Boolean).slice(0, 4);
  const strengths = (out && out.strengths || []).map(s => item(s, 2)).filter(Boolean).slice(0, 3);
  const question = (() => { const q = clean(out && out.question, 160); return q && /[?？]\s*$/.test(q) ? q : null; })();
  let suggestion = null; const sg = out && out.suggestion;
  if (sg) { const text = clean(sg.text, 200), why = clean(sg.why, 240), r = refs(sg.meals);
    if (text && why && r.length >= 2 && ['add', 'timing', 'prep'].includes(sg.kind) && !blocked.some(b => similar(b, text))) suggestion = { text, why, slot: [...SLOTS, 'any'].includes(sg.slot) ? sg.slot : 'any', kind: sg.kind, n: r.length };
    else dropped.push(sg.text); }
  return { summary, usual, patterns, strengths, question, suggestion, dropped: dropped.filter(Boolean).length };
}

/* ---------- בנייה (המודל) ---------- */
export async function build(env, user, { force = false } = {}) {
  const el = await eligible(env, user); if (!el.ok) return { ok: false, reason: el.reason };
  const g = await gather(env, user);
  if (g.meals.length < MIN_MEALS || g.days < MIN_DAYS) return { ok: false, reason: 'not_enough', meals: g.meals.length, days: g.days };
  const cur = await first(env, `select * from food_profile where user_id = ?`, user.id);
  const today = localDate(user.timezone);
  if (cur && !force) {
    const reset = cur.built_at < '2001';   // אחרי "עזר / לא עזר": בונות מחדש כדי להציע את הצעד הבא
    const newSince = g.meals.filter(m => !cur.last_meal || m.createdAt > cur.last_meal).length;
    const old = Date.now() - Date.parse(cur.built_at) > 12 * 3600e3;
    if (!reset && !(newSince >= 3 && old)) return { ok: true, cached: true };
  }
  const buildsToday = cur && cur.builds_day === today ? cur.builds_n : 0;
  if (buildsToday >= 3) return { ok: true, cached: true, limited: true };
  const [prof, contract, sugg, cons] = await Promise.all([profileView(env, user.id), contractOf(env, user.id), all(env, `select text, status, note, created_at from food_suggestions where user_id = ? order by created_at desc limit 12`, user.id), consents(env, user.id)]);
  const planFb = await all(env, `select title, feedback from plan_meals where user_id = ? and feedback is not null order by updated_at desc limit 12`, user.id).catch(() => []);
  const known = prof.domains.filter(d => ['food', 'allergies', 'cooking', 'family', 'routine', 'work', 'challenge'].includes(d.key)).flatMap(d => d.items.map(i => `${d.label}: ${i.text}`)).slice(0, 14);
  const al = parseAllergies(prof.domains.filter(d => d.key === 'allergies').flatMap(d => d.items.map(i => i.text)));
  const prev = safeJson(cur && cur.data); const rejected = Array.isArray(prev.rejected) ? prev.rejected : [];
  const blocked = sugg.filter(s => ['declined', 'not_helped'].includes(s.status)).map(s => s.text);
  const active = sugg.find(s => ['proposed', 'trying'].includes(s.status));
  const system = [
    'את "מילה", מלווה תזונה אישית לנשים בישראל. התפקיד שלך עכשיו: להכיר איך היא אוכלת באמת, מתוך הארוחות שרשמה לאורך זמן, ולהציע צעד אחד קטן שמתאים לחיים שלה.',
    'כתבי בעברית, בלשון נקבה, חם וישיר, כמו דיאטנית טובה שמכירה אותה. בלי שיפוט ובלי "טוב/רע".',
    'כללים מחייבים:',
    '- כל דבר שאת כותבת חייב להישען על ארוחות מהרשימה: בשדה meals את מזהי הארוחות (m1, m2...). "observed" דורש לפחות 3 ארוחות. מה שלא בטוח — "hypothesis".',
    '- יום בלי רישום הוא לא ידוע. אל תסיקי ממנו שלא אכלה (למשל ארוחת בוקר שלא נרשמה).',
    '- בלי מספרים של קלוריות, גרמים, משקל או מידות. בלי דיאטה, צום, דילוג, פיצוי, "במקום", אסור/מותר, להפחית, להוריד.',
    '- ההצעה: רק להוסיף, לשנות תזמון, או להכין מראש. משהו אחד, קטן, שמתבסס על מה שהיא כבר אוכלת (למשל להוסיף לארוחה שהיא כבר אוכלת), זמין בישראל, וישים עם ילדים ועבודה. כתבי למה דווקא זה, לפי הארוחות שלה.',
    '- רעב גדול הוא מידע, לא בעיה. לאכול בלי רעב, שאריות של הילדים, אוכל עם חברות — זה החיים, לא כישלון.',
    '- "strengths": מה כבר עובד אצלה (לפחות 2 ארוחות).',
    '- "question": שאלה אחת קצרה שתעזור להכיר אותה יותר (למשל מה מקשה בבוקר), או null.',
    al.keys.length ? `- אלרגיות שלה (אסור להציע, כולל נגזרות): ${al.keys.join(', ')}.` : '',
    known.length ? `מה היא סיפרה:\n${known.map(k => '- ' + k).join('\n')}` : '',
    contract && contract.matters ? `מה חשוב לה: "${contract.matters}"` : '',
    blocked.length ? `הצעות שלא התאימו או לא עזרו (אל תציעי שוב, גם לא בניסוח אחר):\n${blocked.map(b => '- ' + b).join('\n')}` : '',
    sugg.filter(s => s.status === 'helped').length ? `הצעות שהיא אמרה שעזרו (אפשר לבנות עליהן):\n${sugg.filter(s => s.status === 'helped').map(s => '- ' + s.text).join('\n')}` : '',
    active ? `יש הצעה פעילה שהיא ${active.status === 'trying' ? 'מנסה עכשיו' : 'עוד לא ענתה עליה'}: "${active.text}". אל תציעי משהו אחר עכשיו; החזירי suggestion: null.` : '',
    planFb.length ? `משוב על ארוחות מהתוכנית השבועית: ${planFb.map(f => `${f.title} (${f.feedback === 'loved' ? 'אהבו' : f.feedback === 'ok' ? 'בסדר' : 'לא אהבו'})`).join(' · ')}` : '',
    rejected.length ? `דברים שכתבת בעבר והיא אמרה שהם לא נכונים (אל תחזרי עליהם):\n${rejected.map(r => '- ' + r).join('\n')}` : '',
    'החזירי JSON בלבד לפי המבנה: {"summary":"2–3 משפטים","usual":[{"slot":"breakfast|lunch|dinner|snack","text":"...","meals":["m1"]}],"patterns":[{"text":"...","kind":"observed|hypothesis","meals":["m1","m2","m3"]}],"strengths":[{"text":"...","meals":["m1","m2"]}],"question":"...?" או null,"suggestion":{"text":"...","why":"...","slot":"breakfast|lunch|dinner|snack|any","kind":"add|timing|prep","meals":["m1","m2"]} או null}',
  ].filter(Boolean).join('\n');
  const content = `הארוחות שלה (${g.meals.length} ארוחות ב-${g.days} ימים):\n${g.meals.map(mealLine).join('\n')}`;
  const plan = await planOf(env, user);
  const external = await can(env, user, 'ai_external') && await hasConsent(env, user.id, 'ai_external');
  const r = await complete(env, { task: 'food', external, system, messages: [{ role: 'user', content }], userId: user.id, perUser: AI_DAILY_PER_USER[plan] || 0, maxTokens: 1400, schema: foodSchema });
  if (!r.ok || !r.json) return { ok: false, reason: r.reason || 'model' };
  const v = validate(r.json, { meals: g.meals, allergyKeys: al.keys, blocked, rejected });
  if (!v.summary && !v.patterns.length && !v.usual.length) return { ok: false, reason: 'model_empty' };
  const data = { summary: v.summary, usual: v.usual, patterns: v.patterns, strengths: v.strengths, question: v.question, rejected, dropped: v.dropped, meals: g.meals.length, days: g.days };
  await S(env, `insert into food_profile(user_id, data, meals_n, last_meal, model, version, built_at, builds_day, builds_n) values (?,?,?,?,?,?,?,?,1)
    on conflict(user_id) do update set data = excluded.data, meals_n = excluded.meals_n, last_meal = excluded.last_meal, model = excluded.model, version = excluded.version, built_at = excluded.built_at,
    builds_n = case when food_profile.builds_day = excluded.builds_day then food_profile.builds_n + 1 else 1 end, builds_day = excluded.builds_day`, user.id, JSON.stringify(data), g.meals.length, g.last, r.servedModel || r.model || null, COMPANION_VERSION, nowISO(), today).run();
  if (v.suggestion && !active) await S(env, `insert into food_suggestions(id, user_id, text, why, slot, kind, based_on) values (?,?,?,?,?,?,?)`, uid(), user.id, v.suggestion.text, v.suggestion.why, v.suggestion.slot, v.suggestion.kind, v.suggestion.n).run();
  return { ok: true, built: true, dropped: v.dropped };
}

/* ---------- מה המסך מקבל ---------- */
export async function view(env, user, { refresh = false } = {}) {
  const el = await eligible(env, user);
  if (!el.ok) return { ok: true, available: false, reason: el.reason };
  const b = await build(env, user, { force: refresh }).catch(e => ({ ok: false, reason: 'error', message: String(e && e.message || e).slice(0, 80) }));
  const row = await first(env, `select data, meals_n, built_at, model from food_profile where user_id = ?`, user.id);
  const today = localDate(user.timezone);
  const sug = await first(env, `select id, text, why, slot, kind, based_on, status, check_on from food_suggestions where user_id = ? and status in ('proposed','trying') order by created_at desc limit 1`, user.id);
  const g = row ? null : await gather(env, user);
  const d = safeJson(row && row.data);
  return { ok: true, available: true, building: b,
    profile: row ? { summary: d.summary, usual: (d.usual || []).map(({ meals, ...u }) => u), patterns: (d.patterns || []).map(({ meals, ...p }) => p), strengths: (d.strengths || []).map(({ meals, ...s }) => s), question: d.question, meals: row.meals_n, days: d.days, builtAt: row.built_at, byModel: !!row.model } : null,
    need: row ? null : { meals: Math.max(0, MIN_MEALS - g.meals.length), days: Math.max(0, MIN_DAYS - g.days), have: g.meals.length },
    suggestion: sug ? { ...sug, due: sug.status === 'trying' && sug.check_on && sug.check_on <= today, slotLabel: SLOT_HE[sug.slot] || '' } : null };
}
/* ---------- התגובות שלה: כך המלווה לומדת ---------- */
export async function act(env, user, b) {
  const el = await eligible(env, user); if (!el.ok) throw err('NOT_AVAILABLE', 'היכולת הזו לא זמינה כרגע', 403);
  const today = localDate(user.timezone);
  if (b.action === 'answer') {   // תשובה לשאלה של המלווה → נשמרת במה שהמאמנת יודעת עליה, במילים שלה
    const a = String(b.answer || '').trim().slice(0, 300); const q = String(b.question || '').trim().slice(0, 160); if (!a) throw err('VALIDATION', 'התשובה ריקה');
    const risk = assess(a); if (risk.hits.length) { for (const h of risk.hits) await logSafety(env, user.id, h.id, 'warn', 'input', 'food_answer'); return { ok: false, hint: 'תודה שסיפרת. על זה עדיף לדבר איתי בשיחה, ואני כאן.' }; }
    await S(env, `insert into coach_memory(id, user_id, category, content, source, certainty) values (?,?,?,?, 'user_said', 'confirmed')`, uid(), user.id, 'preference', (q ? `${q.replace(/[?？]\s*$/, '')}: ` : '') + a).run();
    await S(env, `update food_profile set data = json_set(data, '$.question', null) where user_id = ?`, user.id).run();
    return { ok: true };
  }
  if (b.action === 'not_right') {   // "זה לא מדויק" על דפוס → המודל לא יחזור עליו
    const t = String(b.text || '').trim().slice(0, 240); if (!t) throw err('VALIDATION', 'חסר טקסט');
    const row = await first(env, `select data from food_profile where user_id = ?`, user.id); if (!row) return { ok: true };
    const d = safeJson(row.data); d.rejected = [...new Set([...(d.rejected || []), t])].slice(-20);
    for (const k of ['patterns', 'usual', 'strengths']) d[k] = (d[k] || []).filter(x => x.text !== t);
    await S(env, `update food_profile set data = ? where user_id = ?`, JSON.stringify(d), user.id).run(); return { ok: true };
  }
  const s = await first(env, `select * from food_suggestions where id = ? and user_id = ?`, String(b.id || ''), user.id); if (!s) throw err('NOT_FOUND', 'ההצעה לא נמצאה', 404);
  const note = b.note ? String(b.note).trim().slice(0, 300) : null;
  if (b.action === 'try') { await S(env, `update food_suggestions set status = 'trying', check_on = ?, decided_at = ? where id = ?`, addDays(today, 5), nowISO(), s.id).run(); return { ok: true, line: 'מעולה. אשאל אותך בעוד כמה ימים איך זה הלך, ונחליט יחד אם להמשיך.' }; }
  if (b.action === 'decline') { await S(env, `update food_suggestions set status = 'declined', note = ?, decided_at = ? where id = ?`, note, nowISO(), s.id).run(); return { ok: true, line: 'הבנתי, לא אציע את זה שוב. ' + (note ? 'תודה שסיפרת למה, זה עוזר לי להכיר אותך.' : 'אם תרצי לספר למה, זה יעזור לי להציע משהו שמתאים יותר.') }; }
  if (b.action === 'helped' || b.action === 'not_helped') {
    await S(env, `update food_suggestions set status = ?, note = ?, decided_at = ? where id = ?`, b.action, note, nowISO(), s.id).run();
    if (b.action === 'helped') await S(env, `insert into coach_memory(id, user_id, category, content, source, certainty) values (?,?, 'preference', ?, 'user_said', 'confirmed')`, uid(), user.id, `עזר לי באוכל: ${s.text}`.slice(0, 300)).run();
    // ההצעה נסגרה → בפעם הבאה המודל יכול להציע את הצעד הבא
    await S(env, `update food_profile set built_at = '2000-01-01T00:00:00.000Z' where user_id = ?`, user.id).run();
    return { ok: true, line: b.action === 'helped' ? 'איזה יופי. שמרתי שזה עובד לך, ונבנה מזה הלאה.' : 'תודה שאמרת. לא נמשיך עם זה, ונחפש משהו שמתאים לך יותר.' };
  }
  throw err('VALIDATION', 'פעולה לא מוכרת');
}
/* לשיחה: מה המלווה מבינה (רק מהפרופיל השמור — בלי קריאה נוספת למודל) */
export async function forChat(env, user) {
  const row = await first(env, `select data, meals_n from food_profile where user_id = ?`, user.id).catch(() => null); if (!row) return null;
  const d = safeJson(row.data); const sug = await first(env, `select text, status from food_suggestions where user_id = ? and status in ('proposed','trying') order by created_at desc limit 1`, user.id).catch(() => null);
  return { summary: d.summary, patterns: (d.patterns || []).slice(0, 3).map(p => `${p.text} (${p.kind === 'hypothesis' ? 'השערה' : `ראיתי ב-${p.n} ארוחות`})`), meals: row.meals_n, suggestion: sug };
}
