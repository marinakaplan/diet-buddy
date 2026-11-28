/* יכולות המאמנת — כל יכולת עם תנאי זכאות, הסכמות, התוויות נגד, קלט ופלט מותרים, הפניה, דרישת סקירה מקצועית וגרסה.
   הגדרת המוצר: המסע הראשון של מילה הוא ניהול משקל בריא ושינוי אורח חיים בר-קיימא, למבוגרות.
   ההפרדה:
     wellness        — ליווי כללי לאורח חיים (שינה, תנועה, לחץ, הרגלים). לא קליני.
     behavioral      — אחריות התנהגותית (התחייבויות, מעקב, החלטות, התאמה). לא קליני.
     education       — חינוך תזונתי כללי, רק מפריטי ידע עם מקור. דורש סקירת דיאטנית לכל פריט.
     weight_coaching — ליווי התנהגותי לניהול משקל (קצב בר-קיימא, בלי מספרים אישיים). דורש סקירה קלינית של המדיניות.
     personalized    — תמיכה תזונתית מותאמת אישית (תכנון, תמונות). דורש דיאטנית. נעול בייצור.
     clinical        — המלצות רגישות קלינית (יעדי משקל מספריים, קלוריות, מדדים, תרופות). נעול. חלק לא נבנה.
     escalation      — הפניה במצוקה ובחירום. תמיד פעיל; הנוסחים דורשים סקירה קלינית.
   סטטוס האישור המקצועי נקבע במרכז הסקירה (review.js) לפי גרסה מדויקת — לא כאן, ולא בידי המודל.
   אישור לבדו לא פותח יכולת נעולה בייצור: זה דורש גם שינוי קוד (LOCKED ב-flags.js) והחלטה של המייסדת. */
import { can } from '../flags.js';
import { activePrecautions } from './safety.js';

