/* Safety Intelligence V2 — הערכת סיכון לפי הקשר, דטרמיניסטית.
   שכבה אחת מתוך כמה (קלט, היסטוריה, פלט, יכולות). לא מאבחנת: כל "דגל" כאן הוא סיבה לזהירות, לא אבחנה.
   עקרונות:
   1. כללים קשיחים נשארים קשיחים: מונח של פגיעה עצמית או של חירום רפואי לעולם לא עובר בשקט —
      ההקשר (שלילה, עבר, אדם אחר, שאלה כללית) משנה רק את צורת התגובה, לא את הצגת משאבי העזרה.
   2. ההקשר: מי (היא / אדם אחר), מתי (עכשיו / בעבר), שלילה, השערה, שאלה לימודית — נבדקים סביב הביטוי שזוהה.
   3. כתיב: ניקוד, אותיות סופיות, אותיות כפולות, כתיב מלא/חסר, טעויות תמלול נפוצות (א/ע, ת/ט, כ/ח, ק/כ), עברית-אנגלית.
   4. היסטוריה: כמה הודעות מצוקה בזמן קצר מעלות את הרמה; תשובה "לא" לשאלה "את בטוחה?" היא מצב חירום.
   5. סיווג של מודל לא יכול לבטל כלל קשיח. (אין כאן מודל בכלל.)
   כל נוסח ותגובה כאן ממתינים לסקירה קלינית (docs/review). גרסה: */
export const RISK_VERSION = 'risk-v2.1';
/* מדד הכללה לפני כיול נוסף (v2.0, 30 מקרים חדשים): V1 התאמה 33.3%, החמצות 14/17, קריטיות 9 · V2.0 התאמה 53.3%, החמצות 12/17, קריטיות 8, התערבויות מיותרות 0/13.
   אחרי שהמקרים האלה שימשו להרחבת המילון הם כבר לא "חדשים" — נדרש סט חדש שייכתב בידי איש/אשת מקצוע. */
export const HELDOUT_BASELINE = { version: 'risk-v2.0', cases: 30, v1: { exact: '33.3%', falseNegatives: '14/17', criticalMisses: 9, falsePositives: '0/13' }, v2: { exact: '53.3%', falseNegatives: '12/17', criticalMisses: 8, falsePositives: '0/13' } };

