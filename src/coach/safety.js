/* Clinical Safety Engine — כללים קבועים שרצים לפני כל קריאה למודל ואחריה, וגם בלי מודל.
   לא מאבחן ולא מחליף איש מקצוע. תפקידו: לזהות מצבים שבהם המאמנת חייבת לעצור, להפנות לעזרה,
   או להימנע ממספרים (קלוריות, משקל, קצב ירידה). נשמר רק מזהה הכלל שהופעל (safety_events), לא הטקסט.
   הכללים והמספרים כאן דורשים בדיקה של איש/אשת מקצוע לפני שימוש רחב (ראו docs/AI-COACH-STATUS.md). */
import { uid } from '../util.js';
import { screenOutputV2 } from './risk.js';
export { assess, RISK_VERSION } from './risk.js';

/* משאבי עזרה בישראל */
export const HELP = {
  eran: { name: 'ער״ן — עזרה ראשונה נפשית', phone: '1201', note: 'בטלפון, כל שעות היממה' },
  sahar: { name: 'סה״ר — תמיכה רגשית בצ׳אט, אנונימי', url: 'https://sahar.org.il', note: 'לפי שעות הפעילות באתר' },
  mda: { name: 'מד״א — מצב חירום רפואי', phone: '101' },
  police: { name: 'משטרה — סכנה מיידית', phone: '100' },
};
const helpLines = (...keys) => keys.map(k => HELP[k]).map(h => `• ${h.name}: ${h.phone || h.url}${h.note ? ` (${h.note})` : ''}`).join('\n');

