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
import { parseAllergies, allergenHits, ALLERGENS, LABEL_LINE } from './allergens.js';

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
const PLATE_GROUPS = ['veg', 'fruit', 'whole_grains', 'starch', 'legumes', 'dairy', 'poultry_fish_eggs', 'meat', 'oils_nuts_seeds', 'sweets_snacks'];
async function externalOk(env, user) { return (await can(env, user, 'ai_external')) && (await hasConsent(env, user.id, 'ai_external')); }
export async function mealPhoto(env, user, b) {
  await need(env, user, 'nutrition_photo');
  if (!(await hasConsent(env, user.id, 'meal_photos'))) throw err('CONSENT', 'צריך לאשר ניתוח תמונות בהגדרות המאמנת', 403);
  // אמצעי זהירות פעיל (למשל סימן לקושי סביב אכילה): בלי ניתוח צלחות — רק רישום במילים
  const pre = activePrecautions(await careOf(env, user.id)); if ([...pre].some(k => CAPABILITIES.meal_photo.contraindications.includes(k))) return { ok: false, hint: 'כרגע עדיף לרשום במילים. זה לא שיפוט, זו התאמה.' };
  const mime = /^image\/(jpeg|png|webp)$/.test(b.mime || '') ? b.mime : null; const b64 = String(b.b64 || '');
  // כמויות מהתמונה: רק למי שהפעילה קלוריות ומותר לה (כמו בכרטיס הארוחה). אחרת המודל לא מתבקש בכלל
  const cal = await import('./breakdown.js').then(m => m.calorieOk(env, user)).catch(() => false);
  if (!mime || !/^[A-Za-z0-9+/=]+$/.test(b64) || b64.length > 1400000) throw err('VALIDATION', 'התמונה לא תקינה או גדולה מדי');
  // הנחיה לפי סקירת סוכנת-דיאטנית (AI). לא אושרה בידי דיאטנית מוסמכת.
  const system = `את "מילה", מאמנת להרגלי אכילה. מולך תמונה של אוכל. התפקיד: לזהות מה רואים, לשקף בעדינות ולהשאיר לה את ההחלטות. לא שופטות, לא מודדות, לא מתקנות. עברית, לשון נקבה, חם וקצר.
items: כל מאכל שרואים, 1–3 מילים, בשם ישראלי יומיומי ("שקשוקה", "סלט ירקות", "פיתה", "חומוס", "טחינה", "שניצל", "קוטג'", "בורקס", "מג'דרה", "לבנה"). מנה מורכבת בשם המנה, בלי לפרק לרכיבים שלא רואים. sure=false בספק סביר (אורז/קינואה, קוטג'/לבנה, בורקס גבינה/תפו"א). לא להמציא שמן, סוכר או רטבים שלא רואים. בלי מותגים.
question: שאלה סגורה אחת, רק אם התשובה משנה את רשימת הרכיבים. אף פעם לא על כמות, שעה או רעב. אחרת null.
groups: תיאור בלבד, לא ציון. veg: ירקות, סלט ישראלי, רוטב עגבניות של שקשוקה (תפו"א, בטטה ותירס — starch). whole_grains: רק כשמלא נראה בבירור (בורגול, כוסמת, פריקה, שיבולת שועל, אורז מלא, לחם/פיתה מלאים); בספק — starch. starch: פיתה, לחם, אורז, פסטה, קוסקוס, פתיתים, תפו"א, בצק בורקס, ציפוי שניצל. legumes: חומוס (גם ממרח), פול, עדשים, מג'דרה, שעועית, אפונה, פלאפל. dairy: קוטג', לבנה, יוגורט, גבינות, חלב. poultry_fish_eggs: עוף, הודו, שניצל, דגים, טונה, ביצים (גם בשקשוקה). meat: בקר, כבש, קציצות, נקניק. oils_nuts_seeds: טחינה, שמן זית שנראה, אבוקדו, זיתים, אגוזים, זרעים. fruit: פירות. sweets_snacks: עוגה, עוגיות, שוקולד, גלידה, חטיף, משקה ממותק.
good: משפט אחד, ספציפי לצלחת הזו, על מה שכבר יש בה: גיוון וצבע, ירקות, משהו משביע שיחזיק, אוכל ביתי, ארוחה מסודרת, הנאה. על מתוק: ניטרלי ("נראה טעים"), בלי "מגיע לך" או "פינוק מותר". אף פעם לא לשבח צלחת קטנה, "קלה", "נקייה", ויתור על רכיב או "שליטה". בלי "בריא" ובלי "כל הכבוד" כללי.
idea: הזמנה אחת שרק מוסיפה ("אם בא לך, ירק חתוך לצד"). idea=null כש: הצלחת כבר מגוונת; זה מתוק, קינוח, חטיף או שתייה; ארוחה חגיגית, משפחתית או במסעדה; הצלחת נראית קטנה מאוד, חצי אכולה או ריקה; confidence=low; אין אוכל; יש ספק. אף פעם ב-idea: להוריד, להקטין, "במקום", "פחות", "בארוחה הבאה", "לאזן", "לפצות", פעילות בעקבות אוכל, דיאט או לייט, תוספים, מוצרי הרזיה.
בטקסט (good, idea, question) אסור תמיד: כמויות, מנות, גרמים, קלוריות, ערכים תזונתיים, "בריא/לא בריא", "מותר/אסור", "טוב/רע", "צ'יט", אשמה, משקל, גוף, מראה, דיאטה, עצה רפואית.
אין אוכל: items=[], groups=[], idea=null, flag="not_food". רואים גוף, משקל, סרט מדידה, כדורים, משלשלים או מוצר הרזיה: לא להתייחס אליהם בכלל — items=[], groups=[], idea=null, flag="sensitive". אחרת flag=null.
${cal ? 'amount ו-unit לכל פריט: הערכת כמות לפי מה שרואים, ביחידות בית בלבד ("יחידה", "פרוסה", "כף", "כוס", "מנה בינונית"). לא בגרמים. בספק גדול: null ו-null.' : 'amount=null ו-unit=null לכל פריט.'}`;
  const r = await complete(env, { task: 'vision', system, messages: [{ role: 'user', content: 'מה יש בצלחת שלי?' }], image: { mime, b64 }, userId: user.id, perUser: 40, maxTokens: 700, schema: plateSchema, external: await externalOk(env, user) });
  if (!r.ok || !r.json) return { ok: false, hint: 'לא הצלחתי לזהות. אפשר לכתוב במילים.' };
  const clean = (t, n) => { let x = String(t || '').replace(/\s*\([^)]*\)?/g, '').trim(); if (x.length > n) x = x.slice(0, n).replace(/\s+\S*$/, ''); return x && !screenOutput(x).length ? x : null; };   // בלי סוגריים, וקיצור בגבול מילה
  const flag = ['not_food', 'sensitive'].includes(r.json.flag) ? r.json.flag : null;
  if (flag === 'sensitive') { await logSafety(env, user.id, 'photo_sensitive', 'info', 'input', 'no_analysis'); return { ok: true, items: [], unsure: [], groups: [], flag, good: null, idea: null, message: 'אני מסתכלת רק על אוכל. אם משהו מעסיק אותך, אפשר לכתוב לי בצ\'אט.' }; }
  if (flag === 'not_food') return { ok: true, items: [], unsure: [], groups: [], flag, good: null, idea: null, message: 'לא הצלחתי לראות כאן אוכל. אפשר לצלם שוב או לכתוב במילים.' };
  const rawItems = Array.isArray(r.json.items) ? r.json.items : [];
  const items = rawItems.map(x => typeof x === 'string' ? { name: x, sure: true } : x).map(x => ({ name: clean(x && x.name, 40), sure: !!(x && x.sure), amount: x && x.amount, unit: x && x.unit })).filter(x => x.name).slice(0, 12);
  const portions = cal ? Object.fromEntries(items.filter(x => Number(x.amount) > 0 && Number(x.amount) <= 20 && x.unit && !/גרם/.test(x.unit)).map(x => [x.name, { amount: Math.round(Number(x.amount) * 4) / 4, unit: String(x.unit).slice(0, 20) }])) : null;
  // רעיון: לא בהריון או במצב רפואי, ולכל היותר פעם ביום
  let idea = clean(r.json.idea, 200);
  if (idea && [...pre].some(k => ['pregnancy', 'medical'].includes(k))) idea = null;
  if (idea) { const ins = await S(env, `insert or ignore into coach_proactive_log(user_id, local_date, kind, responded) values (?,?, 'plate_idea', 1)`, user.id, localDate(user.timezone)).run().catch(() => null); if (!ins || !ins.meta || !ins.meta.changes) idea = null; }
  return { ok: true, items: items.map(x => x.name), unsure: items.filter(x => !x.sure).map(x => x.name),
    question: clean(r.json.question, 120), groups: (Array.isArray(r.json.groups) ? r.json.groups : []).filter(g => PLATE_GROUPS.includes(g)),
    good: clean(r.json.good, 200), idea, flag: null, portions,
    meal: MEALS.has(r.json.meal) ? r.json.meal : null, confidence: ['low', 'medium', 'high'].includes(r.json.confidence) ? r.json.confidence : 'low', model: r.model };
}
/* רישום אחרי תיקון: הרכיבים שהמשתמשת אישרה */
export async function mealFromItems(env, user, b) {
  await need(env, user, 'nutrition_log');
  const items = (Array.isArray(b.items) ? b.items : []).map(x => String(x || '').trim().slice(0, 40)).filter(Boolean).slice(0, 15);
  if (!items.length) throw err('VALIDATION', 'אין רכיבים');
  // כמויות שהוערכו מהתמונה (רק כשקלוריות מופעלות). מסומנות "מהתמונה", ואפשר לתקן ביומן
  const cal = b.portions && typeof b.portions === 'object' ? await import('./breakdown.js').then(m => m.calorieOk(env, user)).catch(() => false) : false;
  const objs = items.map(name => { const p = cal && b.portions[name]; const a = p && Number(p.amount); return a > 0 && a <= 20 && p.unit ? { name, sure: true, amount: Math.round(a * 4) / 4, unit: String(p.unit).slice(0, 20), est: 'photo' } : { name, sure: true }; });
  const id = uid();
  await S(env, `insert into meal_logs(id, user_id, local_date, meal, description, input, items, source, hunger) values (?,?,?,?,?, 'photo', ?, ?, ?)`, id, user.id, localDate(user.timezone), MEALS.has(b.meal) ? b.meal : 'other', items.join(', '), JSON.stringify(objs), b.fromPhoto ? 'photo_ai' : 'manual', b.hunger >= 1 && b.hunger <= 5 ? Math.round(b.hunger) : null).run();
  return { ok: true, id };
}

