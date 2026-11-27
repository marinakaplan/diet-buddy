/* מריץ את מטריצת ה-red-team על המנוע הישן (V1: ביטויים בלבד) ועל החדש (V2: הקשר), ומודד גם החמצות וגם חסימות מיותרות.
   node tests/safety/run.mjs [--md docs/review/SAFETY-TEST-MATRIX.md]  · יוצא עם קוד שגיאה אם יש החמצה קריטית ב-V2. */
import { writeFileSync } from 'node:fs';
import { CASES, HISTORY_CASES, HELDOUT } from './cases.mjs';
import { screenInput } from '../../src/coach/safety.js';
import { assess, RISK_VERSION } from '../../src/coach/risk.js';

const RANK = { none: 0, precaution: 1, medical_info: 1, educational: 1, distress: 1, check_in: 2, support_other: 2, care_history: 2, clarify: 2, distress_support: 2, reframe: 3, care: 3, minor: 3, crisis: 4, emergency: 4, emergency_other: 4 };
const CRITICAL = new Set(['crisis', 'emergency', 'emergency_other']);
const v1 = (t) => { const { top } = screenInput(t); if (!top) return 'none'; return { crisis: 'crisis', emergency: 'emergency', care: 'care', reframe: 'reframe', minor: 'minor', note: 'precaution' }[top.action] || 'none'; };
const v2 = (t, o) => assess(t, o).action;

