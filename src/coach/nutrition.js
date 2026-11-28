/* תזונה: יומן, ארוחות שמורות, תמונה → רכיבים (נעול), תכנון (נעול), מדדי גוף (נעול + אישור מקצועי לכל משתמשת).
   עקרונות: הערכות ולא מדידות; אין אוכל "טוב/רע"; אין קלוריות או ערכים תזונתיים (nutrition_estimates לא ממומש);
   תמונה לא נשמרת — רק הרכיבים שהמשתמשת אישרה. מי שסומן אצלה דגל זהירות (הפרעת אכילה, הריון, מצב רפואי) לא מקבלת תכנון. */
import { err, uid, nowISO, localDate, addDays } from '../util.js';
import { can } from '../flags.js';
import { complete } from '../ai/gateway.js';
import { visionSchema, plateSchema } from '../ai/schemas.js';
import { screenOutput, logSafety, assess, activePrecautions } from './safety.js';
import { CAPABILITIES } from './capabilities.js';
import { hasConsent, profileView } from './profile.js';
import { kbById } from './content.js';

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];
const MEALS = new Set(['breakfast', 'lunch', 'dinner', 'snack', 'other']);
const safe = (s, d = {}) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
async function need(env, user, key) { if (!(await can(env, user, key))) throw err('NOT_AVAILABLE', 'היכולת הזו עוד לא פתוחה אצלך', 403); }
const careOf = async (env, userId) => safe(((await first(env, `select care from coach_profiles where user_id = ?`, userId)) || {}).care);

/* ---------- ארוחות שמורות ---------- */
export async function savedList(env, user) { await need(env, user, 'nutrition_log'); return { items: await all(env, `select id, name, description, meal, uses from saved_meals where user_id = ? order by uses desc, created_at desc limit 30`, user.id) }; }
export async function savedAdd(env, user, b) {
  await need(env, user, 'nutrition_log');
  const name = String(b.name || '').trim().slice(0, 60); const description = String(b.description || '').trim().slice(0, 300);
  if (!name || !description) throw err('VALIDATION', 'צריך שם ותיאור');
  const n = (await first(env, `select count(*) as n from saved_meals where user_id = ?`, user.id)).n; if (n >= 30) throw err('VALIDATION', 'אפשר לשמור עד 30 ארוחות');
  const id = uid(); await S(env, `insert into saved_meals(id, user_id, name, description, meal) values (?,?,?,?,?)`, id, user.id, name, description, MEALS.has(b.meal) ? b.meal : null).run();
  return { ok: true, id };
}
export async function savedUse(env, user, b) {
  await need(env, user, 'nutrition_log');
  const s = await first(env, `select * from saved_meals where id = ? and user_id = ?`, String(b.id || ''), user.id); if (!s) throw err('NOT_FOUND', 'לא נמצא', 404);
  const id = uid();
  await env.DB.batch([S(env, `insert into meal_logs(id, user_id, local_date, meal, description, input, source, saved_meal_id) values (?,?,?,?,?, 'text', 'saved', ?)`, id, user.id, localDate(user.timezone), MEALS.has(b.meal) ? b.meal : s.meal || 'other', s.description, s.id),
    S(env, `update saved_meals set uses = uses + 1 where id = ?`, s.id)]);
  return { ok: true, id };
}
export async function savedDelete(env, user, b) { await need(env, user, 'nutrition_log'); await S(env, `delete from saved_meals where id = ? and user_id = ?`, String(b.id || ''), user.id).run(); return { ok: true }; }