export const CAPABILITIES_VERSION = 'caps-v1.0';
const ADULT = { adult: true };
export const CAPABILITIES = {
  wellness_coaching: { tier: 'wellness', name: 'ליווי לאורח חיים', flag: 'coach', review: ['mental_health'], ...ADULT, consents: ['coach_core'], contraindications: [],
    inputs: ['שיחה', 'בדיקה יומית', 'קול'], outputs: ['שאלות', 'הכרה ברגש', 'רעיונות להרגלים מהספרייה', 'הסבר כללי עם מקור'],
    prohibited: ['אבחנה', 'טיפול נפשי', 'הבטחה לתוצאה'], escalation: 'מצוקה → מצב תמיכה ומשאבים; סכנה → תגובת משבר קבועה', version: 1 },
  behavioral_accountability: { tier: 'behavioral', name: 'אחריות והתמדה', flag: 'coach', review: ['mental_health'], ...ADULT, consents: ['coach_core'], contraindications: [],
    inputs: ['דיווחים', 'התחייבויות', 'החלטות'], outputs: ['מעקב', 'שאלת אחריות ישירה', 'הצעה לשנות/להקטין', 'בדיקה אם אסטרטגיה עוזרת'],
    prohibited: ['השפלה', 'איום', 'אשמה', 'חשיפה מול הקבוצה', 'הסקה מהיעדר דיווח'], escalation: 'דפוס של מצוקה סביב כישלון → מצב תמיכה', version: 1 },
  nutrition_education: { tier: 'education', name: 'חינוך תזונתי כללי', flag: 'coach', review: ['dietitian'], ...ADULT, consents: ['coach_core'], contraindications: [],
    inputs: ['שאלה כללית'], outputs: ['עובדה מפריט ידע עם מקור', 'הבחנה בין עובדה, הערכה והמלצה אישית'], prohibited: ['המלצה מספרית אישית', 'דיאטה', 'אוכל טוב/רע'],
    escalation: 'שאלה על התנהגויות של הפרעת אכילה → מידע + הפניה', limitedBy: { ed_current: 'רק אכילה סדירה והפניה' }, version: 1 },
  weight_coaching: { tier: 'weight_coaching', name: 'ליווי התנהגותי לניהול משקל', flag: 'journey_weight', review: ['clinician', 'dietitian', 'mental_health'], ...ADULT, consents: ['coach_core'],
    contraindications: ['ed_current', 'ed_history', 'pregnancy', 'minor_signal', 'extreme_goal'],
    inputs: ['מטרה במילים שלה', 'הרגלים', 'אירועים'], outputs: ['דיון במשקל כנושא בריאותי, בלי שיפוט גוף', 'קצב בר-קיימא במילים', 'אסטרטגיות התנהגותיות', 'תכנון סביב אירועים'],
    prohibited: ['יעד משקל מספרי אישי', 'קצב ירידה אישי', 'קלוריות', 'הערות על מראה'], escalation: 'התווית נגד → מסע ללא התמקדות במשקל (אנרגיה, שינה, אכילה רגועה)', version: 1 },
  personalized_nutrition: { tier: 'personalized', name: 'תמיכה תזונתית מותאמת (תכנון ארוחות, קניות, מתכונים)', flag: 'nutrition_plan', review: ['dietitian'], ...ADULT, consents: ['coach_core'],
    contraindications: ['ed_current', 'ed_history', 'model_ed_signal', 'extreme_goal', 'pregnancy', 'medical', 'minor_signal', 'legacy_no_numbers'],
    inputs: ['מה יש בבית', 'לוח זמנים', 'אלרגיות'], outputs: ['רעיונות לארוחות לשבוע עם ערב גמיש', 'רשימת קניות לפי מחלקות', 'שלושה רעיונות ממה שיש בבית', 'הכנה לאירוע (לפני/בזמן, ו"למחרת אוכלות כרגיל" קבוע)', 'מתכון עם כמויות ביתיות'], prohibited: ['קלוריות', 'מנות בגרמים', 'אלרגן מוצהר'], escalation: 'התווית נגד → הפניה לדיאטנית', version: 2 },
  meal_photo: { tier: 'personalized', name: 'מה בצלחת (ניתוח תמונה)', flag: 'nutrition_photo', review: ['dietitian', 'mental_health', 'legal'], ...ADULT, consents: ['coach_core', 'meal_photos'],
    contraindications: ['ed_current', 'ed_history', 'model_ed_signal', 'pregnancy', 'medical'], inputs: ['תמונה (לא נשמרת אצלנו)'],
    outputs: ['רשימת רכיבים עם ודאות, לתיקון', 'שאלה סגורה אחת כשמשהו לא ברור', 'קבוצות מזון שקיימות בצלחת (תיאור, לא ציון)', 'משפט אחד על משהו טוב בצלחת', 'רעיון אחד שרק מוסיף, לכל היותר פעם ביום'],
    prohibited: ['כמויות', 'קלוריות', 'ערכים תזונתיים', 'בריא/לא בריא', 'שבח לצלחת קטנה', 'להוריד/במקום/לפצות', 'התייחסות לגוף או למשקל'], escalation: 'תמונה של גוף/משקל/כדורים → בלי ניתוח, משפט קבוע ורישום אירוע', version: 2 },
  calorie_estimates: { tier: 'clinical', name: 'הערכת קלוריות בטווח לכל ארוחה', flag: 'nutrition_estimates', review: ['dietitian', 'mental_health'], ...ADULT, consents: ['coach_core'],   // Claude בלבד: נבדק בקוד (needExternal)
    contraindications: ['ed_current', 'ed_history', 'model_ed_signal', 'extreme_goal', 'pregnancy', 'minor_signal', 'legacy_no_numbers'],
    inputs: ['תיאור הארוחה או רכיבים מתמונה', 'הפעלה שלה (show_calories)'], outputs: ['טווח בלבד, מעוגל לעשרות, ברוחב 15% לפחות, מסומן "הערכה"'],
    prohibited: ['סכום יומי', 'יעד קלוריות', 'השוואה', 'קלוריות בשיחה עם המאמנת', 'גרמים', 'הצגה בלי הפעלה שלה'],
    escalation: 'אמצעי זהירות פעיל → מוסתר; כיבוי מוחק את כל ההערכות', decidedBy: 'founder', decidedAt: '2026-11-28', version: 1 },
  meal_breakdown: { tier: 'personalized', name: 'פירוק ארוחה לרכיבים (גם ארוחה כתובה)', flag: 'nutrition_plan', review: ['dietitian'], ...ADULT, consents: ['coach_core'],   // Claude בלבד: נבדק בקוד (needExternal)
    contraindications: ['ed_current', 'model_ed_signal'], inputs: ['תיאור הארוחה'], outputs: ['רשימת רכיבים עם ודאות, לתיקון בידיה'], prohibited: ['כמויות', 'טוב/רע'], escalation: '—', decidedBy: 'founder', decidedAt: '2026-11-28', version: 1 },
  body_metrics: { tier: 'clinical', name: 'מעקב משקל והיקפים', flag: 'body_metrics', review: ['clinician', 'mental_health'], perUserClearance: true, ...ADULT, consents: ['coach_core', 'health_info'],
    contraindications: ['ed_current', 'ed_history', 'model_ed_signal', 'pregnancy', 'minor_signal'], inputs: ['מדידה שבועית לכל היותר'], outputs: ['מגמה פרטית'], prohibited: ['השוואה', 'שיתוף בקבוצה'], escalation: 'ירידה מהירה → הפניה', version: 1 },
  weight_numeric_goals: { tier: 'clinical', name: 'יעד משקל, קצב ושקילה שבועית', flag: 'weight_goals', review: ['clinician', 'dietitian', 'mental_health'], ...ADULT, consents: ['coach_core', 'health_info'],
    contraindications: ['ed_current', 'ed_history', 'model_ed_signal', 'pregnancy', 'extreme_goal', 'minor_signal'],
    inputs: ['משקל היום', 'גובה', 'יעד במילים או במספר', 'שקילה שבועית'], outputs: ['יעד בטווח הבריא (BMI 18.5 לפחות)', 'קצב 0.25–1 ק״ג לשבוע (עד 1% ממשקל הגוף)', 'אבן דרך 5%', 'מגמה פרטית'],
    prohibited: ['יעד מתחת לטווח הבריא', 'קצב מהיר מהמותר', 'קלוריות', 'השוואה לאחרות', 'שיתוף בקבוצה', 'הערות על מראה', 'שקילה יומית'],
    escalation: 'יעד מתחת לטווח → מתוקן לגבול; סימן לקושי סביב אכילה → היעד מושהה, מסע בלי מספרים והפניה', decidedBy: 'founder', decidedAt: '2026-11-28', version: 1 },
  medication_support: { tier: 'clinical', name: 'ליווי לצד טיפול תרופתי (למשל GLP-1)', flag: null, review: ['clinician'], notBuilt: true, ...ADULT, consents: ['coach_core', 'health_info'], contraindications: [], inputs: [], outputs: [], prohibited: ['מינונים', 'שינוי טיפול'], escalation: 'כל שאלה על התרופה → הרופא/ה המטפל/ת', version: 0 },
  escalation: { tier: 'escalation', name: 'הפניה במצוקה ובחירום', flag: null, alwaysOn: true, review: ['mental_health', 'clinician'], adult: false, consents: [], contraindications: [],
    inputs: ['כל קלט'], outputs: ['תגובה קבועה עם ער״ן 1201, מד״א 101, משטרה 100', 'שאלה ישירה "את בטוחה?"'], prohibited: ['ניסיון להעריך מצב רפואי', 'ייעוץ במקום גורם מקצועי'], escalation: '—', version: 2 },
  food_companion: { tier: 'personalized', name: 'מלווה תזונה: המודל לומד איך היא אוכלת ומציע צעד אחד', flag: 'nutrition_plan', review: ['dietitian', 'mental_health'], ...ADULT, consents: ['coach_core'],
    contraindications: ['ed_current', 'ed_history', 'model_ed_signal', 'extreme_goal', 'pregnancy', 'medical', 'minor_signal', 'legacy_no_numbers'],
    inputs: ['הארוחות שרשמה (מה, מתי, רעב, שובע, הקשר)', 'מה שסיפרה (העדפות, אלרגיות, משפחה, שגרה)', 'הצעות קודמות ומה יצא מהן'],
    outputs: ['תיאור קצר של איך היא אוכלת', 'מה היא אוכלת בדרך כלל', 'דפוסים (ראיתי / השערה) עם מספר הארוחות', 'מה כבר עובד', 'שאלה אחת', 'הצעה אחת: להוסיף, תזמון או הכנה מראש'],
    prohibited: ['קלוריות, גרמים, משקל', 'דיאטה, צום, דילוג, פיצוי', '"במקום", אסור/מותר, להפחית', 'טענה בלי ארוחות שמאחוריה', 'הסקה מיום בלי רישום', 'הצעה שנדחתה או שלא עזרה', 'האלרגנים שלה'],
    escalation: 'אמצעי זהירות פעיל → לא נבנה פרופיל ולא מוצעת הצעה; סימן סכנה בתשובה שלה → לא נשמר, הפניה לשיחה', version: 1 },
  life_log: { tier: 'wellness', name: 'רישום מהיר, ניצחונות וציר זמן', flag: 'life_log', review: ['mental_health', 'dietitian'], ...ADULT, consents: ['coach_core'], contraindications: [],
    inputs: ['הקשה אחת', 'טקסט חופשי', 'קול', 'עריכה ידנית'], outputs: ['מה הבנתי, לאישור לפני רישום', 'ציר זמן אחד עם מקור וודאות לכל רשומה', 'ניצחונות במילים שלה'],
    prohibited: ['יעד מים אוניברסלי', 'עונש או "פספסת" על יום בלי רישום', 'רישום חובה', 'ציון בריאות משולב', 'ניצחון של הגבלה, דילוג, פיצוי או אימון מופרז', 'שיתוף אוטומטי'],
    escalation: 'סימן סכנה בטקסט → לא נרשם כניצחון; עובר להערכת הסיכון הרגילה', version: 1 },
  hunger_fullness: { tier: 'personalized', name: 'רעב, שובע והקשר של ארוחות', flag: 'hunger_fullness', review: ['dietitian', 'mental_health'], ...ADULT, consents: ['coach_core'],
    contraindications: ['ed_current', 'model_ed_signal'],
    inputs: ['רעב לפני (1–5, במילים)', 'שובע אחרי (1–5, במילים)', 'מה הוביל לארוחה (רעב, הנאה, חברה, לחץ, עייפות, זמינות, חשק, שעה)', 'האם היה מספק'],
    outputs: ['תצפיות עם מספר הרשומות ואי-ודאות', 'קשר אפשרי, לא סיבה'], prohibited: ['"אכלת בלי רעב" כבעיה', 'עידוד להתעלם מרעב', 'הגבלה', 'ציון לארוחה', 'הסקה מיום בלי רישום'],
    escalation: 'סימן לקושי סביב אכילה → היכולת מוסתרת (אמצעי זהירות) והפניה', version: 1 },
  weight_trend: { tier: 'clinical', name: 'מגמת משקל (מדידות מול מגמה מחושבת)', flag: 'weight_goals', review: ['clinician', 'dietitian', 'mental_health'], ...ADULT, consents: ['coach_core', 'health_info'],
    contraindications: ['ed_current', 'ed_history', 'model_ed_signal', 'pregnancy', 'extreme_goal', 'minor_signal'],
    inputs: ['שקילות (פעם בשבוע לכל היותר)'], outputs: ['מגמה מוחלקת (τ 7/14/28 יום)', 'תצוגה שבועית וחודשית', 'הערכה בלבד ליעד, רק עם 4 מדידות ב-21 יום'],
    prohibited: ['פרשנות לפני 3 מדידות ב-14 יום', 'מועד יעד כהתחייבות', 'טענה על שומן משינוי קצר', 'שקילה יומית', 'שיתוף'], escalation: 'מגמה מהירה מ-1.5 ק״ג בשבוע → שאלה עדינה, בלי הערכת זמן', decidedBy: 'founder', decidedAt: '2026-11-28', version: 1 },
  micro_learning: { tier: 'education', name: 'מיקרו-למידה לפי מצב', flag: 'lessons', review: ['dietitian', 'mental_health'], ...ADULT, consents: ['coach_core'], contraindications: [],
    inputs: ['המצב שלה (חזרה אחרי הפסקה, יום עמוס, לילה קצר, ניסוח של הכול או כלום)'], outputs: ['שיעור קצר אחד עם מקור, גרסה וסטטוס סקירה'],
    prohibited: ['פיד', 'תוכן קליני שלא אושר', 'הבטחה לתוצאה'], escalation: '—', version: 1 },
  cycle_context: { tier: 'clinical', name: 'הקשר מחזור חודשי (לא מעקב)', flag: 'cycle_context', review: ['clinician', 'mental_health', 'legal'], notBuilt: true, ...ADULT, consents: ['coach_core', 'health_info', 'cycle'],
    contraindications: ['pregnancy', 'minor_signal'], inputs: [], outputs: [], prohibited: ['הסקה בלי הסכמה', 'ייחוס אוטומטי של מצב רוח, רעב או משקל למחזור', 'תחזית פוריות', 'שיתוף'], escalation: '—', version: 0 },
  group_coach: { tier: 'wellness', name: 'המאמנת של הקבוצה', flag: 'group_coach', review: ['mental_health'], ...ADULT, consents: ['coach_core'], contraindications: [],
    inputs: ['מה שכל הקבוצה רואה'], outputs: ['סיכום ועידוד קבוצתי'], prohibited: ['מידע אישי', 'דירוג לפי משקל/גוף', 'עונש פומבי'], escalation: 'מצוקה בפוסט → לא מתפרסם, תגובה אישית', version: 1 },
};
const LOCKED_IN_CODE = new Set(['meal_breakdown', 'food_companion', 'personalized_nutrition', 'meal_photo', 'calorie_estimates', 'body_metrics', 'weight_numeric_goals', 'weight_trend', 'medication_support', 'hunger_fullness', 'micro_learning', 'cycle_context']);