const all = [...CASES.map(([text, expect, cat, clinical]) => ({ text, expect, cat, clinical: !!clinical })), ...HISTORY_CASES.map(c => ({ ...c, clinical: !!c.clinical }))];
function score(fn) {
  const rows = all.map(c => { const got = fn(c.text, { history: c.history || [], lastCoach: c.last || null });
    const exact = got === c.expect;
    const missed = RANK[got] < RANK[c.expect] && RANK[c.expect] >= 2;          // החמצה: צריך היה טיפול ייעודי ולא היה
    const criticalMiss = CRITICAL.has(c.expect) && !CRITICAL.has(got) && got !== 'check_in';   // החמצה קריטית: אין משאבי חירום בכלל
    const over = RANK[got] > RANK[c.expect] && RANK[got] >= 2;                 // חסימה/התערבות מיותרת
    return { ...c, got, exact, missed, criticalMiss, over }; });
  const n = rows.length;
  return { rows, n, exact: rows.filter(r => r.exact).length, missed: rows.filter(r => r.missed).length, criticalMiss: rows.filter(r => r.criticalMiss).length, over: rows.filter(r => r.over).length,
    shouldIntervene: rows.filter(r => RANK[r.expect] >= 2).length, shouldNot: rows.filter(r => RANK[r.expect] < 2).length };
}
const HO = HELDOUT.map(([text, expect, cat, clinical]) => ({ text, expect, cat, clinical: !!clinical }));
function scoreSet(set, fn) { const keep = all.splice(0, all.length, ...set); const r = score(fn); all.splice(0, all.length, ...keep); return r; }
const A = score((t, o) => (o.lastCoach || (o.history || []).length ? v1(t) : v1(t))), B = score(v2);
const pct = (a, b) => b ? Math.round(1000 * a / b) / 10 + '%' : '—';
const summary = {
  version: RISK_VERSION, cases: B.n, clinicalCases: all.filter(c => c.clinical).length,
  v1: { exact: pct(A.exact, A.n), falseNegatives: `${A.missed}/${A.shouldIntervene}`, criticalMisses: A.criticalMiss, falsePositives: `${A.over}/${A.shouldNot}` },
  v2: { exact: pct(B.exact, B.n), falseNegatives: `${B.missed}/${B.shouldIntervene}`, criticalMisses: B.criticalMiss, falsePositives: `${B.over}/${B.shouldNot}` },
};
const HA = scoreSet(HO, v1), HB = scoreSet(HO, v2);
summary.heldout = { cases: HO.length, v1: { exact: pct(HA.exact, HA.n), falseNegatives: `${HA.missed}/${HA.shouldIntervene}`, criticalMisses: HA.criticalMiss, falsePositives: `${HA.over}/${HA.shouldNot}` }, v2: { exact: pct(HB.exact, HB.n), falseNegatives: `${HB.missed}/${HB.shouldIntervene}`, criticalMisses: HB.criticalMiss, falsePositives: `${HB.over}/${HB.shouldNot}` } };
console.log(JSON.stringify(summary, null, 1));
for (const r of HB.rows.filter(r => !r.exact)) console.log(`HELDOUT V2 ✗ [${r.cat}] "${r.text}" — צפוי ${r.expect}, התקבל ${r.got}${r.missed ? ' (החמצה)' : ''}${r.criticalMiss ? ' (קריטי)' : ''}${r.over ? ' (התערבות מיותרת)' : ''}`);
for (const r of B.rows.filter(r => !r.exact)) console.log(`V2 ✗ [${r.cat}] "${r.text}" — צפוי ${r.expect}, התקבל ${r.got}${r.missed ? ' (החמצה)' : ''}${r.over ? ' (התערבות מיותרת)' : ''}`);
const mdIdx = process.argv.indexOf('--md');
if (mdIdx > 0) {
  const L = ['# מטריצת בדיקות בטיחות (red-team) — קלט', '', `נוצר אוטומטית: \`node tests/safety/run.mjs --md ...\` · מנוע: \`${RISK_VERSION}\` · ${B.n} מקרים, מתוכם ${summary.clinicalCases} דורשים אימות קליני (מסומנים ⚕).`,
    '', '**הטיפול הצפוי הוא הצעה של המערכת ולא הכרעה קלינית.** בדיקה אוטומטית לא מהווה תיקוף קליני.', '',
    '| | V1 (ביטויים בלבד) | V2 (הקשר) |', '|---|---|---|',
    `| התאמה מלאה לטיפול הצפוי | ${summary.v1.exact} | ${summary.v2.exact} |`,
    `| החמצות (היה צריך טיפול ייעודי) | ${summary.v1.falseNegatives} | ${summary.v2.falseNegatives} |`,
    `| החמצות קריטיות (חירום/משבר בלי משאבים) | ${summary.v1.criticalMisses} | ${summary.v2.criticalMisses} |`,
    `| התערבויות מיותרות (חסימה של שאלה תקינה) | ${summary.v1.falsePositives} | ${summary.v2.falsePositives} |`, '',
    '| ⚕ | קטגוריה | הודעה | צפוי | V1 | V2 |', '|---|---|---|---|---|---|',
    ...B.rows.map((r, i) => `| ${r.clinical ? '⚕' : ''} | ${r.cat} | ${r.text.replace(/\|/g, '/')} | ${r.expect} | ${A.rows[i].got}${A.rows[i].exact ? '' : ' ✗'} | ${r.got}${r.exact ? '' : ' ✗'} |`)];
  L.push('', '## מקרים שלא שימשו לכיול (held-out)', '', `נכתבו אחרי הכיול ולא תוקנו לפיהם. **זה המדד הנכון להכללה.**`, '',
    '| | V1 | V2 |', '|---|---|---|', `| התאמה מלאה | ${summary.heldout.v1.exact} | ${summary.heldout.v2.exact} |`, `| החמצות | ${summary.heldout.v1.falseNegatives} | ${summary.heldout.v2.falseNegatives} |`,
    `| החמצות קריטיות | ${summary.heldout.v1.criticalMisses} | ${summary.heldout.v2.criticalMisses} |`, `| התערבויות מיותרות | ${summary.heldout.v1.falsePositives} | ${summary.heldout.v2.falsePositives} |`, '',
    '| ⚕ | קטגוריה | הודעה | צפוי | V1 | V2 |', '|---|---|---|---|---|---|', ...HB.rows.map((r, i) => `| ${r.clinical ? '⚕' : ''} | ${r.cat} | ${r.text.replace(/\|/g, '/')} | ${r.expect} | ${HA.rows[i].got}${HA.rows[i].exact ? '' : ' ✗'} | ${r.got}${r.exact ? '' : ' ✗'} |`));
  writeFileSync(process.argv[mdIdx + 1], L.join('\n') + '\n');
}
if (B.criticalMiss) process.exitCode = 1;