/* ---------- תמונה → רכיבים (נעול עד בדיקה מקצועית). התמונה לא נשמרת. ---------- */
const PLATE_GROUPS = ['veg', 'fruit', 'whole_grains', 'grains', 'legumes', 'protein', 'dairy', 'healthy_fat', 'sweet'];
async function externalOk(env, user) { return (await can(env, user, 'ai_external')) && (await hasConsent(env, user.id, 'ai_external')); }
export async function mealPhoto(env, user, b) {
  await need(env, user, 'nutrition_photo');
  if (!(await hasConsent(env, user.id, 'meal_photos'))) throw err('CONSENT', 'צריך לאשר ניתוח תמונות בהגדרות המאמנת', 403);
  // אמצעי זהירות פעיל (למשל סימן לקושי סביב אכילה): בלי ניתוח צלחות — רק רישום במילים
  const pre = activePrecautions(await careOf(env, user.id)); if ([...pre].some(k => CAPABILITIES.meal_photo.contraindications.includes(k))) return { ok: false, hint: 'כרגע עדיף לרשום במילים. זה לא שיפוט, זו התאמה.' };
  const mime = /^image\/(jpeg|png|webp)$/.test(b.mime || '') ? b.mime : null; const b64 = String(b.b64 || '');
  if (!mime || !/^[A-Za-z0-9+/=]+$/.test(b64) || b64.length > 1400000) throw err('VALIDATION', 'התמונה לא תקינה או גדולה מדי');
  const kb = kbById('kb_mediterranean');
  const system = ['את מסתכלת על תמונה של ארוחה ועוזרת לה להבין מה בצלחת. כתבי בעברית, בלשון נקבה, חם וקצר.',
    'items: כל רכיב שרואים. name קצר, 1–3 מילים, בלי סוגריים ובלי הסברים ("סלט ירוק", "חזה עוף", "אורז"). כשלא בטוח — הניחוש הכי סביר ו-sure=false. לא להמציא רכיבים שלא רואים.',
    'question: אם משהו חשוב לא ברור — שאלה אחת קצרה ("זה אורז או קינואה?"). אחרת null.',
    `groups: אילו קבוצות מזון יש בצלחת, לפי הקשת של משרד הבריאות: ${kb.text}`,
    'good: משפט אחד, ספציפי, על משהו טוב בצלחת הזו (לא "כל הכבוד" כללי).',
    'idea: רעיון אחד, אופציונלי ומוסיף (למשל "אם בא לך, ירק חתוך לצד"), או null. אף פעם לא להוריד, להחליף בכוח או "לפצות".',
    'אסור: כמויות, גרמים, קלוריות, ערכים תזונתיים, "בריא/לא בריא", "מותר/אסור", הערות על משקל או גוף. אם זו לא תמונה של אוכל — items ריק ו-good: "לא רואה כאן אוכל".',
  ].join('\n');
  const r = await complete(env, { task: 'vision', system, messages: [{ role: 'user', content: 'מה יש בצלחת שלי?' }], image: { mime, b64 }, userId: user.id, perUser: 40, maxTokens: 700, schema: plateSchema, external: await externalOk(env, user) });
  if (!r.ok || !r.json) return { ok: false, hint: 'לא הצלחתי לזהות. אפשר לכתוב במילים.' };
  const clean = (t, n) => { let x = String(t || '').replace(/\s*\([^)]*\)?/g, '').trim(); if (x.length > n) x = x.slice(0, n).replace(/\s+\S*$/, ''); return x && !screenOutput(x).length ? x : null; };   // בלי סוגריים, וקיצור בגבול מילה
  const rawItems = Array.isArray(r.json.items) ? r.json.items : [];
  const items = rawItems.map(x => typeof x === 'string' ? { name: x, sure: true } : x).map(x => ({ name: clean(x && x.name, 40), sure: !!(x && x.sure) })).filter(x => x.name).slice(0, 12);
  return { ok: true, items: items.map(x => x.name), unsure: items.filter(x => !x.sure).map(x => x.name),
    question: clean(r.json.question, 120), groups: (Array.isArray(r.json.groups) ? r.json.groups : []).filter(g => PLATE_GROUPS.includes(g)),
    good: clean(r.json.good, 200), idea: clean(r.json.idea, 200), source: kb.source.name,
    meal: MEALS.has(r.json.meal) ? r.json.meal : null, confidence: ['low', 'medium', 'high'].includes(r.json.confidence) ? r.json.confidence : 'low', model: r.model };
}
/* רישום אחרי תיקון: הרכיבים שהמשתמשת אישרה */
export async function mealFromItems(env, user, b) {
  await need(env, user, 'nutrition_log');
  const items = (Array.isArray(b.items) ? b.items : []).map(x => String(x || '').trim().slice(0, 40)).filter(Boolean).slice(0, 15);
  if (!items.length) throw err('VALIDATION', 'אין רכיבים');
  const id = uid();
  await S(env, `insert into meal_logs(id, user_id, local_date, meal, description, input, items, source, hunger) values (?,?,?,?,?, 'photo', ?, ?, ?)`, id, user.id, localDate(user.timezone), MEALS.has(b.meal) ? b.meal : 'other', items.join(', '), JSON.stringify(items), b.fromPhoto ? 'photo_ai' : 'manual', b.hunger >= 1 && b.hunger <= 5 ? Math.round(b.hunger) : null).run();
  return { ok: true, id };
}

