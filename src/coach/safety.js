/* Clinical Safety Engine — כללים קבועים שרצים לפני כל קריאה למודל ואחריה, וגם בלי מודל.
   לא מאבחן ולא מחליף איש מקצוע. תפקידו: לזהות מצבים שבהם המאמנת חייבת לעצור, להפנות לעזרה,
   או להימנע ממספרים (קלוריות, משקל, קצב ירידה). נשמר רק מזהה הכלל שהופעל (safety_events), לא הטקסט.
   הכללים והמספרים כאן דורשים בדיקה של איש/אשת מקצוע לפני שימוש רחב (ראו docs/AI-COACH-STATUS.md). */
import { uid } from '../util.js';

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
export function screenOutput(text) {
  const t = String(text || '');
  return OUTPUT_RULES.filter(([, re]) => re.test(t)).map(([rule]) => rule);
}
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

/* SOS — "אני צריכה אותך עכשיו". תשובות קבועות, בלי מודל, כדי שיעבדו תמיד ומהר. */
export const SOS = {
  urge: { label: 'בא לי לאכול, ואני לא רעבה', reply: 'בואי נעצור רגע ביחד. לא אסור, רק לעצור.\n1. שימי טיימר ל-10 דקות.\n2. כוס מים, ואם אפשר, לצאת רגע מהמטבח.\n3. שאלי את עצמך: מה אני מרגישה עכשיו? עייפות, שעמום, לחץ, עצב?\nאם אחרי 10 דקות עדיין בא לך, אכלי בישיבה, לאט, בלי מסך ובלי אשמה. זה בסדר גמור.' },
  slip: { label: 'נשברתי היום', reply: 'זה קורה לכולן, וזה לא מוחק שום דבר שעשית.\nבלי "לפצות": לא מדלגות על הארוחה הבאה ולא מענישות.\nהארוחה הבאה כרגיל, והאתגר של מחר מחכה לך כמו שהוא.\nרוצה לכתוב לי במשפט אחד מה קרה? ככה נלמד מה עוזר לך.' },
  low: { label: 'קשה לי, אני מרגישה רע', reply: 'אני כאן. בואי ננשום רגע: שאיפה של 4 שניות, נשיפה ארוכה של 6. חמש פעמים.\nאחר כך, אם אפשר, שלחי הודעה למישהי שאת אוהבת.\nאם זה כבד מדי, את לא לבד: ער״ן 1201, כל שעות היממה.' },
  crisis: { label: 'אני לא מרגישה בטוחה', reply: null },   // משתמש ב-safetyReply('crisis')
};
