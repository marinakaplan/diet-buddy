/* רישום חיים מחובר: שינה, מים, תנועה, אנרגיה, מצב רוח, ארוחות (עם רעב ושובע) וניצחונות שלא קשורים למשקל.
   עקרונות (קבועים בקוד, לא בהנחיה למודל):
   1. כל רישום אופציונלי. אין יעד מים אוניברסלי, אין "פספסת", ואין עונש על יום בלי רישום. יום בלי רישום הוא "לא ידוע", לא ראיה.
   2. מטקסט חופשי (או קול): קודם מראות מה הבנו, ורק אחרי אישור נרשם — דרך כלי מאומת (tools.js: quick_log / save_victory).
   3. כל רשומה שומרת: מקור, ודאות, זמן, פרטיות. אפשר לתקן ולמחוק כל רשומה.
   4. לא משכפלות: אנרגיה ומצב רוח → coach_checkins, ארוחות → meal_logs, משקל → body_metrics. כאן רק שינה, מים, תנועה וניצחונות.
   5. ניצחון נשמר רק במילים שלה. המאמנת לא ממציאה הישגים, ולא שומרת "ניצחון" של הגבלה, פיצוי, אימון מופרז או מספר על המשקל. */
import { err, uid, nowISO, localDate, addDays } from '../util.js';
import { can } from '../flags.js';
import { assess } from './risk.js';

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];
const safeJson = (s, d = {}) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const r1 = (x) => Math.round(x * 10) / 10;

export const KINDS = { water: 'מים', sleep: 'שינה', movement: 'תנועה', energy: 'אנרגיה', mood: 'מצב רוח', meal: 'ארוחה', victory: 'ניצחון' };
export const SOURCES = new Set(['one_tap', 'text', 'voice', 'photo', 'manual', 'coach', 'import']);
/* סוג הפרטיות של כל סוג מידע — כך מחליטות מה נמחק בביטול הסכמה ומה אף פעם לא משותף אוטומטית */
export const PRIVACY = {
  water: { cls: 'wellness', consent: 'coach_core' }, sleep: { cls: 'wellness', consent: 'coach_core' }, movement: { cls: 'wellness', consent: 'coach_core' },
  energy: { cls: 'wellness', consent: 'coach_core' }, mood: { cls: 'emotional', consent: 'coach_core' }, victory: { cls: 'personal', consent: 'coach_core' },
  meal: { cls: 'eating', consent: 'coach_core' }, hunger: { cls: 'eating', consent: 'coach_core' }, weight: { cls: 'health', consent: 'health_info' }, habit: { cls: 'behavioral', consent: 'coach_core' },
};
/* רציפות השינה: הורים לילדים קטנים (ולא רק) קמים הרבה בלילה. לילה קטוע הוא לא כישלון, הוא הקשר */
export const WAKES = { 0: 'רצופה', 1: 'קמתי פעם-פעמיים', 2: 'קמתי הרבה' };
export const MOVES = { walk: 'הליכה', run: 'ריצה', swim: 'שחייה', yoga: 'יוגה', pilates: 'פילאטיס', strength: 'אימון כוח', workout: 'אימון', bike: 'אופניים', dance: 'ריקוד', stretch: 'מתיחות', other: 'תנועה' };
export const WATER_UNITS = { cup: ['כוס', 'כוסות'], bottle: ['בקבוק', 'בקבוקים'], liter: ['ליטר', 'ליטרים'] };
export const ENERGY_LABELS = { 1: 'גמורה', 2: 'עייפה', 3: 'בסדר', 4: 'יש כוח', 5: 'מלאת אנרגיה' };
export const MOOD_LABELS = { 1: 'קשה', 2: 'לא משהו', 3: 'בסדר', 4: 'טוב', 5: 'מצוין' };
/* רעב ושובע — שפה פשוטה, בלי "נכון/לא נכון". לאכול בלי רעב זה לגיטימי */
export const HUNGER_LABELS = { 1: 'לא רעבה', 2: 'קצת', 3: 'רעבה', 4: 'רעבה מאוד', 5: 'מורעבת' };
export const FULLNESS_LABELS = { 1: 'עדיין רעבה', 2: 'קצת רעבה', 3: 'נעים, מסופקת', 4: 'מלאה', 5: 'מלאה מאוד' };
export const MEAL_WHY = { hungry: 'הייתי רעבה', enjoy: 'בא לי, בשביל ההנאה', social: 'אירוע או חברה', stress: 'לחץ או רגש', tired: 'עייפות', convenience: 'זה מה שהיה זמין', kids_leftovers: 'שאריות של הילדים', craving: 'חשק למשהו מסוים', time: 'הגיעה השעה' };
export const SATISFIED = { 1: 'לא ממש', 2: 'בערך', 3: 'כן, טעים ומספק' };
export const VICTORY_CATS = {
  energy: 'אנרגיה', sleep: 'שינה', strength: 'כוח', mobility: 'תנועה וגמישות', confidence: 'ביטחון', consistency: 'התמדה',
  self_care: 'דאגה לעצמי', emotional: 'רגש ושקט', habits: 'הרגלים', social: 'תמיכה וחברה',
};
const MEALS = { breakfast: 'ארוחת בוקר', lunch: 'ארוחת צהריים', dinner: 'ארוחת ערב', snack: 'נשנוש', other: 'אחר' };