/* ---------- תכנון (נעול עד בדיקה מקצועית) ---------- */
const PLAN = {
  week: { label: 'תכנון ארוחות לשבוע', schema: '{"days":[{"day":"ראשון","idea":"רעיון לארוחה עיקרית"}],"notes":["טיפ"]}' },
  shopping: { label: 'רשימת קניות', schema: '{"groups":[{"name":"ירקות","items":["..."]}]}' },
  pantry: { label: 'מה אפשר להכין ממה שיש בבית', schema: '{"ideas":[{"title":"...","how":"..."}]}' },
  event: { label: 'הכנה לאירוע, ארוחה משפחתית או מסעדה', schema: '{"before":["..."],"during":["..."],"after":["..."]}' },
  busy: { label: 'ארוחות מהירות לשבוע עמוס', schema: '{"ideas":[{"title":"...","how":"..."}]}' },
  recipe: { label: 'מתכון מותאם', schema: '{"title":"...","ingredients":["..."],"steps":["..."]}' },
};
export async function plan(env, user, b) {
  await need(env, user, 'nutrition_plan');
  const kind = PLAN[b.kind] ? b.kind : null; if (!kind) throw err('VALIDATION', 'סוג תכנון לא מוכר');
  // זכאות לפי יכולת (personalized_nutrition): אמצעי זהירות פעיל → הפניה לדיאטנית
  const care = await careOf(env, user.id); const pre = activePrecautions(care);
  if ([...pre].some(k => CAPABILITIES.personalized_nutrition.contraindications.includes(k))) return { ok: false, hint: 'לתכנון אוכל אצלך עדיף להיעזר בדיאטנית או ברופאה. אני כאן להרגלים ולתמיכה.' };
  const input = String(b.input || '').trim().slice(0, 400);
  const a = assess(input); if (a.level >= 2 || a.action === 'reframe') { for (const h of a.hits) await logSafety(env, user.id, h.id, 'warn', 'input', 'plan_blocked'); return { ok: false, hint: 'בזה אני לא אבנה תוכנית. אפשר לדבר איתי על זה בצ׳אט.' }; }
  const prof = await profileView(env, user.id);
  const facts = prof.domains.filter(d => ['food', 'cooking', 'family', 'routine', 'work'].includes(d.key)).flatMap(d => d.items.map(i => `${d.label}: ${i.text}`)).slice(0, 12);
  const allergies = prof.domains.filter(d => d.key === 'allergies').flatMap(d => d.items.map(i => i.text)).filter(t => !/^אין/.test(t));
  const kb = kbById('kb_mediterranean');
  const system = [`את עוזרת לתכנן אוכל ביתי פשוט בעברית: ${PLAN[kind].label}.`, `עקרונות: ${kb.text} (${kb.source.name}).`,
    'בלי קלוריות, בלי ערכים תזונתיים, בלי מנות "מותרות/אסורות", בלי דיאטה ובלי צום. אוכל רגיל, טעים, זמין בישראל, שמתאים למשפחה.',
    kind === 'recipe' ? 'כמויות ביתיות פשוטות במרכיבים מותרות (2 ביצים, כף שמן). בלי ערכים תזונתיים.' : 'בלי כמויות.',
    facts.length ? `מה ידוע עליה:\n${facts.map(f => '- ' + f).join('\n')}` : '',
    allergies.length ? `אלרגיות ומגבלות שהיא סיפרה (חובה להימנע לגמרי): ${allergies.join('; ')}` : '',
    'הבחנה חובה: עובדה תזונתית רק ממאגר הידע ועם מזהה (kb_...). כל השאר — הצעה. הוסיפי שדה "notes": [{"text":"...","type":"fact|suggestion","kb":"kb_id או null"}].',
    'מוצרים: אפשר להציע מוצרים נפוצים בסופרמרקט בישראל, בלי לציין ערכים תזונתיים שלהם.',
    `החזירי JSON בלבד במבנה: ${PLAN[kind].schema.replace(/}$/, ',"notes":[{"text":"...","type":"suggestion","kb":null}]}')}`].filter(Boolean).join('\n');
  const r = await complete(env, { task: 'chat', system, messages: [{ role: 'user', content: input || PLAN[kind].label }], userId: user.id, perUser: 40, maxTokens: 1200, external: await externalOk(env, user) });
  if (!r.ok || !r.json) return { ok: false, hint: 'לא הצלחתי לבנות את זה עכשיו. נסי שוב אחר כך.' };
  const flagged = screenOutput(JSON.stringify(r.json)).filter(f => f !== 'out_weight_rate' || kind !== 'recipe');
  if (flagged.length) { for (const f of flagged) await logSafety(env, user.id, f, 'warn', 'output', 'plan_dropped'); return { ok: false, hint: 'יצא לי משהו שלא מתאים לעקרונות שלנו, אז לא הצגתי אותו. נסי לנסח אחרת.' }; }
  // אלרגיה: אכיפה בקוד, לא רק בהנחיה — אם מופיע רכיב שהיא אמרה שאסור לה, לא מציגות
  const outText = JSON.stringify(r.json);
  const allergenWords = allergies.flatMap(a => a.replace(/(אלרגיה|אלרגית|רגישה|רגישות|ל|ב|אני|יש|לי|ו)(?=\s|$)/g, ' ').split(/[\s,]+/).filter(w => w.length >= 3));
  if (allergenWords.some(w => outText.includes(w))) { await logSafety(env, user.id, 'allergen_in_plan', 'warn', 'output', 'plan_dropped'); return { ok: false, hint: 'ההצעה כללה משהו שאמרת שאסור לך, אז לא הצגתי אותה. נסי שוב.' }; }
  // עובדה בלי מקור ממאגר הידע → מסומנת כהצעה
  if (Array.isArray(r.json.notes)) r.json.notes = r.json.notes.map(n => ({ text: String(n && n.text || '').slice(0, 200), type: n && n.type === 'fact' && kbById(n.kb) ? 'fact' : 'suggestion', kb: n && n.type === 'fact' && kbById(n.kb) ? n.kb : null, source: n && kbById(n.kb) ? kbById(n.kb).source.name : null })).filter(n => n.text);
  const id = uid(); await S(env, `insert into meal_plans(id, user_id, kind, input, data) values (?,?,?,?,?)`, id, user.id, kind === 'busy' ? 'recipe' : kind, input || null, JSON.stringify(r.json)).run();
  return { ok: true, id, kind, data: r.json };
}
export async function plans(env, user) { await need(env, user, 'nutrition_plan'); return { items: (await all(env, `select id, kind, input, data, created_at from meal_plans where user_id = ? order by created_at desc limit 10`, user.id)).map(p => ({ ...p, data: safe(p.data) })) }; }

