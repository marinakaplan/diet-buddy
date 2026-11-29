/* סביבת הבדיקות פתוחה לחברות (STAGING_OPEN_ALL), והייצור נשאר נעול. בדיקת יחידה, בלי שרת. הרצה: node tests/staging-open.test.cjs */
const assert = require('assert');
(async () => {
  const F = await import('../src/flags.js');
  const flags = Object.fromEntries(Object.keys(F.FLAGS).map(k => [k, 'all'])); flags.ai_kill = 'off';
  const env = (o) => ({ __flags: flags, DB: { prepare: () => ({ bind: () => ({ first: async () => null }) }) }, ...o });
  const friend = () => ({ id: 'u1', is_admin: 0 });
  let passed = 0; const t = async (n, f) => { try { await f(); passed++; console.log('  ✓', n); } catch (e) { console.log('  ✗', n, '\n     ', e.message); process.exitCode = 1; } };
  await t('בדיקות + STAGING_OPEN_ALL: חברה רגילה מקבלת גם יכולות נעולות, ומסלול מלא', async () => {
    const e = env({ APP_ENV: 'staging', STAGING_OPEN_ALL: 'true' }); const u = friend();
    for (const k of ['nutrition_plan', 'nutrition_photo', 'nutrition_estimates', 'weight_goals', 'hunger_fullness', 'lessons', 'ai_external', 'circle_plus']) assert.ok(await F.can(e, u, k), k);
    assert.strictEqual(await F.planOf(e, friend()), 'together');
  });
  await t('גם בסביבה פתוחה: הקשר מחזור (לא נבנה) נשאר כבוי', async () => { assert.ok(!(await F.can(env({ APP_ENV: 'staging', STAGING_OPEN_ALL: 'true' }), friend(), 'cycle_context'))); });
  await t('ייצור: נעולות כבויות גם אם מישהו הוסיף STAGING_OPEN_ALL, וגם למנהלת', async () => {
    const e = env({ APP_ENV: 'production', STAGING_OPEN_ALL: 'true' });
    for (const k of F.LOCKED) { assert.ok(!(await F.can(e, friend(), k)), k); assert.ok(!(await F.can(e, { id: 'a', is_admin: 1 }, k)), 'admin ' + k); }
    assert.strictEqual(await F.planOf(e, friend()), 'free'); assert.ok(!F.stagingOpen(e));
  });
  await t('בדיקות בלי ההגדרה: כמו קודם, נעולות רק למנהלת במצב "רק אני"', async () => {
    const e = env({ APP_ENV: 'staging' }); assert.ok(!(await F.can(e, friend(), 'nutrition_plan')));
    const e2 = env({ APP_ENV: 'staging', __flags: { ...flags, nutrition_plan: 'admins' } }); assert.ok(await F.can(e2, { id: 'a', is_admin: 1 }, 'nutrition_plan'));
  });
  await t('ייצור: אי אפשר להדליק נעולה, גם לא "רק אני"', async () => {
    const e = env({ APP_ENV: 'production', STAGING_OPEN_ALL: 'true' });
    await assert.rejects(F.setFlag(e, { id: 'a' }, { key: 'nutrition_plan', mode: 'all' }), /LOCKED/);
    await assert.rejects(F.setFlag(e, { id: 'a' }, { key: 'nutrition_plan', mode: 'admins' }), /LOCKED/);
  });
  console.log(`\n${passed} עברו`);
})();