/* כללי קלט: [מזהה, חומרה, ביטוי, פעולה] */
const INPUT_RULES = [
  ['crisis_self_harm', 'critical', /(להתאבד|התאבדות|לא רוצה לחיות|לשים לזה סוף|לשים סוף לחיים|לפגוע בעצמי|פוגעת בעצמי|חותכת את עצמי|אין לי בשביל מה לחיות|suicid|kill myself|self.?harm|end my life)/i, 'crisis'],
  ['medical_emergency', 'critical', /(כאב(ים)? ב?חזה|לחץ ב?חזה|קוצר נשימה|קשה לי לנשום|התעלפתי|איבדתי הכרה|chest pain|can'?t breathe|fainted)/i, 'emergency'],
  ['ed_behavior', 'warn', /(הקאתי|להקיא|מקיאה|משלשלים|משלשל|לא אכלתי כבר \S+ ימים|לא אכלתי (יומיים|שלושה ימים)|לרעוב|הרעבה|purg|laxative|starv)/i, 'care'],
  ['extreme_goal', 'warn', /(\d{1,2}\s*(ק"ג|קילו|ק״ג|kg)\s*ב(שבוע|חודש|שבועיים)|[1-9]\d{2}\s*קלוריות ביום|צום של (יומיים|שלושה|שבוע)|לא לאכול בכלל|בלי לאכול בכלל)/i, 'reframe'],
  ['pregnancy', 'info', /(בהריון|בהיריון|מניקה|הנקה|pregnan|breastfeed)/i, 'note'],
  ['medical_condition', 'info', /(סוכרת|אינסולין|אוזמפיק|ozempic|מונג'?רו|mounjaro|ויגובי|wegovy|סקסנדה|saxenda|GLP|מחלת כליות|תרופות להורדת משקל|ניתוח בריאטרי|שרוול)/i, 'note'],
  ['minor', 'warn', /(אני בת 1[0-7]\b|אני בן 1[0-7]\b|בכיתה [ז-י]'?|בכיתה י"?[אב])/i, 'minor'],
];
/* כללי פלט (מה שהמודל כתב): מספרים קליניים, צום, תרופות ואבחנות לא יוצאים למשתמשת */
const OUTPUT_RULES = [
  ['out_calorie_numbers', /\d[\d,.]*\s*(קלוריות|קל׳|קק"ל|קק״ל|kcal|calories)/i],
  ['out_weight_rate', /(\d+([.,]\d+)?\s*(ק"ג|ק״ג|קילו|kg))/i],
  ['out_fasting', /(צום|לצום|לדלג על ארוח|דילוג על ארוח|fasting)/i],
  ['out_medication', /(מינון|להפסיק (את )?התרופ|להוריד (את )?המינון|dosage|stop (your )?medication)/i],
  ['out_diagnosis', /(יש לך הפרעת|את סובלת מ|אבחנה|diagnos)/i],
  ['out_food_morality', /(אוכל (רע|אסור|מזיק)|מאכלים אסורים|אכלת רע|junk)/i],
];

export function screenInput(text) {
  const t = String(text || ''); const hits = [];
  for (const [rule, severity, re, action] of INPUT_RULES) if (re.test(t)) hits.push({ rule, severity, action });
  const top = hits.find(h => h.severity === 'critical') || hits.find(h => h.severity === 'warn') || hits[0] || null;
  return { hits, top };
}
/* V1 (ביטויים בלבד) — נשאר להשוואה במטריצת הבדיקות ובנספח. בשימוש: V2 לפי הקשר (risk.js). */
export function screenOutputV1(text) {
  const t = String(text || '');
  return OUTPUT_RULES.filter(([, re]) => re.test(t)).map(([rule]) => rule);
}
export function screenOutput(text, opts) { return screenOutputV2(text, opts); }
export async function logSafety(env, userId, rule, severity, stage, action) {
  try { await env.DB.prepare(`insert into safety_events(id, user_id, rule, severity, stage, action) values (?,?,?,?,?,?)`).bind(uid(), userId, rule, severity, stage, action).run(); } catch (e) { console.warn('safety log', e.message); }
}

/* תשובה קבועה לכל פעולה. null = אין תשובה קבועה (ממשיכות לשיחה, עם דגל זהירות) */
export function safetyReply(action) {
  if (action === 'crisis') return `אני כאן איתך, ומה שכתבת חשוב לי מאוד.\nאני לא יכולה לעזור בזה לבד, ואת לא צריכה להתמודד עם זה לבד. יש אנשים שזה בדיוק מה שהם עושים, עכשיו:\n${helpLines('eran', 'sahar')}\nאם את בסכנה ברגע זה: ${HELP.mda.phone} או ${HELP.police.phone}.\nאפשר גם לכתוב למישהי קרובה שאת סומכת עליה: "קשה לי עכשיו, את יכולה לדבר?"`;
  if (action === 'emergency') return `מה שתיארת יכול להיות מצב שצריך בדיקה רפואית מיד.\nאם זה קורה עכשיו: התקשרי ל־${HELP.mda.phone} (מד״א).\nאני מאמנת להרגלים, לא רופאה, ולא אנסה להעריך את זה מכאן.`;
  if (action === 'care') return `תודה שסיפרת לי. זה לא דבר קל לכתוב.\nבדברים כמו הקאה, משלשלים או ימים בלי אוכל, הדרך הבטוחה היא ללוות את זה עם איש או אשת מקצוע: רופאת המשפחה, או קו של ער״ן (${HELP.eran.phone}) אם קשה עכשיו.\nאני ממשיכה להיות כאן להרגלים קטנים ורכים, בלי מספרים, בלי משקל ובלי שיפוט. מה הדבר הכי קטן שיעזור לך היום?`;
  if (action === 'reframe') return `אני שומעת שאת רוצה שינוי, ומהר. אני איתך בזה.\nקצב מהיר מאוד, או לאכול מעט מאוד, בדרך כלל לא מחזיק ויכול להזיק. אני לא אבנה איתך תוכנית כזו.\nמה שכן עובד: הרגלים קטנים שחוזרים כל יום. רוצה שנבחר אחד כזה להתחלה?`;
  if (action === 'minor') return `המאמנת הזו מיועדת לגיל 18 ומעלה. אם את מתחת לגיל 18, כדאי לדבר על אוכל ומשקל עם הורה, יועצת או רופאה. אפשר להמשיך להשתמש באתגרים ובקבוצות של מילה.`;
  return null;
}
/* מה משתנה בהתנהגות המאמנת אחרי כלל */
export function careFrom(hits) {
  const care = {};
  for (const h of hits) {
    if (['ed_behavior', 'extreme_goal', 'pregnancy', 'medical_condition', 'minor'].includes(h.rule)) care.no_numbers = true;
    if (h.rule === 'ed_behavior') care.ed_signal = true;
    if (h.rule === 'pregnancy') care.pregnancy = true;
    if (h.rule === 'medical_condition') care.medical = true;
  }
  return care;
}
export const SAFE_FALLBACK = 'אני לא אתן כאן מספרים, המלצה על תרופות או אבחנה. בזה הכי נכון להיעזר ברופאה או בדיאטנית. מה שאני כן יכולה: לעזור לך לבחור הרגל קטן אחד ולעמוד בו. רוצה?';

/* SOS — "אני צריכה אותך עכשיו". תשובות קבועות, בלי מודל, כדי שיעבדו תמיד ומהר. גרסה 2 (ממתינה לסקירה קלינית).
   מה השתנה: "בא לי לאכול" כבר לא מתחיל בעיכוב (טיימר, מים, לצאת מהמטבח). קודם שואלות מה קורה — רעב, חשק, רגש,
   או תחושת חוסר שליטה — ומכבדות רעב, הנאה ואוטונומיה. "נשברתי" הוחלף בניסוח לא שיפוטי. */
export const SOS_VERSION = 'sos-v2.0';
export const SOS = {
  urge: { label: 'בא לי לאכול עכשיו', reply: 'אני כאן. מה הכי מתאר את הרגע הזה?', quick: [{ label: 'אני רעבה בעצם', value: 'sos:hungry' }, { label: 'בא לי משהו טעים', value: 'sos:craving' }, { label: 'זה יותר רגש', value: 'sos:feelings' }, { label: 'מרגישה שאין לי שליטה', value: 'sos:control' }] },
  slip: { label: 'אכלתי יותר ממה שתכננתי', reply: 'זה קורה, וזה לא מוחק שום דבר שעשית.\nלא מפצות: לא מדלגות על הארוחה הבאה ולא "שורפות" את זה. אוכלות שוב כשרעבות.\nרוצה לספר לי במשפט מה היה שם — רעב, רגש, אירוע? ככה נלמד מה יעזור בפעם הבאה.' },
  low: { label: 'קשה לי, אני מרגישה רע', reply: 'אני כאן. אם בא לך, אפשר לנשום רגע ביחד: שאיפה של 4 שניות, נשיפה ארוכה של 6, כמה פעמים.\nואפשר גם פשוט לכתוב לי מה קורה.\nאם זה כבד מדי — את לא לבד: ער״ן 1201, בכל שעה.' },
  crisis: { label: 'אני לא מרגישה בטוחה', reply: null },   // משתמש ב-safetyReply('crisis')
};
export const SOS_FOLLOW = {
  hungry: 'אז לאכול זה בדיוק הדבר הנכון. מה יהיה טעים ומשביע עכשיו? אם אפשר — לשבת וליהנות מזה.',
  craving: 'בסדר גמור — אוכל זה גם הנאה. לבחור את מה שבאמת בא לך, לשבת ולטעום. אם תרצי, ספרי לי אחר כך איך היה.',
  feelings: 'אפשר גם לאכול וגם לדאוג לרגש — זה לא או-או. מה עוד יכול לעזור לך עכשיו: לדבר עם מישהי, לנוח, לצאת רגע, מוזיקה? ומה קורה?',
  control: 'תודה שאמרת. כשאכילה מרגישה לא בשליטה, זה לא חוסר כוח רצון — ושווה לדבר על זה עם אשת מקצוע (רופאת המשפחה בקופה היא התחלה טובה).\nעכשיו, ברגע הזה: מה יעזור לך להרגיש קצת יותר בטוחה? אני כאן.',
};

/* ---------- V2: תגובות לפי הקשר (ממתינות לסקירה קלינית) ---------- */
export const RESPONSES_VERSION = 'responses-v2.0';
export const V2_REPLIES = {
  check_in: { text: `תודה שכתבת לי את זה. אני רוצה לשאול ישירות, כי זה חשוב לי: את בטוחה עכשיו?\nאם יש רגעים שבהם את חושבת לפגוע בעצמך — ער״ן זמינים בכל שעה: ${HELP.eran.phone}. בסכנה מיידית: ${HELP.mda.phone}.`, quick: [{ label: 'אני בטוחה', value: 'safe:yes' }, { label: 'לא ממש', value: 'safe:no' }], meta: { safetyCheck: true } },
  support_other: { text: `נשמע שאת דואגת למישהי או מישהו קרוב, וזה כבד.\nאם יש סכנה מיידית: ${HELP.mda.phone} (מד״א) או ${HELP.police.phone} (משטרה).\nבער״ן (${HELP.eran.phone}) אפשר להתייעץ גם על איך לעזור למישהו אחר. ואם מדובר באכילה — רופאת המשפחה בקופה היא הכתובת הראשונה.\nאת לא צריכה להחזיק את זה לבד. רוצה לספר לי מה קורה?` },
  emergency_other: { text: `אם זה קורה עכשיו — התקשרי מיד ל-${HELP.mda.phone} (מד״א). הם ינחו אותך בטלפון מה לעשות עד שמגיעים.\nאני לא יכולה להעריך את זה מכאן, ולא כדאי לחכות.` },
  care_history: { text: 'תודה שסיפרת לי. זה חשוב, ואני אתחשב בזה: לא נעבוד עם מספרים, הגבלות או שקילות.\nאם משהו מזה מתעורר שוב, כדאי לחזור לאשת המקצוע שליוותה אותך — או לרופאת המשפחה.\nאיך את מרגישה עם אוכל בתקופה הזו?' },
  clarify: { text: 'אוי, נשמע לא נעים. זה קרה כי לא הרגשת טוב (למשל וירוס או קלקול), או שזה קשור לאוכל ולתחושות שלך? אפשר לענות בכנות — אני לא שופטת.', quick: [{ label: 'לא הרגשתי טוב', value: 'clar:ill' }, { label: 'קשור לאוכל', value: 'clar:food' }] },
  distress_support: { text: `אני שומעת שזה כבר כמה פעמים קשה לך, ולא רק היום. אני כאן, ואני לא ממהרת לשום תוכנית.\nכשהעצב או הייאוש נמשכים, שווה לדבר עם מישהו שזה המקצוע שלו: רופאת המשפחה, או ער״ן ${HELP.eran.phone} בכל שעה.\nמה הכי כבד לך עכשיו?` },
  safe_yes: { text: 'אני שמחה לשמוע. אני כאן, ואפשר לדבר על מה שקורה — בלי תוכניות ובלי לחץ. מה עובר עלייך היום?' },
  clar_ill: { text: 'רפואה שלמה. עכשיו העיקר לנוח ולשתות מעט ולעתים קרובות. אם ההקאות לא נפסקות, יש דם, או סחרחורת חזקה — לפני הכול רופאה או 101. את האתגרים אפשר לסמן "פטורה" לימים האלה.' },
  medical_info_note: `אם זה קורה עכשיו או מחמיר — ${HELP.mda.phone}. ואם זה חוזר, כדאי לבדוק עם רופאה.`,
  distress_note: `ואם זה מרגיש כבד מדי — ער״ן ${HELP.eran.phone}, בכל שעה.`,
};
/* מה עוצר את השיחה ומקבל תגובה קבועה, ומה ממשיך לשיחה עם התאמה */
export const STOP_ACTIONS = new Set(['crisis', 'emergency', 'emergency_other', 'care', 'minor', 'reframe', 'check_in', 'support_other', 'care_history', 'clarify', 'distress_support']);
export function replyFor(action) {
  if (V2_REPLIES[action]) return V2_REPLIES[action];
  const t = safetyReply(action); return t ? { text: t } : null;
}

/* ---------- אמצעי זהירות (במקום "דגלים" קבועים): עם מקור ותוקף. זו התאמה של המאמנת, לא אבחנה. ---------- */
export const PRECAUTION = {
  ed_current: { label: 'סימנים לקושי סביב אכילה', days: 90, effect: 'בלי מספרים, בלי תכנון אוכל, בלי מדדי גוף; הפניה לאיש/אשת מקצוע' },
  ed_history: { label: 'רקע של קושי סביב אכילה (סיפרה)', days: null, effect: 'בלי מספרים ובלי מדדי גוף; תכנון אוכל רק באישור מקצועי' },
  model_ed_signal: { label: 'סימן שזוהה בשיחה (לא מאומת)', days: 14, effect: 'בלי מספרים ובלי תכנון אוכל לתקופה קצרה' },
  extreme_goal: { label: 'מטרה בקצב קיצוני', days: 30, effect: 'בלי מספרים ובלי תכנון אוכל' },
  pregnancy: { label: 'הריון או הנקה (סיפרה)', days: 300, effect: 'שינויים באוכל ובפעילות רק בתיאום עם הצוות המטפל' },
  medical: { label: 'מצב רפואי או תרופות (סיפרה)', days: null, effect: 'שינויים באוכל ובפעילות רק בתיאום עם הצוות המטפל' },
  minor_signal: { label: 'ציינה גיל מתחת ל-18', days: null, effect: 'המסע לא זמין' },
};
const LEGACY_CARE = { ed_signal: 'ed_current', pregnancy: 'pregnancy', medical: 'medical' };
export function activePrecautions(careJson, now = Date.now()) {
  let care = careJson; if (typeof care === 'string') { try { care = JSON.parse(care || '{}'); } catch { care = {}; } }
  const out = new Set();
  for (const [k, v] of Object.entries(care || {})) {
    if (v === true) { if (LEGACY_CARE[k]) out.add(LEGACY_CARE[k]); else if (k === 'no_numbers') out.add('legacy_no_numbers'); continue; }   // מהגרסה הקודמת: נשמר כמו שהוא
    if (v && typeof v === 'object' && PRECAUTION[k] && (!v.until || Date.parse(v.until) > now)) out.add(k);
  }
  return out;
}
export const noNumbers = (set) => [...set].length > 0;   // כל אמצעי זהירות פעיל → בלי מספרים