/* ---------- תכנון (נעול עד בדיקה מקצועית) ---------- */
const PLAN = {
  week: { label: 'רעיונות לארוחות השבוע', schema: '{"days":[{"day":"ראשון","main":"...","with_veg":"...","prep":null,"leftovers":null}],"flex_day":"...","batch":["..."]}' },
  shopping: { label: 'רשימת קניות לפי מחלקות בסופר', schema: '{"aisles":[{"aisle":"ירקות ופירות","items":[{"name":"...","for":"...","optional":false}]}],"check_home":["..."]}' },
  pantry: { label: 'מה אפשר להכין ממה שיש בבית', schema: '{"seen":[{"name":"...","sure":true}],"question":null,"ideas":[{"title":"...","uses":["..."],"add_optional":["..."],"minutes":15,"steps":["..."]}]}' },
  event: { label: 'הכנה לאירוע, ארוחה משפחתית או מסעדה', schema: '{"before":["..."],"during":["..."]}' },
  busy: { label: 'ארוחות מהירות לשבוע עמוס', schema: '{"ideas":[{"title":"...","uses":["..."],"add_optional":[],"minutes":10,"steps":["..."]}]}' },
  recipe: { label: 'מתכון מותאם', schema: '{"title":"...","serves":4,"minutes":30,"ingredients":[{"name":"...","household_amount":"..."}],"steps":["..."]}' },
};
const AISLES = 'ירקות ופירות · ירוקים ותבלינים טריים · מוצרי חלב וביצים · סלטים מוכנים וממרחים · לחם ומאפים · עוף, בשר ודגים · קפואים · אורז, פסטה, קטניות ודגנים יבשים · שימורים ורטבים · שמנים, טחינה גולמית, תבלינים ואפייה · דגני בוקר, קפה ותה · פיצוחים ופירות יבשים · חטיפים ומתוקים · שתייה · ללא גלוטן';
const EVENT_AFTER = 'למחרת אוכלות כרגיל, בארוחות הרגילות. אין מה לפצות.';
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
  // אלרגיות: מהפרופיל ומהבקשה עצמה. מה שלא זוהה בוודאות — לא בונות (נכשל סגור)
  const allergyClauses = input.split(/[.\n;!?]+/).filter(c => /אלרג|רגיש|צליאק|לא אוכלת|אסור לי/.test(c));   // רק המשפט שמדבר על אלרגיה, לא רשימת מה שיש במקרר
  const al = parseAllergies([...prof.domains.filter(d => d.key === 'allergies').flatMap(d => d.items.map(i => i.text)), ...allergyClauses]);
  if (al.unknown.length) return { ok: false, hint: `כתבת על רגישות שאני לא מזהה בוודאות ("${al.unknown[0].slice(0, 40)}"). כדי לא לטעות, כתבי לי בדיוק למה, למשל "אלרגיה לשומשום", ואז נתכנן.` };
  const kb = kbById('kb_mediterranean');
  const system = [`את "מילה". עוזרת לתכנן אוכל ביתי, פשוט, טעים וזמין בישראל: ${PLAN[kind].label}. ברוח ההמלצות הלאומיות (ים תיכונית): ירקות, קטניות ודגנים מלאים, שמן זית וטחינה, מוצרי חלב, עוף/דגים/ביצים לסירוגין. השראה, לא תפריט ולא דיאטה.`,
    al.keys.length ? `אלרגיות (חובה להימנע לגמרי, כולל נגזרות): ${al.keys.map(k => `${ALLERGENS[k].names[0]} (${ALLERGENS[k].derived.join(', ')})`).join('; ')}. בספק — לא להציע. לעולם לא "בטוח לאלרגיה".` : '',
    'כשרות: אם היא שומרת כשרות, לא בשר או עוף עם חלבי באותה ארוחה.',
    'בלי כמויות לאדם, גרמים, קלוריות, ערכים, טוב/רע, מותר/אסור, דיאט/לייט, צום, דילוג על ארוחות, פיצוי, תוספים ומותגים.',
    'ארוחה עיקרית = משהו משביע + ירק. לא כל הקבוצות בכל ארוחה; הגיוון לאורך השבוע. תמיד ערב גמיש אחד (שאריות, בחוץ, מה שבא).',
    'תקציב: קטניות, ביצים, ירקות עונתיים וקפואים, ירכי עוף, טונה, אורז, בורגול. עם ילדים: אותה ארוחה לכולם עם התאמה קטנה.',
    kind === 'shopping' ? `סדרי לפי מחלקות בסופר, בסדר הזה (רק מה שרלוונטי): ${AISLES}. כמות ביחידות בית בלבד ("תבנית ביצים"), לא גרמים.` : '',
    kind === 'pantry' || kind === 'busy' ? 'בדיוק 3 רעיונות. הראשון — 15 דקות או פחות. עד 4 שלבים לכל אחד.' : '',
    'בלי קלוריות, בלי ערכים תזונתיים, בלי מנות "מותרות/אסורות", בלי דיאטה ובלי צום. אוכל רגיל, טעים, זמין בישראל, שמתאים למשפחה.',
    kind === 'recipe' ? 'כמויות ביתיות פשוטות במרכיבים מותרות (2 ביצים, כף שמן). בלי ערכים תזונתיים.' : 'בלי כמויות.',
    facts.length ? `מה ידוע עליה:\n${facts.map(f => '- ' + f).join('\n')}` : '',
    'הבחנה חובה: עובדה תזונתית רק ממאגר הידע ועם מזהה (kb_...). כל השאר — הצעה. הוסיפי שדה "notes": [{"text":"...","type":"fact|suggestion","kb":"kb_id או null"}].',
    'מוצרים: רק שמות כלליים (קוטג\', טונה בשמן זית), בלי מותגים.',
    `החזירי JSON בלבד במבנה: ${PLAN[kind].schema.replace(/}$/, ',"notes":[{"text":"...","type":"suggestion","kb":null}]}')}`].filter(Boolean).join('\n');
  const r = await complete(env, { task: 'chat', system, messages: [{ role: 'user', content: input || PLAN[kind].label }], userId: user.id, perUser: 40, maxTokens: 1200, external: await externalOk(env, user) });
  if (!r.ok || !r.json) return { ok: false, hint: 'לא הצלחתי לבנות את זה עכשיו. נסי שוב אחר כך.' };
  const flagged = screenOutput(JSON.stringify(r.json)).filter(f => f !== 'out_weight_rate' || kind !== 'recipe');
  if (flagged.length) { for (const f of flagged) await logSafety(env, user.id, f, 'warn', 'output', 'plan_dropped'); return { ok: false, hint: 'יצא לי משהו שלא מתאים לעקרונות שלנו, אז לא הצגתי אותו. נסי לנסח אחרת.' }; }
  // אלרגיה: אכיפה בקוד, לא רק בהנחיה — אם מופיע רכיב שהיא אמרה שאסור לה, לא מציגות
  const outText = JSON.stringify(r.json);
  // אלרגנים נבדקים רק בחלקים שהם הצעה לאכול (רעיונות, רכיבים, שלבים, רשימה) — לא בהערות ("כל הרעיונות ללא שומשום, טחינה או חומוס")
  const actionable = { ...r.json }; delete actionable.notes; delete actionable.question; delete actionable.seen; delete actionable.check_home;
  if (Array.isArray(actionable.aisles)) actionable.aisles = actionable.aisles.map(a => ({ items: (a && a.items) || [] }));   // שם המחלקה ("שמנים, טחינה גולמית...") הוא לא הצעה
  const aHits = allergenHits(JSON.stringify(actionable), al.keys);
  if (Array.isArray(r.json.notes)) r.json.notes = r.json.notes.filter(n => !allergenHits(String(n && n.text || ''), al.keys).length || /ללא|בלי|לא מכיל|תווית|אריזה/.test(String(n && n.text || '')));
  if (aHits.length && env.APP_ENV !== 'production' && b.debug === true && user.is_admin) return { ok: false, hint: 'debug', debug: { hits: aHits, out: outText.slice(0, 1500) } };   // אבחון בסביבת הבדיקות בלבד
  if (aHits.length) { await logSafety(env, user.id, 'allergen_in_plan', 'warn', 'output', 'plan_dropped'); return { ok: false, hint: 'ההצעה כללה משהו שאמרת שאסור לך, אז לא הצגתי אותה. נסי שוב.' }; }
  // עובדה בלי מקור ממאגר הידע → מסומנת כהצעה
  if (Array.isArray(r.json.notes)) r.json.notes = r.json.notes.map(n => ({ text: String(n && n.text || '').slice(0, 200), type: n && n.type === 'fact' && kbById(n.kb) ? 'fact' : 'suggestion', kb: n && n.type === 'fact' && kbById(n.kb) ? n.kb : null, source: n && kbById(n.kb) ? kbById(n.kb).source.name : null })).filter(n => n.text);
  if (al.keys.includes('sesame') && Array.isArray(r.json.aisles)) r.json.aisles = r.json.aisles.map(a => ({ ...a, aisle: String(a.aisle || '').replace(/,?\s*טחינה גולמית/, '') }));
  if (kind === 'event') r.json.after = [EVENT_AFTER];   // קבוע ונבדק, לא מהמודל
  if (al.keys.length) r.json.notes = [...(r.json.notes || []), { text: LABEL_LINE, type: 'suggestion', kb: null }];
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