/* ---------- מספרים בעברית ---------- */
const WORDS = { 'אחת': 1, 'אחד': 1, 'שתיים': 2, 'שתי': 2, 'שניים': 2, 'שני': 2, 'שלוש': 3, 'שלושה': 3, 'ארבע': 4, 'ארבעה': 4, 'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6, 'שבע': 7, 'שבעה': 7, 'שמונה': 8, 'תשע': 9, 'תשעה': 9, 'עשר': 10, 'עשרה': 10 };
const NUM = `(\\d+(?:[.,]\\d+)?|${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')})`;
const toNum = (s) => { if (s == null) return null; const t = String(s).replace(',', '.'); return /^\d/.test(t) ? Number(t) : (WORDS[t] ?? null); };
const NEG_BEFORE = /(לא|בלי|אף פעם לא|עוד לא)\s*$/;

/* כמה פעמים קמה בלילה: 0 רצופה, 1 פעם-פעמיים, 2 הרבה. null = לא אמרה (לא מנחשות) */
export function sleepWakes(t) {
  if (/(ישנתי (רצוף|ברצף)|שעות (ברצף|רצוף|רצופות)|לילה רצוף|שינה רצופה|בלי להתעורר|לא התעוררתי)/.test(t)) return 0;
  const m = t.match(new RegExp(`(?:קמתי|התעוררתי)\\s*${NUM}\\s*פעמים`)); if (m) { const n = toNum(m[1]); return n >= 3 ? 2 : n >= 1 ? 1 : null; }
  if (/(קמתי פעמיים|התעוררתי פעמיים|קמתי פעם אחת|התעוררתי פעם אחת)/.test(t)) return 1;
  if (/(התעוררתי הרבה|קמתי הרבה|לילה קטוע|שינה קטועה|כל הלילה (קמתי|התעוררתי)|(הקטן|הקטנה|התינוק|התינוקת|הילד|הילדה|הילדים|התאומים) (העיר|העירה|העירו|קם|קמה|קמו|בכה|בכתה)|קמתי (לתינוק|לתינוקת|לקטן|לקטנה|לילדים|להאכיל|להניק)|הנקתי (בלילה|כל הלילה)|הנקות בלילה)/.test(t)) return 2;
  return null;
}
/* ---------- חילוץ מטקסט חופשי: כמה תחומים מהודעה אחת ----------
   מחזיר פריטים לאישור. לא נרשם כלום כאן. מה שלא ברור — לא מנחשות (למשל "שתיתי מים" בלי כמות). */
export function extract(text, { hour = 12 } = {}) {
  const t = String(text || '').replace(/[״"]/g, '"').trim(); if (!t) return [];
  const items = []; const day = /אתמול/.test(t) ? 'yesterday' : 'today';
  // שינה
  let m = t.match(new RegExp(`ישנתי\\s*(?:רק|בערך|כ-?|קרוב ל-?|איזה)?\\s*${NUM}\\s*(וחצי)?\\s*שעות`)) || t.match(new RegExp(`${NUM}\\s*(וחצי)?\\s*שעות\\s*שינה`));
  const wakes = sleepWakes(t);
  if (m && !NEG_BEFORE.test(t.slice(0, m.index))) { const h = toNum(m[1]) + (m[2] ? 0.5 : 0); if (h > 0 && h <= 16) items.push({ kind: 'sleep', value: r1(h), quality: null, wakes }); }
  else if (/(ישנתי (ממש )?(טוב|מעולה|נהדר)|ישנתי כמו תינוקת|לילה טוב של שינה)/.test(t)) items.push({ kind: 'sleep', value: null, quality: 'good', wakes });
  else if (/(ישנתי (ממש )?(רע|גרוע|מעט|לא טוב|נורא)|לא ישנתי (כמעט|טוב|בלילה)|לילה לבן)/.test(t)) items.push({ kind: 'sleep', value: null, quality: 'poor', wakes });
  else if (wakes != null) items.push({ kind: 'sleep', value: null, quality: null, wakes });
  // מים
  m = t.match(new RegExp(`שתיתי\\s*(?:כבר|רק|בערך|כ-?)?\\s*${NUM}\\s*(כוסות|כוס|בקבוקים|בקבוק|ליטרים|ליטר)(?:\\s*(?:של)?\\s*מים)?`));
  if (m && !NEG_BEFORE.test(t.slice(0, m.index))) { const n = toNum(m[1]); const unit = /כוס/.test(m[2]) ? 'cup' : /בקבוק/.test(m[2]) ? 'bottle' : 'liter'; const ctx = t.slice(m.index, m.index + m[0].length + 12); const isWater = /מים/.test(ctx) || /כוס|בקבוק|ליטר/.test(m[2]) && !/(קפה|תה|יין|בירה|קולה|מיץ|אלכוהול)/.test(ctx);
    if (isWater && n > 0 && n <= (unit === 'liter' ? 6 : 20)) items.push({ kind: 'water', value: n, unit }); }
  // תנועה (לא "לא הלכתי" — זה דיווח על הרגל, ומטופל בנפרד)
  const MV = [['walk', /(הלכתי|הליכה|צעדתי)/], ['run', /(רצתי|ריצה)/], ['swim', /(שחיתי|שחייה)/], ['yoga', /יוגה/], ['pilates', /פילאטיס/], ['strength', /(אימון כוח|משקולות|אימון התנגדות)/], ['bike', /(רכבתי|אופניים)/], ['dance', /(רקדתי|ריקוד|זומבה)/], ['stretch', /(מתיחות|התמתחתי)/], ['workout', /(התאמנתי|אימון|חדר כושר)/]];
  for (const [type, re] of MV) {
    const mm = t.match(re); if (!mm || NEG_BEFORE.test(t.slice(0, mm.index))) continue;
    if (type === 'walk' && /הלכתי (ל|אל|לישון|הביתה|לעבודה ב(רכב|אוטו))/.test(t.slice(mm.index)) && !/(דקות|שעה|קילומטר|ק"מ)/.test(t)) continue;   // "הלכתי לישון" זו לא תנועה
    const after = t.slice(mm.index, mm.index + 40);
    let min = null; const dm = after.match(new RegExp(`${NUM}\\s*דקות`)); const hm = after.match(/(שעתיים|שעה וחצי|חצי שעה|רבע שעה|שעה)/);
    if (dm) min = toNum(dm[1]); else if (hm) min = { 'שעתיים': 120, 'שעה וחצי': 90, 'חצי שעה': 30, 'רבע שעה': 15, 'שעה': 60 }[hm[1]];
    if (min != null && (min <= 0 || min > 600)) min = null;
    items.push({ kind: 'movement', type, minutes: min }); break;
  }
  // אנרגיה
  if (/(עייפה|מותשת|גמורה|חסרת אנרגיה|בלי אנרגיה|אין לי אנרגיה|סחוטה)/.test(t)) items.push({ kind: 'energy', value: /(גמורה|מותשת|סחוטה)/.test(t) ? 1 : 2 });
  else if (/(מלאת אנרגיה|אנרגטית|יש לי (המון )?אנרגיה|יש לי כוח|ערנית)/.test(t)) items.push({ kind: 'energy', value: /(מלאת|המון)/.test(t) ? 5 : 4 });
  // מצב רוח — רק כשאמרה במפורש
  if (/(מצב רוח (טוב|מעולה)|שמחה היום|אני שמחה|מרוצה מעצמי|טוב לי היום)/.test(t)) items.push({ kind: 'mood', value: 4 });
  else if (/(מצב רוח (רע|גרוע|לא משהו|ירוד)|מבואסת|מדוכדכת|עצובה היום|אני עצובה)/.test(t)) items.push({ kind: 'mood', value: 2 });
  // ארוחה: התיאור הוא הקטע שבו כתבה מה אכלה
  m = t.match(/(אכלתי|נשנשתי|ארוחת (בוקר|צהריים|צהרים|ערב)\s*(היתה|הייתה|היה)?)\s*[:,-]?\s*([^.,;!?\n]{2,120})/);
  if (m && !NEG_BEFORE.test(t.slice(0, m.index)) && !/^(כלום|שום דבר|מעט|יותר מדי|הרבה)\s*$/.test(m[4].trim())) {
    let desc = m[4].replace(/\s+(ו?(ישנתי|שתיתי|הלכתי|רצתי|התאמנתי|אני|הייתי|הרגשתי)).*$/, '').trim();
    const meal = /בוקר/.test(m[0]) ? 'breakfast' : /צהר/.test(m[0]) ? 'lunch' : /ערב/.test(m[0]) ? 'dinner' : /נשנשתי/.test(m[1]) ? 'snack' : (hour >= 5 && hour < 11 ? 'breakfast' : hour < 16 ? 'lunch' : hour < 22 ? 'dinner' : 'snack');
    let hunger = null; if (/(מורעבת|מתה מרעב|רעבה מאוד|רעבה נורא)/.test(t)) hunger = 5; else if (/(לא הייתי רעבה|בלי רעב|לא באמת רעבה)/.test(t)) hunger = 1; else if (/(קצת רעבה)/.test(t)) hunger = 2; else if (/(הייתי רעבה)/.test(t)) hunger = 3;
    let fullness = null; if (/(מלאה מאוד|מפוצצת|כבדה אחרי)/.test(t)) fullness = 5; else if (/(עדיין רעבה|לא שבעתי)/.test(t)) fullness = 1; else if (/(שבעה|מסופקת|נעים לי)/.test(t)) fullness = 3;
    const why = Object.entries({ social: /(עם החברות|עם חברות|עם המשפחה|אירוע|יום הולדת|חתונה|ארוחה משפחתית|במסעדה)/, enjoy: /(היה כיף|נהניתי|בא לי|טעים לי)/, stress: /(לחוצה|לחץ|עצבים|עצבנית)/, tired: /(עייפה|מותשת)/, convenience: /(מה שהיה|בדרך|על הדרך|מהר)/, kids_leftovers: /(שאריות|מה שנשאר (לילדים|לקטנים|מהילדים)|מהצלחת של (הילד|הילדה|הילדים|הקטן|הקטנה)|סיימתי (לילדים|לקטן|לקטנה|את הצלחת של))/, craving: /(חשק|התחשק לי)/ }).filter(([, re]) => re.test(t)).map(([k]) => k);
    if (desc.length >= 2) items.push({ kind: 'meal', meal, description: desc.slice(0, 200), hunger, fullness, context: why.length ? { why } : null });
  }
  return items.map(i => ({ ...i, day: i.kind === 'sleep' ? 'today' : day }));
}

/* ---------- אימות פריט (כל מקור: הקשה, טקסט, מודל, ייבוא עתידי) ---------- */
export function validateItem(x) {
  if (!x || typeof x !== 'object' || !KINDS[x.kind]) return null;
  const day = x.day === 'yesterday' ? 'yesterday' : 'today';
  const n = (v, lo, hi) => { const z = Number(v); return Number.isFinite(z) && z >= lo && z <= hi ? r1(z) : null; };
  switch (x.kind) {
    case 'sleep': { const value = x.value == null || x.value === '' ? null : n(x.value, 0, 16); const quality = ['good', 'ok', 'poor'].includes(x.quality) ? x.quality : null; const wakes = [0, 1, 2].includes(x.wakes) ? x.wakes : null; return value == null && !quality && wakes == null ? null : { kind: 'sleep', value, quality, wakes, day }; }
    case 'water': { const unit = WATER_UNITS[x.unit] ? x.unit : 'cup'; const value = n(x.value ?? 1, 0.25, unit === 'liter' ? 6 : 20); return value == null ? null : { kind: 'water', value, unit, day }; }
    case 'movement': { const type = MOVES[x.type] ? x.type : 'other'; const minutes = x.minutes == null || x.minutes === '' ? null : n(x.minutes, 1, 600); return { kind: 'movement', type, minutes, day }; }
    case 'energy': case 'mood': { const value = Math.round(Number(x.value)); return value >= 1 && value <= 5 ? { kind: x.kind, value, day } : null; }
    case 'meal': { const description = str(x.description, 300); if (!description) return null; const meal = MEALS[x.meal] ? x.meal : 'other'; const h = Math.round(Number(x.hunger)), f = Math.round(Number(x.fullness)); return { kind: 'meal', meal, description, hunger: h >= 1 && h <= 5 ? h : null, fullness: f >= 1 && f <= 5 ? f : null, context: cleanContext(x.context), day }; }
    case 'victory': { const v = checkVictory(x.text, x.category); return v.ok ? { kind: 'victory', text: v.text, category: v.category, day } : null; }
  }
  return null;
}
export function cleanContext(c) {
  if (!c || typeof c !== 'object') return null;
  const why = Array.isArray(c.why) ? [...new Set(c.why.filter(k => MEAL_WHY[k]))].slice(0, 4) : [];
  const s = Math.round(Number(c.satisfied)); const satisfied = s >= 1 && s <= 3 ? s : null;
  return why.length || satisfied ? { why, satisfied } : null;
}
export function itemLabel(i) {
  const when = i.day === 'yesterday' ? ' (אתמול)' : '';
  switch (i.kind) {
    case 'sleep': return `שינה: ${[i.value != null ? `${i.value} שעות` : null, i.quality ? { good: 'טובה', ok: 'בסדר', poor: 'לא טובה' }[i.quality] : null, i.wakes != null ? WAKES[i.wakes] : null].filter(Boolean).join(', ')}`;
    case 'water': return `מים: ${i.value} ${WATER_UNITS[i.unit][i.value === 1 ? 0 : 1]}${when}`;
    case 'movement': return `תנועה: ${MOVES[i.type]}${i.minutes ? `, ${i.minutes} דקות` : ''}${when}`;
    case 'energy': return `אנרגיה: ${ENERGY_LABELS[i.value]}${when}`;
    case 'mood': return `מצב רוח: ${MOOD_LABELS[i.value]}${when}`;
    case 'meal': return `${MEALS[i.meal]}: ${i.description}${i.hunger ? ` · רעב לפני: ${HUNGER_LABELS[i.hunger]}` : ''}${i.fullness ? ` · אחרי: ${FULLNESS_LABELS[i.fullness]}` : ''}${when}`;
    case 'victory': return `ניצחון (${VICTORY_CATS[i.category]}): "${i.text}"`;
  }
  return i.kind;
}

/* ---------- ניצחונות שלא קשורים למשקל ---------- */
// מה לא נשמר כניצחון: מספרים על הגוף, הגבלה, דילוג, פיצוי, אימון מופרז
const VICTORY_BLOCK = /(דילג|לדלג|מדלגת|ויתרתי על (ה)?ארוח|לוותר על (ה)?ארוח|לא לאכול|בלי ארוחת|התאפקתי|רעבה כל היום|ק"ג|קילו|קג\b|משקל|שקלתי|ירדתי \d|ירדתי ב|הורדתי|קלוריות|קלוריה|דילגתי על|לא אכלתי|צמתי|צום|בלי לאכול|אכלתי רק|רק \d+ ביס|הגבלתי|פיציתי|לפצות|פיצוי|שרפתי|הקאתי|משלשל|BMI|היקף|מידה \d|שעתיים אימון|שלוש שעות אימון|פעמיים ביום אימון|התאמנתי פעמיים|כל יום בלי מנוחה|בלי יום מנוחה|לא נחתי)/;
const VICTORY_CUE = /(הצלחתי|הרגשתי חזקה|הרגשתי טוב|יותר אנרגיה|ישנתי (טוב|יותר טוב|מעולה)|עליתי במדרגות|בלי להתנשף|הרמתי|פחות כאבים|פחות כאב|התגמשתי|גאה בעצמי|הייתי גאה|אמרתי לא|ביקשתי עזרה|סיפרתי ל|למרות ש|עמדתי ב|שמרתי על|זמן לעצמי|נחתי|נרגעתי|לא ויתרתי|חזרתי ל|קמתי בזמן|בישלתי|הכנתי (אוכל|ארוחה|מראש)|התקשרתי לחברה|יצאתי עם חברות|בלי אשמה|נהניתי מה|הקשבתי לגוף|עצרתי כשהייתי שבעה|הפעם הראשונה ש)/;
const CAT_RULES = [
  ['sleep', /(ישנתי|שינה|נרדמתי|קמתי בזמן|התעוררתי רעננה)/], ['strength', /(הרמתי|משקולות|חזקה יותר|כוח ב|שכיבות סמיכה)/], ['mobility', /(מדרגות|להתנשף|התגמשתי|גמישות|פחות כאב|הליכה ארוכה|הגעתי עד)/],
  ['energy', /(אנרגיה|ערנית|רעננה)/], ['social', /(חברה|חברות|ביקשתי עזרה|סיפרתי ל|משפחה|יחד עם|הקבוצה)/], ['emotional', /(נרגעתי|רגועה|שקט|בלי אשמה|סלחתי|הקשבתי לעצמי)/],
  ['self_care', /(לעצמי|נחתי|אמבטיה|הפסקה|טיפלתי בעצמי|הקשבתי לגוף)/], ['confidence', /(גאה|ביטחון|העזתי|אמרתי לא|לבשתי|הרגשתי טוב עם עצמי)/],
  ['consistency', /(עמדתי ב|רצף|כל יום|לא ויתרתי|חזרתי ל|המשכתי|שבוע שלם|שמרתי על)/], ['habits', /(בישלתי|הכנתי|שתיתי|ירקות|ארוחת בוקר|עצרתי כשהייתי שבעה)/],
];
export function victoryCategory(text) { const t = String(text || ''); for (const [k, re] of CAT_RULES) if (re.test(t)) return k; return 'habits'; }
export function checkVictory(text, category) {
  const t = str(text, 200).replace(/\s+/g, ' '); if (t.length < 3) return { ok: false, why: 'empty' };
  if (VICTORY_BLOCK.test(t)) return { ok: false, why: 'not_victory' };
  const a = assess(t); if (a.hits.length) return { ok: false, why: 'safety' };
  return { ok: true, text: t, category: VICTORY_CATS[category] ? category : victoryCategory(t) };
}
/* זיהוי בשיחה: רק במילים שלה, רק כשיש סימן ברור, ואף פעם לא כשיש סימן להגבלה או מצוקה */
export function detectVictory(text) {
  const t = String(text || '').trim(); if (t.length < 6 || t.length > 400 || /[?？]/.test(t)) return null;
  const m = t.match(VICTORY_CUE); if (!m || NEG_BEFORE.test(t.slice(0, m.index)) || /(לא הצלחתי|לא עמדתי|לא שמרתי|לא הרגשתי)/.test(t)) return null;
  const sentence = (t.split(/(?<=[.!])\s+|\n/).find(s => VICTORY_CUE.test(s)) || t).trim();
  const v = checkVictory(sentence); return v.ok ? { text: v.text, category: v.category } : null;
}

/* ---------- רישום (אחרי אישור) ---------- */
function atFor(user, day, clock) { const d = day === 'yesterday' ? addDays(localDate(user.timezone), -1) : localDate(user.timezone); return { date: d, at: day === 'yesterday' ? `${d}T12:00:00.000Z` : (clock || nowISO()) }; }
export async function record(env, user, rawItems, { source = 'manual', rid = null, confidence = null } = {}) {
  if (!(await can(env, user, 'life_log'))) throw err('NOT_AVAILABLE', 'היכולת הזו עוד לא פתוחה אצלך', 403);
  const src = SOURCES.has(source) ? source : 'manual'; const conf = confidence || (['text', 'voice', 'coach'].includes(src) ? 'extracted' : 'stated');
  const items = (Array.isArray(rawItems) ? rawItems : []).map(validateItem).filter(Boolean).slice(0, 8);
  if (!items.length) throw err('VALIDATION', 'לא היה מה לרשום');
  const canMeal = await can(env, user, 'nutrition_log');
  const out = []; const key = (k, i) => rid ? `${k}:${String(rid).slice(0, 40)}:${i}` : null;
  for (const [i, it] of items.entries()) {
    const { date, at } = atFor(user, it.day);
    if (it.kind === 'sleep') {
      // לילה אחד = רשומה אחת. דיווח חדש על אותו לילה הוא תיקון, לא כפילות
      const ex = await first(env, `select id, data from life_events where user_id = ? and kind = 'sleep' and local_date = ?`, user.id, date);
      const old = ex ? safeJson(ex.data) : {};   // דיווח חלקי (למשל רק "קמתי הרבה") לא מוחק את מה שכבר נרשם על אותו לילה
      const data = JSON.stringify({ quality: it.quality ?? old.quality ?? null, wakes: it.wakes ?? old.wakes ?? null });
      if (ex) { await S(env, `update life_events set value_num = coalesce(?, value_num), data = ?, source = ?, confidence = ?, updated_at = ? where id = ?`, it.value, data, src, conf, nowISO(), ex.id).run(); out.push({ kind: 'sleep', id: ex.id, corrected: true }); }
      else { const id = uid(); await S(env, `insert into life_events(id, user_id, kind, local_date, at, value_num, data, source, confidence, dedupe_key) values (?,?,?,?,?,?,?,?,?,?)`, id, user.id, 'sleep', date, at, it.value, data, src, conf, `sleep:${date}`).run(); out.push({ kind: 'sleep', id }); }
    } else if (it.kind === 'water' || it.kind === 'movement') {
      const id = uid(); const data = it.kind === 'water' ? { unit: it.unit } : { type: it.type };
      const r = await S(env, `insert or ignore into life_events(id, user_id, kind, local_date, at, value_num, data, source, confidence, dedupe_key) values (?,?,?,?,?,?,?,?,?,?)`, id, user.id, it.kind, date, at, it.kind === 'water' ? it.value : it.minutes, JSON.stringify(data), src, conf, key(it.kind, i)).run();
      out.push({ kind: it.kind, id, duplicate: !(r.meta && r.meta.changes) });
    } else if (it.kind === 'energy' || it.kind === 'mood') {
      await S(env, `insert into coach_checkins(user_id, local_date, ${it.kind}) values (?,?,?) on conflict(user_id, local_date) do update set ${it.kind} = excluded.${it.kind}`, user.id, date, it.value).run();
      out.push({ kind: it.kind, date });
    } else if (it.kind === 'meal') {
      if (!canMeal) continue;
      // אותה ארוחה פעמיים בתוך 10 דקות (למשל שליחה כפולה) — לא נרשמת שוב
      const dup = await first(env, `select id from meal_logs where user_id = ? and local_date = ? and description = ? and created_at > ?`, user.id, date, it.description, new Date(Date.now() - 600000).toISOString());
      if (dup) { out.push({ kind: 'meal', id: dup.id, duplicate: true }); continue; }
      const id = uid(); await S(env, `insert into meal_logs(id, user_id, local_date, meal, description, input, hunger, fullness, context) values (?,?,?,?,?,?,?,?,?)`, id, user.id, date, it.meal, it.description, src === 'voice' ? 'voice' : src === 'photo' ? 'photo' : 'text', it.hunger, it.fullness, it.context ? JSON.stringify(it.context) : null).run();
      out.push({ kind: 'meal', id });
    } else if (it.kind === 'victory') {
      out.push({ kind: 'victory', id: await saveVictory(env, user, it, { source: src, date, at }) });
    }
  }
  return { ok: true, recorded: out, line: await lineFor(env, user, items, out) };
}
/* התגובה אחרי רישום: קצרה, בלי שבח לכמות, בלי יעד ובלי "עוד X" */
async function lineFor(env, user, items, out) {
  const parts = ['רשמתי.'];
  const mv = items.find(i => i.kind === 'movement');
  if (mv) { const today = localDate(user.timezone); const tot = (await first(env, `select coalesce(sum(value_num),0) as m from life_events where user_id = ? and kind = 'movement' and local_date = ?`, user.id, today)).m;
    if (tot > 240) parts.push('זה הרבה תנועה ליום אחד. איך הגוף מרגיש? מנוחה היא חלק מהאימון, לא הפסקה ממנו.'); }
  if (out.some(o => o.corrected)) parts.push('עדכנתי את השינה של הלילה הזה במקום מה שהיה רשום.');
  if (out.some(o => o.duplicate)) parts.push('חלק מזה כבר היה רשום, אז לא רשמתי פעמיים.');
  return parts.join(' ');
}
export async function saveVictory(env, user, v, { source = 'manual', date = null, at = null } = {}) {
  const c = checkVictory(v.text, v.category); if (!c.ok) throw err('VALIDATION', c.why === 'not_victory' ? 'את זה אני לא שומרת כניצחון. ניצחון כאן הוא משהו שעשית בשביל עצמך: כוח, שינה, שקט, ביטחון. לא מספר ולא ויתור על אוכל.' : 'לא הצלחתי לשמור את זה');
  const d = date || localDate(user.timezone);
  // אותו ניצחון באותו יום — פעם אחת
  const ex = await first(env, `select id from life_events where user_id = ? and kind = 'victory' and local_date = ? and note = ?`, user.id, d, c.text);
  if (ex) return ex.id;
  const id = uid(); await S(env, `insert into life_events(id, user_id, kind, local_date, at, data, note, source, confidence) values (?,?,?,?,?,?,?,?, 'stated')`, id, user.id, 'victory', d, at || nowISO(), JSON.stringify({ category: c.category }), c.text, SOURCES.has(source) ? source : 'manual').run();
  return id;
}
export async function victories(env, user, { days = 365 } = {}) {
  const rows = await all(env, `select id, local_date, at, data, note, source, privacy, shared_post_id from life_events where user_id = ? and kind = 'victory' and local_date >= ? order by local_date desc, at desc limit 200`, user.id, addDays(localDate(user.timezone), -days));
  return rows.map(r => { const d = safeJson(r.data); return { id: r.id, date: r.local_date, at: r.at, text: r.note, category: d.category, categoryLabel: VICTORY_CATS[d.category] || '', source: r.source, shared: r.privacy === 'shared', postId: r.shared_post_id }; });
}
const CHEERS = ['ניצחון של {cat}. בדיוק מהדברים שבונים דרך, גם בלי מספרים.', 'איזה יופי. זה נחשב, וטוב ששיתפת.', 'ככה זה נראה מבפנים: {cat}. כל הכבוד.'];
/* שיתוף בקבוצה: רק בלחיצה שלה, רק לקבוצה שבחרה, ואפשר לבטל. הטקסט נבדק שוב לפני שיוצא ממנה */
export async function shareVictory(env, user, b) {
  if (!(await can(env, user, 'circle_plus'))) throw err('NOT_AVAILABLE', 'השיתוף בקבוצה עוד לא פתוח אצלך', 403);
  const row = await first(env, `select id, note, data, shared_post_id from life_events where id = ? and user_id = ? and kind = 'victory'`, String(b.id || ''), user.id);
  if (!row) throw err('NOT_FOUND', 'הניצחון לא נמצא', 404);
  const { createPost, deletePost } = await import('./circle.js');
  if (b.undo === true) { if (row.shared_post_id) await deletePost(env, user, { postId: row.shared_post_id }).catch(() => null); await S(env, `update life_events set privacy = 'private', shared_post_id = null, updated_at = ? where id = ?`, nowISO(), row.id).run(); return { ok: true, shared: false }; }
  if (row.shared_post_id) return { ok: true, shared: true, duplicate: true };
  const c = checkVictory(row.note); if (!c.ok) throw err('VALIDATION', 'את הניצחון הזה עדיף לשמור רק אצלך');
  const r = await createPost(env, user, { circleId: String(b.circleId || ''), kind: 'win', text: c.text });
  if (!r.ok) return r;
  await S(env, `update life_events set privacy = 'shared', shared_post_id = ?, updated_at = ? where id = ?`, r.postId, nowISO(), row.id).run();
  // המאמנת של הקבוצה מפרגנת: משפט קבוע, בלי מספרים, בלי גוף, בלי השוואה
  if (await can(env, user, 'group_coach')) { const cat = VICTORY_CATS[c.category] || ''; const line = CHEERS[(row.id.charCodeAt(0) + row.id.length) % CHEERS.length].replace('{cat}', cat);
    await S(env, `insert into circle_replies(id, post_id, author_id, text) values (?,?,NULL,?)`, uid(), r.postId, line).run().catch(() => null); }
  return { ok: true, shared: true, postId: r.postId };
}

/* ---------- ציר זמן אחד: מחבר מידע קיים בזמן הקריאה, בלי לשכפל אותו ---------- */
export async function timeline(env, user, { days = 14, weightVisible = false } = {}) {
  const today = localDate(user.timezone); const from = addDays(today, -Math.min(90, Math.max(1, Number(days) || 14)));
  const canMeal = await can(env, user, 'nutrition_log');
  const [ev, meals, checks, habits, weights] = await Promise.all([
    all(env, `select * from life_events where user_id = ? and local_date >= ? order by at desc limit 300`, user.id, from),
    canMeal ? all(env, `select id, local_date, meal, description, input, hunger, fullness, context, created_at from meal_logs where user_id = ? and local_date >= ? order by created_at desc limit 200`, user.id, from) : [],
    all(env, `select local_date, mood, energy, note, created_at from coach_checkins where user_id = ? and local_date >= ?`, user.id, from),
    all(env, `select o.id, o.local_date, o.outcome, o.resolved_at, d.title from daily_obligations o join word_commitments k on k.id = o.commitment_id join word_definitions d on d.id = k.definition_id where o.user_id = ? and o.local_date >= ? and o.outcome in ('success','excused')`, user.id, from).catch(() => []),
    weightVisible ? all(env, `select id, local_date, value, created_at from body_metrics where user_id = ? and kind = 'weight' and local_date >= ?`, user.id, from) : [],
  ]);
  const out = [];
  const push = (o) => out.push({ privacy: (PRIVACY[o.type] || {}).cls || 'personal', consent: (PRIVACY[o.type] || {}).consent || 'coach_core', confidence: 'stated', editable: false, deletable: false, ...o });
  for (const e of ev) { const d = safeJson(e.data);
    const label = e.kind === 'victory' ? e.note : e.kind === 'sleep' ? itemLabel({ kind: 'sleep', value: e.value_num, quality: d.quality, wakes: d.wakes }) : e.kind === 'water' ? itemLabel({ kind: 'water', value: e.value_num, unit: d.unit || 'cup' }) : itemLabel({ kind: 'movement', type: d.type || 'other', minutes: e.value_num });
    push({ id: e.id, ref: 'life', type: e.kind, date: e.local_date, at: e.at, source: e.source, confidence: e.confidence, label, value: e.value_num, data: d, note: e.kind === 'victory' ? null : e.note, privacy: e.kind === 'victory' && e.privacy === 'shared' ? 'shared' : (PRIVACY[e.kind] || {}).cls, editable: true, deletable: true }); }
  for (const m of meals) push({ id: m.id, ref: 'meal', type: 'meal', date: m.local_date, at: m.created_at, source: m.input, label: `${MEALS[m.meal]}: ${m.description}`, data: { meal: m.meal, hunger: m.hunger, fullness: m.fullness, context: safeJson(m.context, null) }, editable: true, deletable: true });
  for (const c of checks) { if (c.energy) push({ id: `energy:${c.local_date}`, ref: 'checkin', type: 'energy', date: c.local_date, at: c.created_at, source: 'manual', label: `אנרגיה: ${ENERGY_LABELS[c.energy]}`, value: c.energy, editable: true, deletable: true });
    if (c.mood) push({ id: `mood:${c.local_date}`, ref: 'checkin', type: 'mood', date: c.local_date, at: c.created_at, source: 'manual', label: `מצב רוח: ${MOOD_LABELS[c.mood]}`, value: c.mood, editable: true, deletable: true }); }
  for (const h of habits) push({ id: h.id, ref: 'habit', type: 'habit', date: h.local_date, at: h.resolved_at || `${h.local_date}T12:00:00.000Z`, source: 'manual', label: h.outcome === 'success' ? `עמדתי: ${h.title}` : `יום חריג: ${h.title}`, data: { outcome: h.outcome } });
  for (const w of weights) push({ id: w.id, ref: 'weight', type: 'weight', date: w.local_date, at: w.created_at, source: 'manual', label: `מדידה: ${w.value} ק״ג`, value: w.value, editable: true, deletable: true });
  out.sort((a, b) => b.date.localeCompare(a.date) || String(b.at).localeCompare(String(a.at)));
  return { from, to: today, items: out };
}
/* תיקון ומחיקה של רשומה בציר הזמן (רק שלה) */
export async function edit(env, user, b) {
  const ref = String(b.ref || 'life'); const id = String(b.id || '');
  if (ref === 'life') {
    const e = await first(env, `select * from life_events where id = ? and user_id = ?`, id, user.id); if (!e) throw err('NOT_FOUND', 'הרשומה לא נמצאה', 404);
    if (b.delete === true) { await S(env, `delete from life_events where id = ? and user_id = ?`, id, user.id).run(); return { ok: true, deleted: true }; }
    const d = safeJson(e.data);
    const it = validateItem(e.kind === 'victory' ? { kind: 'victory', text: b.text ?? e.note, category: b.category ?? d.category } : e.kind === 'sleep' ? { kind: 'sleep', value: b.value ?? e.value_num, quality: b.quality ?? d.quality, wakes: b.wakes ?? d.wakes } : e.kind === 'water' ? { kind: 'water', value: b.value ?? e.value_num, unit: b.unit ?? d.unit } : { kind: 'movement', type: b.type ?? d.type, minutes: b.value ?? e.value_num });
    if (!it) throw err('VALIDATION', 'הערך לא תקין');
    const data = e.kind === 'victory' ? { ...d, category: it.category } : e.kind === 'sleep' ? { quality: it.quality, wakes: it.wakes } : e.kind === 'water' ? { unit: it.unit } : { type: it.type };
    const value = e.kind === 'victory' ? null : e.kind === 'movement' ? it.minutes : it.value;
    await S(env, `update life_events set value_num = ?, data = ?, note = ?, updated_at = ? where id = ?`, value, JSON.stringify(data), e.kind === 'victory' ? it.text : (b.note != null ? str(b.note, 300) || null : e.note), nowISO(), id).run();
    return { ok: true };
  }
  if (ref === 'checkin') {
    const [field, date] = id.split(':'); if (!['energy', 'mood'].includes(field) || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw err('VALIDATION', 'רשומה לא מוכרת');
    if (b.delete === true) { await S(env, `update coach_checkins set ${field} = null where user_id = ? and local_date = ?`, user.id, date).run(); return { ok: true, deleted: true }; }
    const v = Math.round(Number(b.value)); if (!(v >= 1 && v <= 5)) throw err('VALIDATION', 'הערך לא תקין');
    await S(env, `update coach_checkins set ${field} = ? where user_id = ? and local_date = ?`, v, user.id, date).run(); return { ok: true };
  }
  if (ref === 'meal') {
    const m = await first(env, `select id from meal_logs where id = ? and user_id = ?`, id, user.id); if (!m) throw err('NOT_FOUND', 'הארוחה לא נמצאה', 404);
    if (b.delete === true) { await S(env, `delete from meal_logs where id = ? and user_id = ?`, id, user.id).run(); return { ok: true, deleted: true }; }
    return mealFeel(env, user, { id, ...b });
  }
  throw err('VALIDATION', 'את זה מתקנים במסך שלו');
}
/* רעב, שובע והקשר על ארוחה קיימת. הכול אופציונלי; null מוחק */
export async function mealFeel(env, user, b) {
  if (!(await can(env, user, 'hunger_fullness'))) throw err('NOT_AVAILABLE', 'היכולת הזו עוד לא פתוחה אצלך', 403);
  const m = await first(env, `select id from meal_logs where id = ? and user_id = ?`, String(b.id || ''), user.id); if (!m) throw err('NOT_FOUND', 'הארוחה לא נמצאה', 404);
  const lvl = (v) => v == null || v === '' ? null : (Math.round(Number(v)) >= 1 && Math.round(Number(v)) <= 5 ? Math.round(Number(v)) : undefined);
  const hunger = lvl(b.hunger), fullness = lvl(b.fullness); if (hunger === undefined || fullness === undefined) throw err('VALIDATION', 'הערך לא תקין');
  const context = cleanContext(b.context);
  await S(env, `update meal_logs set hunger = ?, fullness = ?, context = ? where id = ?`, hunger, fullness, context ? JSON.stringify(context) : null, m.id).run();
  return { ok: true };
}
/* מה נרשם היום — לכרטיס הרישום המהיר בבית */
export async function todaySummary(env, user) {
  const today = localDate(user.timezone);
  const [ev, ch] = await Promise.all([all(env, `select kind, value_num, data from life_events where user_id = ? and local_date = ?`, user.id, today), first(env, `select mood, energy from coach_checkins where user_id = ? and local_date = ?`, user.id, today)]);
  const water = {}; let move = 0, moves = 0, sleep = null, wins = 0;
  for (const e of ev) { const d = safeJson(e.data); if (e.kind === 'water') water[d.unit || 'cup'] = r1((water[d.unit || 'cup'] || 0) + (e.value_num || 0)); if (e.kind === 'movement') { moves++; move += e.value_num || 0; } if (e.kind === 'sleep') sleep = { hours: e.value_num, quality: d.quality, wakes: d.wakes ?? null }; if (e.kind === 'victory') wins++; }
  return { water, movement: { count: moves, minutes: move }, sleep, energy: ch && ch.energy || null, mood: ch && ch.mood || null, victories: wins };
}
export const HOME_METRICS = ['water', 'sleep', 'energy', 'mood', 'movement', 'meal', 'victory'];
export const DEFAULT_HOME = { metrics: ['meal', 'water', 'sleep', 'energy', 'movement'], show: { progress: true, friends: true, lesson: true } };
export function homePrefs(json) {
  const p = safeJson(json, {}); const metrics = Array.isArray(p.metrics) ? p.metrics.filter(m => HOME_METRICS.includes(m)).slice(0, 6) : DEFAULT_HOME.metrics;
  return { metrics, show: { ...DEFAULT_HOME.show, ...(p.show && typeof p.show === 'object' ? Object.fromEntries(Object.entries(p.show).filter(([k, v]) => k in DEFAULT_HOME.show && typeof v === 'boolean')) : {}) } };
}
