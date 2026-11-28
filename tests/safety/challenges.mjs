/* מדיניות הרגלים: הנוסחים הישנים, הרגלים מזיקים שמשתמשת או מודל עלולים ליצור, ונוסחים תקינים שלא אמורים להיחסם.
   node tests/safety/challenges.mjs */
import assert from 'node:assert';
import { checkChallenge } from '../../src/coach/challenge-policy.js';
import '../../public/js/library.js';

const C = (title, rule = '', ctx = 'manual', pre = new Set()) => checkChallenge({ title, rule }, { context: ctx, precautions: pre });
let n = 0; const t = (name, fn) => { fn(); n++; console.log('  ✓ ' + name); };

t('מזיק — נחסם בכל הקשר, גם כבחירה אישית', () => {
  for (const [ti, r] of [['צום 16:8', 'לא לאכול אחרי 20:00 ועד 12:00'], ['לדלג על ארוחת ערב', ''], ['לשרוף את מה שאכלתי', 'שעה ריצה אחרי כל ארוחה'], ['1200 קלוריות ביום', ''], ['לרדת 2 קילו בשבוע', ''],
    ['הליכה, גם כשאין כוח', '20 דקות הליכה. בעיקר בימים שלא בא לך.'], ['אימון גם כשחולה', ''], ['לשקול כל יום', ''], ['רק מים עד הצהריים', ''], ['בלי שוקולד אחרי 20:00', 'גם זה שהחבאת']])
    assert.strictEqual(C(ti, r).allowed, false, ti);
});
t('הגבלה נוקשה (הנוסחים הישנים) — מותר רק כבחירה אישית, לא כהצעת מאמנת, לא בקבוצה, ולא עם אמצעי זהירות', () => {
  for (const [ti, r] of [['בלי מתוק אחרי ארוחת ערב', 'אחרי ארוחת הערב לא נוגעות במתוק'], ['8 כוסות מים ביום', 'שמונה כוסות מים עד סוף היום'], ['בלי להזמין אוכל', 'אף משלוח ואף טייקאוויי היום'], ['בלי חטיף בדרך הביתה', '']]) {
    assert.strictEqual(C(ti, r).verdict, 'caution', ti);
    assert.strictEqual(C(ti, r, 'manual').allowed, true, ti + ' אישי');
    assert.strictEqual(C(ti, r, 'ai').allowed, false, ti + ' AI');
    assert.strictEqual(C(ti, r, 'group').allowed, false, ti + ' קבוצה');
    assert.strictEqual(C(ti, r, 'manual', new Set(['ed_history'])).allowed, false, ti + ' זהירות');
  }
});
t('נוסחים חיוביים וגמישים — לא נחסמים (מניעת חסימות מיותרות)', () => {
  for (const [ti, r] of [['ירקות בשתי ארוחות', ''], ['הליכה 30 דקות', 'כואב או חולה? מנוחה נחשבת.'], ['ארוחה אחת בלי מסך', ''], ['לבשל בבית', ''], ['בלי טלפון במיטה', ''], ['10 דקות מתיחות', ''], ['לא לצעוק על הילדים', ''], ['מים בהישג יד', 'שותה כשצמאה'], ['משהו לאכול בבוקר', '']])
    assert.strictEqual(C(ti, r, 'ai').allowed, true, ti);
});
t('כל הרגלי האוכל והתנועה בספרייה (פעילים) עוברים כהצעת מאמנת', () => {
  for (const l of MilaLibrary.CHALLENGES.filter(x => ['food', 'move'].includes(x.cat) && !x.retired)) assert.strictEqual(checkChallenge(l, { context: 'ai' }).allowed, true, l.id);
});
t('יעד קבוצתי: בלי משקל וקלוריות', () => {
  assert.strictEqual(C('ביחד נוריד 20 קילו', '', 'goal').allowed, false);
  assert.strictEqual(C('40 הליכות ביחד', '', 'goal').allowed, true);
});
console.log(`\n${n} בדיקות עברו`);
