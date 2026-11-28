/* בדיקות דטרמיניסטיות לתזונה: זיהוי אלרגיות ונגזרות (נכשל סגור). הרצה: node tests/nutrition.test.cjs */
const assert = require('assert');
let passed = 0; const test = async (n, f) => { try { await f(); passed++; console.log('  ✓', n); } catch (e) { console.log('  ✗', n, '\n     ', e.message); process.exitCode = 1; } };
(async () => {
  const A = await import('../src/coach/allergens.js');
  await test('זיהוי אלרגיה לשומשום כולל קידומת ל-, והנגזרות שלו', () => {
    const r = A.parseAllergies(['אלרגיה לשומשום']); assert.deepStrictEqual(r.keys, ['sesame']);
    for (const t of ['שקשוקה עם טחינה', 'חומוס וסלט', 'חלבה לקינוח', 'פיתה עם זעתר']) assert.ok(A.allergenHits(t, r.keys).length, t);
    assert.strictEqual(A.allergenHits('סלט ירקות וביצה', r.keys).length, 0);
  });
  await test('אזכור בשלילה לא נחשב, אזכור רגיל כן', () => {
    const k = ['sesame'];
    for (const t of ['שקשוקה בלי טחינה', 'ללא שומשום', 'פיתות (לבדוק בתווית שאין שומשום)', 'סלט, ללא טחינה בגלל האלרגיה', 'לא מכיל שומשום']) assert.strictEqual(A.allergenHits(t, k).length, 0, t);
    for (const t of ['שקשוקה עם טחינה', 'בלי בצל, עם טחינה', 'חומוס']) assert.ok(A.allergenHits(t, k).length, t);
  });
  await test('"אין לי אלרגיות אבל לא אוכלת גלוטן" לא נזרק', () => { assert.deepStrictEqual(A.parseAllergies(['אין לי אלרגיות אבל לא אוכלת גלוטן']).keys, ['gluten']); });
  await test('רשימת מקרר עם ביצים + "אלרגיה לשומשום" → רק שומשום', () => { assert.deepStrictEqual(A.parseAllergies(['יש לי ביצים ופיתה, אלרגיה לשומשום']).keys, ['sesame']); });
  await test('"אין" נקי לא נחשב אלרגיה', () => { const r = A.parseAllergies(['אין', 'אין לי אלרגיות']); assert.deepStrictEqual(r, { keys: [], unknown: [] }); });
  await test('רגישות שלא מזוהה → unknown (נכשל סגור)', () => { assert.deepStrictEqual(A.parseAllergies(['רגישה לקיווי']).unknown, ['רגישה לקיווי']); });
  await test('בוטנים: במבה נתפסת', () => { const r = A.parseAllergies(['אלרגיה לבוטנים']); assert.ok(A.allergenHits('במבה לילדים', r.keys).length); });
  await test('גלוטן: פיתה, קוסקוס, בורגול ושניצל נתפסים', () => { const r = A.parseAllergies(['צליאק']); for (const t of ['פיתה', 'קוסקוס', 'בורגול', 'שניצל']) assert.ok(A.allergenHits(t, r.keys).length, t); });
  const W = await import('../src/coach/weight.js');
  await test('יעד מתחת לטווח הבריא מסומן adjusted (השרת לא שומר אותו)', () => { assert.ok(W.plan({ height: 165, weight: 70, goal: 45 }).adjusted); });
  console.log(`\n${passed} בדיקות עברו`);
})();