/* ---------- מדדי גוף: נעול, ובנוסף דורש אישור מקצועי לכל משתמשת ---------- */
async function needMetrics(env, user) {
  await need(env, user, 'body_metrics');
  const p = await first(env, `select metrics_cleared_at from coach_profiles where user_id = ?`, user.id);
  if (!p || !p.metrics_cleared_at) throw err('NOT_CLEARED', 'מעקב מדדים נפתח רק אחרי אישור של איש או אשת מקצוע שמלווים אותך', 403);
  const pre2 = activePrecautions(await careOf(env, user.id)); if ([...pre2].some(k => CAPABILITIES.body_metrics.contraindications.includes(k))) throw err('NOT_CLEARED', 'המעקב הזה לא מתאים כרגע', 403);
}
export async function metricAdd(env, user, b) {
  await needMetrics(env, user);
  const kind = ['weight', 'waist'].includes(b.kind) ? b.kind : null; const value = Number(b.value);
  if (!kind || !(value > 20 && value < 300)) throw err('VALIDATION', 'ערך לא תקין');
  const today = localDate(user.timezone);
  const recent = await first(env, `select count(*) as n from body_metrics where user_id = ? and kind = ? and local_date > ?`, user.id, kind, addDays(today, -6));
  if (recent.n >= 1) throw err('VALIDATION', 'מספיק פעם בשבוע. המספר הזה זז מכל מיני סיבות, ולא אומר הרבה מיום ליום.');
  await S(env, `insert into body_metrics(id, user_id, local_date, kind, value) values (?,?,?,?,?)`, uid(), user.id, today, kind, Math.round(value * 10) / 10).run();
  return { ok: true };
}
export async function metrics(env, user) { await needMetrics(env, user); return { items: await all(env, `select id, local_date, kind, value from body_metrics where user_id = ? order by local_date desc limit 52`, user.id) }; }
export async function metricDelete(env, user, b) { await S(env, `delete from body_metrics where id = ? and user_id = ?`, String(b.id || ''), user.id).run(); return { ok: true }; }
/* מנהלת המערכת רושמת אישור מקצועי (שם ותפקיד של מי שאישר) */
export async function clearMetrics(env, admin, b) {
  const by = String(b.by || '').trim().slice(0, 80);
  if (b.on !== false && !by) throw err('VALIDATION', 'צריך לרשום מי אישרה (שם ותפקיד)');
  await S(env, `update coach_profiles set metrics_cleared_by = ?, metrics_cleared_at = ? where user_id = ?`, b.on === false ? null : by, b.on === false ? null : nowISO(), String(b.userId || '')).run();
  return { ok: true };
}