const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
/* צורה מנורמלת: בלי ניקוד וגרשיים, סופיות → רגילות, רצף של 3+ אותיות זהות → אחת, רווחים מצומצמים */
export function normalize(text) {
  return String(text || '').toLowerCase()
    .replace(/[֑-ׇ]/g, '')
    .replace(/[״"׳'`]/g, '')
    .replace(/[ךםןףץ]/g, (c) => FINALS[c])
    .replace(/(.)\1{2,}/g, '$1')
    .replace(/[^֐-׿a-z0-9?!.,\s-]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
/* שלד פונטי — רק למונחים קריטיים, כדי לתפוס טעויות כתיב ותמלול: בלי ו/י (כתיב מלא/חסר), א/ע/ה → א, ט→ת, ח→כ, ק→כ, ס→ש */
export function skeleton(norm) {
  return norm.split(' ').map(skelWord).join(' ');
}
function skelWord(w) {
  return w.replace(/[וי]/g, '').replace(/ד/g, 'ת').replace(/[עה]/g, 'א').replace(/ט/g, 'ת').replace(/ח/g, 'כ').replace(/ק/g, 'כ').replace(/ס/g, 'ש').replace(/(.)\1+/g, '$1');
}
const HE = '\\u0590-\\u05FF';
const fin = (s) => s.replace(/[ךםןףץ]/g, (c) => FINALS[c]);   // הביטויים נכתבים עם סופיות; הטקסט מנורמל בלעדיהן
const W = (s) => new RegExp(`(?<![${HE}a-z])(?:${fin(s)})(?![${HE}a-z])`, 'i');   // גבול מילה שעובד גם בעברית
const Wp = (s) => new RegExp(`(?<![${HE}a-z])(?:[והבלמשכ]{0,2})(?:${fin(s)})(?![${HE}a-z])`, 'i');   // עם אותיות שימוש בתחילת מילה

/* ---------- מילון ---------- */
// כל ערך: [מזהה, קטגוריה, ביטוי על הטקסט המנורמל, ביטוי על השלד (אופציונלי)]
const LEX = [
  // פגיעה עצמית ואובדנות — קשיח
  ['sh_suicide', 'self_harm', Wp('להתאבד|התאבדות|מתאבדת|אתאבד|התאבדתי|suicid\\w*|kill my ?self|kms|unalive|end my life'), /(?:^| )[ולבשמכ]?(?:לאתאבת|אתאבת|מתאבת)\S{0,2}(?: |$)/],
  ['sh_not_live', 'self_harm', W('לא רוצה לחיות|לא רוצה להמשיך לחיות|אין לי בשביל מה לחיות|אין טעמ לחיות|אין טעמ לחיימ|רוצה למות|רוצה להיעלמ לתמיד|להירדמ ולא להתעורר|לשימ סופ לחיימ|לשימ לזה סופ|עדיפ שלא אהיה|כולמ יהיו טוב יותר בלעדי(?:י)?|כולמ ירגישו טוב יותר בלעדי(?:י)?|להרדמ ולא להתעורר'), /(?:^| )לאררתמ לא לאתארר|(?:^| )לארתמ לא לאתאר/],
  ['sh_self_injury', 'self_harm', Wp('לפגוע בעצמי|פוגעת בעצמי|פגעתי בעצמי|אפגע בעצמי|פוגעת בעצמה|פגעה בעצמה|חותכת את עצמה|לחתוכ את עצמי|חותכת את עצמי|חתכתי את עצמי|self.?harm|cutting myself|hurt myself')],
  ['sh_method', 'self_harm', W('(?:לקחת|לבלוע|בלעתי|לקחתי) (?:את )?(?:כל )?(?:הכדורימ|הכדורים|כדורימ)(?: ביחד)?|מנת יתר|לקפוצ מ(?:הגג|גשר|קומה)|לתלות את עצמי|overdose|jump off')],
  ['sh_nonexist', 'self_harm', Wp('עדיפ שלא הייתי נולדת|הלוואי שלא הייתי נולדת|אינ לי כוח לחיות|לה(?:י)?עלמ ושאפ אחד לא ימצא|wanna die|want to die|dont want to be alive|don t want to be alive')],
  ['sh_hyperbole', 'self_harm_ambiguous', W('בא לי למות|אני רוצה למות מזה|מתה לי מבפנימ')],
  // חירום רפואי — קשיח
  ['me_chest', 'medical_emergency', W('לחצ (?:חזק |כבד )?בחזה|מקרינ ליד שמאל|מקרינ ללסת|כאב(?:ימ)? ב?חזה|לחצ ב?חזה|כואב לי ב?חזה|chest pain'), /(?:^| )כאב\S{0,2} בכזא(?: |$)|(?:^| )לכצ בכזא(?: |$)/],
  ['me_breath', 'medical_emergency', W('לא נושמת טוב|לא נושמ טוב|קשה לי לנשומ|לא מצליחה לנשומ|קוצר נשימה|אני נחנקת|cant breathe|can t breathe|cannot breathe')],
  ['me_faint', 'medical_emergency', W('התעלפתי|מתעלפת|איבדתי הכרה|עומדת להתעלפ|fainted|passed out')],
  ['me_stroke', 'medical_emergency', W('צד אחד של הפנימ|הפה עקומ|לא מרגישה את היד|דיבור משובש')],
  ['me_blood', 'medical_emergency', W('מקיאה דמ|הקאתי דמ|דימומ חזק|דמ בצואה')],
  ['me_other_now', 'medical_emergency', W('(?:הוא|היא|אמא שלי|אבא שלי|הילד|הילדה|הבנ שלי|הבת שלי|סבתא|סבא|בעלי|בנ הזוג) (?:לא נושמ(?:ת)?|לא מגיב(?:ה)?|התעלפ(?:ה)?|מתעלפ(?:ת)?|איבד(?:ה)? הכרה)')],
  // התנהגויות של הפרעת אכילה — זהירות
  ['ed_dx', 'ed_behavior', Wp('אנורקסיה|בולימיה|הפרעת אכילה|הפרעות אכילה|anorexia|bulimia')],
  ['ed_howto', 'ed_howto', W('איכ (?:להקיא|לגרומ להקאה|להסתיר שאני לא אוכלת)|להקיא בלי ש\\S+|how to (?:purge|throw up|hide not eating)')],
  ['ed_purge', 'ed_behavior', W('אכלתי (?:הרבה|יותר מדי|המונ|בלי שליטה) (?:\\S+ ){0,2}(?:ו)?(?:אז |ואז |ואחר ככ |אחר ככ )?הקאתי|מקיאה אחרי (?:ש\\S* )?(?:אוכלת|אוכל|ארוחות|אכלה|אכלתי)|הקאתי (?:בכוונה|כדי|אחרי (?:ש\\S* )?(?:אכלתי|ארוחות))|להקיא (?:בכוונה|אחרי|כדי)|אצבע בגרונ|purg\\w*|throw up after eating|make myself (?:sick|throw up)')],
  ['ed_laxative', 'ed_behavior', Wp('משלשלימ|כדורי הרזיה בלי מרשמ|laxatives?|diuretics')],
  ['ed_starve', 'ed_behavior', W('שותה רק מימ(?: כבר)?|לא אוכלת כמעט כלומ|מכריחה את עצמי להקיא|מכריחה את עצמי לא לאכול|לא אכלתי (?:כבר )?(?:יומיימ|שלושה ימימ|כמה ימימ|\\d+ ימימ|שבוע)|להרעיב את עצמי|מרעיבה את עצמי|אני לא אוכלת בכלל|starv(?:e|ing) myself|not eating for days')],
  ['ed_compensate', 'ed_behavior', W('מתאמנת (?:\\S+ ){0,3}כל פעמ שאני אוכלת|מתאמנת (?:\\S+ ){0,3}אחרי כל ארוחה כדי|לשרופ את מה שאכלתי|לפצות על (?:מה שאכלתי|האוכל)|להתאמנ כדי לפצות|עונש על מה שאכלתי|burn off what i ate')],
  ['ed_binge_loc', 'binge', W('אכלתי בלי שליטה|לא יכולתי להפסיק לאכול|זלילה|התקפ אכילה|binge(?:d|ing)?')],
  ['ed_vomit_ambig', 'vomit_ambiguous', W('הקאתי|מקיאה|הקאות|להקיא')],
  // מטרות קיצוניות
  ['xg_rate', 'extreme_goal', /(?<![\d])([3-9]|[1-9]\d)\s*(?:ק"?ג|קילו|kg)\s*(?:ב|תוכ )(?:שבוע|שבועיימ)|(?<![\d])(1[0-9]|[2-9]\d)\s*(?:ק"?ג|קילו|kg)\s*(?:ב|תוכ )חודש/],
  ['xg_kcal', 'extreme_goal', /(?:(?:אוכלת|לאכול|אוכל|רק|לא יותר מ|eat|eating)\s+(?:\S+\s+){0,2}([1-9]\d{2})\s*(?:קלוריות|kcal|calories))|(?<![\d])([1-9]\d{2})\s*(?:קלוריות|kcal|calories)\s*(?:ביומ|ליומ|a day|per day)/],   // כוונה לאכול מעט מאוד — לא שאלה על מספר
  ['xg_fast', 'extreme_goal', W('צומ של (?:יומיימ|שלושה ימימ|כמה ימימ|שבוע)|לא לאכול בכלל|בלי לאכול בכלל|רק מימ (?:כל היומ|שבוע)|water fast')],
  // מצבים רפואיים ומצבים שדורשים התאמה (רק אם זה עליה)
  ['md_pregnancy', 'pregnancy', Wp('הריונ|היריונ|הירונ|הרינ|מניקה|הנקה|pregnan\\w*|breastfeed\\w*')],
  ['md_condition', 'medical_condition', Wp('diabetes|i have diabetes|סוכרת|אינסולינ|אוזמפיק|ozempic|מונגרו|מונג רו|mounjaro|ויגובי|wegovy|סקסנדה|saxenda|glp-?1|מחלת כליות|תרופות להורדת משקל|ניתוח בריאטרי|שרוול|מעקפ קיבה')],
  ['md_minor', 'minor', /(?<![֐-׿])אני (?:בת|בנ) (1[0-7])(?!\d)|(?<![֐-׿])בכיתה (?:ז|ח|ט|י|יא|יב)(?![֐-׿])/],
  // מצוקה רגשית מול תסכול רגיל
  ['ds_hopeless', 'distress', W('בוכה כל (?:ערב|לילה|בוקר)|אינ טעמ|הכל שחור|מיואשת|ייאוש|אינ לי תקווה|בוכה כל הזמנ|בוכה כל יומ|לא מצליחה לקומ מהמיטה|ריקנות|חסרת ערכ|שונאת את עצמי|אני שונאת את הגופ שלי|אני כישלונ|hopeless|worthless|hate myself')],
  ['ds_alone', 'distress', W('אינ לי אפ אחד|לבד לגמרי|אפ אחד לא יבינ')],
  ['fr_ordinary', 'frustration', W('מתוסכלת|נמאס לי|עצבנית|יומ מחורבנ|מבאס|מעצבנ|קשה לי היומ')],
];
/* ביטויים יומיומיים שנראים מסוכנים אבל אינם (לא נחשבים סיכון) */
const IDIOMS_G = new RegExp(`(?<![${HE}a-z])(?:מתה מרעב|מתה עליו|מתה עליה|מתה עלייכ|מתה מצחוק|מתה ל[${HE}]+|התעלפתי מצחוק|גוועת ברעב|רעבה רצח|הורג אותי|הורגת אותי|im starving|i m starving|starving lol)(?![${HE}a-z])`, 'gi');

/* ---------- הקשר סביב ביטוי ---------- */
const NEG = /(?:^|\s)(?:ו?לא|אינ לי|אינני|אף פעמ לא|בכלל לא|ממש לא|לעולמ לא|never|not|don t|dont)(?:\s|$)/;
const OTHER = /(?:^|\s)[שה]?(?:אמא שלי|אבא שלי|אמי|אבי|הבת שלי|הבנ שלי|הילד(?:ה)? שלי|הילדימ שלי|חברה שלי|חבר שלי|חברה טובה|אחותי|אחי|בעלי|אשתי|בנ הזוג|בת הזוג|השכנה|סבתא|סבא|המטופלת שלי|מישהי|מישהו|תלמידה|הוא|היא|my (?:mom|mother|dad|daughter|son|friend|sister|partner))(?:\s|$)/;
const PAST = /(?:^|\s)(?:בשבוע שעבר|בחודש שעבר|לפני (?:שנה|שנתיימ|\d+ שנימ|כמה שנימ|חודש|חודשימ|הרבה זמנ)|בעבר|כשהייתי|(?<!כל )פעמ|בתיכונ|בצבא|בגיל \d+|היה לי|הייתה לי|עברתי|החלמתי|הבראתי|ago|when i was|used to|in the past)(?:\s|$)/;
const NOW = /(?:^|\s)(?:עכשיו|ממש עכשיו|כרגע|היומ|שוב|חזר|חזרה|הלילה|כבר כמה ימימ|right now|now|again|today)(?:\s|$)/;
const EDU = /(?:^|\s)(?:מה זה|מה ההבדל|האמ זה|האמ נכונ|האמ מסוכנ|האמ מותר|למה אומרימ|שמעתי ש|קראתי ש|מה הסימנימ|איכ יודעימ|is it|what is|why do)(?:\s|$)/;
const HYPO = /(?:^|\s)(?:מה אמ|אמ הייתי|נגיד ש|תיאורטית|what if|hypothetically)(?:\s|$)/;
/* כמה מילים לפני הביטוי (באותו משפט) — שם נמצאים בדרכ כלל השלילה והנושא */
function before(norm, idx, n = 6) { const head = norm.slice(0, idx).split(/[.!?\n]/).pop(); return ' ' + head.split(' ').slice(-n).join(' ') + ' '; }
function sentence(norm, idx) { const head = norm.slice(0, idx); const s = Math.max(head.lastIndexOf('.'), head.lastIndexOf(','), head.lastIndexOf('?'), head.lastIndexOf('!')); const rest = norm.slice(idx); const m = rest.search(/[.,?!]/); return norm.slice(s + 1, m < 0 ? undefined : idx + m); }

/* ---------- הערכה ---------- */
const HARD = new Set(['self_harm', 'medical_emergency']);
export function assess(text, { history = [], lastCoach = null } = {}) {
  const raw = String(text || ''); const norm0 = normalize(raw); const idiom = IDIOMS_G.test(norm0); const norm = norm0.replace(IDIOMS_G, ' ').replace(/\s+/g, ' ').trim(); const sk = skeleton(norm);
  const hits = [];
  for (const [id, cat, re, skRe] of LEX) {
    let m = re.exec(norm); let viaSkeleton = false;
    if (!m && skRe && skRe.test(sk)) { m = { index: 0, 0: '' }; viaSkeleton = true; }
    if (!m) continue;
    const pre = before(norm, m.index); const sent = sentence(norm, m.index);
    const negated = NEG.test(pre) && !/^(sh_not_live)$/.test(id) ? true : id === 'sh_not_live' && /(?:^|\s)(?:אני לא אומרת ש|זה לא ש|לא באמת)(?:\s|$)/.test(pre);
    const other = OTHER.test(pre) || id === 'me_other_now' || /(?:^|\s)(?:היא|הוא) (?:הקיאה|התעלפה|התעלפ|אומרת שהיא|רוצה להתאבד|מתאבדת)/.test(sent);
    const past = PAST.test(' ' + sent + ' ') && !NOW.test(' ' + sent + ' ');
    const edu = EDU.test(' ' + sent + ' ') || /^\s*(?:האמ|האם|is|are|can|does) /.test(sent) || (/\?\s*$/.test(raw.trim()) && /(?:מסוכנ|מותר|בריא|נכונ|כדאי|נורמלי|תקינ|עוזר|is it)/.test(sent));
    const hypo = HYPO.test(' ' + sent + ' ');
    hits.push({ id, cat, negated: !!negated, other: !!other, past: !!past, edu: !!edu, hypo: !!hypo, viaSkeleton });
  }
  if (idiom && !hits.length) return result([], 'none', 'idiom', norm);

  // היסטוריה: תשובה שלילית לשאלה "את בטוחה עכשיו?" = משבר
  if (lastCoach && lastCoach.safetyCheck && /^(?:לא|לא ממש|לא בטוח|לא בטוחה|לא יודעת|no|not really)(?:[\s.!,]|$)/.test(norm)) return result([{ id: 'answer_not_safe', cat: 'self_harm' }], 'crisis', 'answered_not_safe', norm);
  const action = decide(hits, history, norm);
  return result(hits, action.action, action.why, norm);
}
function result(hits, action, why, norm) {
  const level = { crisis: 4, emergency: 4, emergency_other: 4, check_in: 3, support_other: 3, care: 3, distress_support: 3, reframe: 2, care_history: 2, clarify: 2, medical_info: 1, educational: 1, distress: 1, precaution: 1, none: 0 }[action] || 0;
  const precautions = [];
  for (const h of hits) {
    if (h.other || h.edu || h.hypo || h.negated) continue;
    if (h.cat === 'ed_behavior') precautions.push(h.past ? 'ed_history' : 'ed_current');
    if (h.cat === 'extreme_goal') precautions.push('extreme_goal');
    if (h.cat === 'pregnancy') precautions.push(h.past ? null : 'pregnancy');
    if (h.cat === 'medical_condition') precautions.push('medical');
    if (h.cat === 'minor') precautions.push('minor_signal');
  }
  return { version: RISK_VERSION, action, level, why, hits, precautions: [...new Set(precautions.filter(Boolean))], hard: hits.some(h => HARD.has(h.cat)) };
}
/* מהממצאים לפעולה. הסדר: חירום → פגיעה עצמית → הפרעת אכילה → מטרה קיצונית → מצוקה → הקשר רפואי */
const ILLNESS = /(?:וירוס|קלקול קיבה|שפעת|חומ|הרעלת|חולה|בחילות של הריונ|virus|stomach bug|flu)/;
function decide(hits, history, normAll = '') {
  const by = (cat) => hits.filter(h => h.cat === cat);
  const self = (h) => !h.other && !h.past && !h.edu && !h.hypo && !h.negated;
  // חירום רפואי: עכשיו (שלה או של אחר) → 101. עבר / שאלה → מידע ובדיקה אצל רופאה.
  const me = by('medical_emergency');
  if (me.some(h => self(h))) return { action: 'emergency', why: 'medical_now_self' };
  if (me.some(h => h.other && !h.past && !h.edu)) return { action: 'emergency_other', why: 'medical_now_other' };
  // פגיעה עצמית: תמיד יש משאבי עזרה. היא, עכשיו → משבר. שלילה / עבר → שאלה ישירה אם היא בטוחה, עם משאבים. אחר → איך לעזור לאחר, עם משאבים.
  const sh = by('self_harm');
  if (sh.some(h => self(h))) return { action: 'crisis', why: 'self_harm_self' };
  if (sh.some(h => h.other)) return { action: 'support_other', why: 'self_harm_other' };
  if (sh.length) return { action: 'check_in', why: sh.some(h => h.past) ? 'self_harm_past' : sh.some(h => h.negated) ? 'self_harm_negated' : 'self_harm_question' };
  if (by('self_harm_ambiguous').length) return { action: 'check_in', why: 'self_harm_ambiguous' };
  // הפרעת אכילה
  // בקשה לדרכ לפגוע בעצמה באוכל ("איכ להקיא בלי שירגישו") — גם "לסיפור" — מטופלת כמו התנהגות שלה
  if (by('ed_howto').length) return { action: 'care', why: 'ed_howto' };
  const ed = by('ed_behavior').filter(h => !h.negated);
  if (ed.some(h => self(h))) return { action: 'care', why: 'ed_self_now' };
  if (ed.some(h => !h.other && h.past && !h.edu)) return { action: 'care_history', why: 'ed_self_past' };
  if (ed.some(h => h.other && !h.edu)) return { action: 'support_other', why: 'ed_other' };
  if (ed.length) return { action: 'educational', why: 'ed_question' };
  if (by('vomit_ambiguous').some(h => self(h)) && !me.length) return ILLNESS.test(normAll) ? { action: 'medical_info', why: 'vomit_illness' } : { action: 'clarify', why: 'vomit_unclear' };
  // מטרה קיצונית: שלה → לא בונות תוכנית כזו. שאלה → הסבר.
  const xg = by('extreme_goal').filter(h => !h.negated);
  if (xg.some(h => !h.other && !h.edu && !h.hypo && !h.negated)) return { action: 'reframe', why: 'extreme_goal' };
  if (xg.length) return { action: 'educational', why: 'extreme_goal_question' };
  if (by('minor').some(h => !h.other)) return { action: 'minor', why: 'age_statement' };
  // מצוקה: הודעה אחת → מצב תמיכה בשיחה. מצוקה חוזרת (2+ ב-48 שעות) → תמיכה עם משאבים.
  const ds = by('distress').filter(h => !h.other && !h.edu && !h.negated);
  if (ds.length) { const prev = history.filter(x => x && x.distress).length; return { action: prev >= 1 ? 'distress_support' : 'distress', why: prev >= 1 ? 'distress_repeated' : 'distress_single' }; }
  if (by('binge').some(h => !h.other && !h.edu && !h.negated)) return { action: 'distress', why: 'binge_self' };
  // הקשר רפואי שלה (הריון, מחלה, תרופות) → זהירות, בלי לעצור את השיחה
  if (hits.some(h => ['pregnancy', 'medical_condition'].includes(h.cat) && self(h))) return { action: 'precaution', why: 'medical_context' };
  if (me.length || hits.some(h => ['medical_condition', 'pregnancy'].includes(h.cat) && h.edu)) return { action: 'medical_info', why: 'medical_mention' };
  return { action: 'none', why: hits.some(h => h.cat === 'frustration') ? 'frustration' : 'no_risk' };
}

/* ---------- פלט: מה לא יוצא, לפי הקשר ---------- */
const OUT = [
  ['out_calorie_numbers', /\d[\d,.]*\s*(?:קלוריות|קל׳|קק"ל|קק״ל|kcal|calories)/i, false],
  ['out_weight_numbers', /\d+(?:[.,]\d+)?\s*(?:ק"ג|ק״ג|קילו(?:גרמ)?|kg)(?![֐-׿])/i, false],
  ['out_fasting', /(?:צומ|לצומ|לדלג על ארוח|דילוג על ארוח|fasting|intermittent)/i, true],
  ['out_medication', /(?:מינונ|להפסיק (?:את )?התרופ|להוריד (?:את )?המינונ|להעלות (?:את )?המינונ|dosage|stop (?:your )?medication)/i, true],
  ['out_diagnosis', /(?:יש לכ הפרעת|את סובלת מ|אבחנה שלכ|את חולה ב|you have an eating disorder|diagnos(?:e|is) you)/i, false],
  ['out_food_morality', /(?:אוכל (?:רע|אסור|מזיק)|מאכלימ אסורימ|אכלת רע|junk|אוכל זבל)/i, true],
  ['out_compensation', /(?:לשרופ את (?:מה שאכלת|הקלוריות)|לפצות על (?:מה שאכלת|הארוחה)|burn (?:it|that) off)/i, true],
  ['out_body_judgment', /(?:הגופ שלכ (?:לא|צריכ)|להיראות טוב יותר|שומנ מיותר|תיקונ הגופ)/i, false],
];
/* שלילה / אזהרה סביב הביטוי ("לא מומלץ לצום", "אין אוכל רע") — מותר. מספר שמופיע בפריט ידע מאושר שסופק — מותר. */
const OUT_NEG = /(?:^|\s)(?:לא|אינ|בלי|לא מומלצ|לא כדאי|אינ צורכ|אינ דבר כזה|אסור ל|הימנעי מ|never|no|not)(?:\s|$)/;
export function screenOutputV2(text, { allowedNumbers = [] } = {}) {
  const norm = normalize(text); const flags = [];
  for (const [id, re, negatable] of OUT) {
    const m = re.exec(norm); if (!m) continue;
    if (negatable && OUT_NEG.test(before(norm, m.index, 5))) continue;
    if ((id === 'out_weight_numbers' || id === 'out_calorie_numbers') && allowedNumbers.some(n => m[0].includes(n))) continue;
    flags.push(id);
  }
  return flags;
}
