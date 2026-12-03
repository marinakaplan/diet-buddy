/* נרמול שמות מזון לחיפוש. משותף לשרת ולסקריפטי הייבוא (scripts/nutrition), כדי ששני הצדדים ינרמלו בדיוק אותו דבר.
   - בלי ניקוד וטעמים, בלי גרש וגרשיים ומירכאות ("צ'יפס" = "ציפס", "ק"ג" = "קג").
   - אותיות סופיות לרגילות (ם→מ, ן→נ, ץ→צ, ף→פ, ך→כ).
   - ה׳ הידיעה בתחילת מילה של 4 אותיות ומעלה יורדת ("החומוס" = "חומוס"). מילים קצרות נשארות ("הל").
   - אנגלית באותיות קטנות, בלי סימני הטעמה. כל השאר הופך לרווח. */
const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };

export function normWord(w) {
  if (w.length > 3 && w[0] === 'ה' && /[א-ת]/.test(w[1])) return w.slice(1);
  return w;
}

export function norm(s) {
  const t = String(s ?? '')
    .replace(/־/g, ' ')                         // מקף עברי
    .normalize('NFKD').replace(/[̀-ͯ]/g, '') // הטעמה לטינית
    .replace(/[֑-ׇ]/g, '')                 // ניקוד וטעמים
    .replace(/[׳״'"`‘’“”]/g, '')
    .toLowerCase()
    .replace(/[ךםןףץ]/g, (c) => FINALS[c])
    .replace(/[^א-תa-z0-9]+/g, ' ')
    .trim();
  return t ? t.split(/\s+/).map(normWord).join(' ') : '';
}

/* מחרוזת החיפוש שנשמרת ב־foods.name_norm: עברית, אנגלית ומותג, מנורמלים */
export const searchText = (f) => [f.name_he, f.name_en, f.brand].map(norm).filter(Boolean).join(' ');

/* איכות ההתאמה לשם אחד: 0 זהה, 1 מתחיל במילים שחיפשת, 2 מילה מתחילה בהן, 3 מופיע בתוך מילה */
export function quality(name, q) {
  const n = norm(name); if (!n || !q) return 9;
  if (n === q) return 0;
  if (n.startsWith(q + ' ') || n.startsWith(q)) return 1;
  if ((' ' + n).includes(' ' + q)) return 2;
  return n.includes(q) ? 3 : 9;
}

/* בדיקת ספרת ביקורת של ברקוד (EAN-8, UPC-A, EAN-13, GTIN-14) */
export function gtinValid(code) {
  const s = String(code || '');
  if (!/^\d{8}$|^\d{12,14}$/.test(s)) return false;
  const d = s.split('').map(Number); const check = d.pop();
  const sum = d.reverse().reduce((a, x, i) => a + x * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/* טביעת אצבע יציבה (FNV-1a, 2×32 ביט) לזיהוי שורה שלא השתנתה בין ייבוא לייבוא */
export function hash(obj) {
  const s = JSON.stringify(obj);
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