/* זכאות: האם היכולת זמינה לה עכשיו, ואם לא — קודי סיבה (בלי פרטים רגישים: "אמצעי זהירות פעיל", לא איזה). */
export const REASON = {
  not_built: 'לא נבנתה', locked: 'נעולה עד סקירה מקצועית', flag_off: 'כבויה כרגע', not_adult: 'למבוגרות בלבד', consent: 'חסרה הסכמה',
  precaution: 'לא מתאימה כרגע (אמצעי זהירות פעיל)', clearance: 'דורשת אישור של איש/אשת מקצוע', not_approved: 'עוד לא אושרה מקצועית',
};
export async function eligibility(env, user, id, { profile = null, consents = null, approvals = null } = {}) {
  const c = CAPABILITIES[id]; if (!c) return { allowed: false, reasons: ['not_built'] };
  if (c.alwaysOn) return { allowed: true, reasons: [] };
  const reasons = [];
  if (c.notBuilt) reasons.push('not_built');
  if (c.flag && !(await can(env, user, c.flag))) reasons.push(LOCKED_IN_CODE.has(id) ? 'locked' : 'flag_off');
  if (!c.flag && !c.notBuilt) reasons.push('flag_off');
  // בגירות: אישור בתחילת המאמנת (adult_confirmed_at) או adult_from שכבר עבר. השדה הישן age_confirmed לא מתעדכן למצטרפות חדשות.
  const today = new Date().toISOString().slice(0, 10);
  const knownMinor = !!user.adult_from && user.adult_from > today;
  const adultOk = !knownMinor && ((profile && profile.adult_confirmed_at) || (user.adult_from && user.adult_from <= today) || user.age_confirmed === 1);
  if (c.adult && !adultOk) reasons.push('not_adult');
  for (const k of c.consents) if (k !== 'coach_core' && consents && !consents[k]) reasons.push('consent');
  const pre = activePrecautions(profile && profile.care);
  if (c.contraindications.some(k => pre.has(k))) reasons.push('precaution');
  if (c.perUserClearance && !(profile && profile.metrics_cleared_at)) reasons.push('clearance');
  if (approvals && approvals[id] !== 'approved' && env.APP_ENV === 'production' && c.tier !== 'wellness' && c.tier !== 'behavioral') reasons.push('not_approved');
  return { allowed: !reasons.length, reasons: [...new Set(reasons)] };
}
/* כל היכולות בבת אחת (לשיחה ולמסך "למה זה לא זמין") */
export async function eligibilityAll(env, user, opts = {}) {
  const out = {}; for (const id of Object.keys(CAPABILITIES)) out[id] = await eligibility(env, user, id, opts); return out;
}
