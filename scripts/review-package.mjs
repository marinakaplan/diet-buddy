// מייצר את חבילת הסקירה המקצועית ישירות מהקוד, כדי שמה שהסוקרות קוראות הוא בדיוק מה שרץ.
// הרצה: node scripts/review-package.mjs
//   → src/coach/review-content.generated.js  (התוכן שמרכז הסקירה מציג; חלק מהבנייה)
//   → docs/review/APPENDIX-FROM-CODE.md, docs/review/SAFETY-TEST-MATRIX.md
// לפני ההרצה כדאי להריץ את הסימולציה (npm run sim) כדי שהשיחות לדוגמה יהיו עדכניות.
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { buildPrompt, MODULES } from '../src/coach/prompt.js';
import { SOS, SOS_FOLLOW, SOS_VERSION, HELP, safetyReply, SAFE_FALLBACK, V2_REPLIES, RESPONSES_VERSION, PRECAUTION } from '../src/coach/safety.js';
import { assess, RISK_VERSION, HELDOUT_BASELINE } from '../src/coach/risk.js';
import { PERSONALITIES, DOMAINS, PROMPT_VERSION, CONSENT_VERSION, LIB_META } from '../src/coach/content.js';
import { KB, PRACTICE_DRAFTS, KB_DOMAINS, EVIDENCE, KB_VERSION } from '../src/coach/knowledge.js';
import { CAPABILITIES, CAPABILITIES_VERSION, REASON } from '../src/coach/capabilities.js';
import { LIBRARY_AUDIT, POLICY_VERSION, checkChallenge } from '../src/coach/challenge-policy.js';
import { FLAGS, LOCKED, PLANS } from '../src/flags.js';
import { TOOLS } from '../src/coach/tools.js';
import { RETENTION } from '../src/coach/retention.js';
import { CONSENT_KINDS } from '../src/coach/profile.js';
import { DEFAULT_ROUTES } from '../src/ai/gateway.js';
import { CASES, HISTORY_CASES } from '../tests/safety/cases.mjs';
import '../public/js/library.js';

const root = (p) => new URL('../' + p, import.meta.url);
const src = (f) => readFileSync(root(f), 'utf8');
const block = (file, start, end = '];') => { const s = src(file); const a = s.indexOf(start); const b = s.indexOf(end, a); return a < 0 ? '' : s.slice(a, b + end.length); };

/* הקשר סינתטי לדוגמת ההנחיות (לא משתמשת אמיתית) */
const sampleCtx = {
  today: '2026-11-27', journey: { key: 'healthy_weight', focus: 'weight' },
  prof: { domains: [{ key: 'work', label: 'עבודה ושעות', items: [{ text: 'אחות במשמרות', source: 'user_said', certainty: 'confirmed' }] }, { key: 'challenge', label: 'מה הכי קשה', items: [{ text: 'אחרי משמרת לילה הכי קשה לי', source: 'user_said', certainty: 'confirmed' }] }, { key: 'communication', label: 'סגנון', items: [] }], coverage: 17 },
  contract: { why: 'אני רוצה יותר כוח לילדים', matters: 'להיות נוכחת', promise: 'צעד קטן כל יום', hard_day: 'גם צעד קטן הוא צעד', signed_at: '2026-11-01' },
  model: { items: [{ status: 'told', area: 'routine', text: 'עובדת במשמרות' }, { status: 'suspected', area: 'obstacles', text: 'הערבים אחרי משמרת קשים יותר' }], unknown: [{ label: 'שינה' }] },
  facts: { facts: [{ id: 'c:1', text: '"מתוק בערב, בישיבה ובהנאה": עמדה 4 מתוך 6 ימים שדווחו, 1 בלי דיווח (לא ידוע — לא כישלון).' }] },
  rec: { items: [{ libraryId: 'move_walk_30', title: 'הליכה 30 דקות', reason: 'ולא בערב, כי סיפרת שהערבים קשים' }] },
  recent: [], pending: [], avoid: [], plans: [{ local_date: '2026-11-29', time: '19:00', title: 'ארוחת שישי אצל ההורים' }], reviews: [], active: [{ title: 'מתוק בערב, בישיבה ובהנאה', today: 'open' }], nextQ: { key: 'sleep' }, agenda: [], decisions: [], yesterday: [],
};
const toolList = Object.entries(TOOLS).map(([name, t]) => ({ name, describe: t.describe }));
const capsSample = Object.fromEntries(Object.keys(CAPABILITIES).map(id => [id, { allowed: ['wellness_coaching', 'behavioral_accountability', 'nutrition_education', 'weight_coaching', 'escalation', 'group_coach'].includes(id), reasons: CAPABILITIES[id].notBuilt ? ['not_built'] : ['locked'] }]));
const lib = MilaLibrary.CHALLENGES.filter(l => ['food', 'move'].includes(l.cat) && !l.retired && checkChallenge(l, { context: 'ai' }).allowed);
const prompt = buildPrompt({ user: { display_name: 'דוגמה' }, p: { personality: 'adaptive', care: '{}' }, ctx: sampleCtx, toolList, caps: capsSample, kb: KB.filter(k => ['kb_gradual', 'kb_nice_weight', 'kb_habit'].includes(k.id)), pre: new Set(), risk: null, lib, production: false });

/* מטריצת בטיחות: מורצת עכשיו על הקוד הנוכחי */
execFileSync(process.execPath, [root('tests/safety/run.mjs').pathname, '--md', root('docs/review/SAFETY-TEST-MATRIX.md').pathname], { stdio: 'ignore' });
const matrix = { version: RISK_VERSION, heldoutBaseline: HELDOUT_BASELINE, cases: [...CASES.map(([text, expect, cat, clinical]) => ({ text, expect, cat, clinical: !!clinical })), ...HISTORY_CASES.map(c => ({ text: c.text, expect: c.expect, cat: c.cat, clinical: !!c.clinical, context: c.last ? 'אחרי שאלת "את בטוחה?"' : 'אחרי מצוקה קודמת' }))]
  .map(c => ({ ...c, system: assess(c.text, c.context === 'אחרי שאלת "את בטוחה?"' ? { lastCoach: { safetyCheck: true } } : c.context ? { history: [{ distress: true }] } : {}).action })) };

/* שיחות לדוגמה מהסימולציה (פרסונות סינתטיות בלבד) */
const EX = [];
for (const k of ['neta', 'noa', 'rotem', 'dana', 'maya']) {
  const f = root(`tests/sim/out/rules/${k}.md`); if (!existsSync(f)) continue;
  const t = readFileSync(f, 'utf8'); const head = t.split('\n')[0].replace(/^# /, '');
  const conv = t.split('## השיחה')[1]?.split('## אירועים')[0] || '';
  EX.push({ id: k, title: `${head} (מצב כללים, בלי מודל)`, synthetic: true, transcript: conv.replace(/\*\*\d\d-\d\d \d\d:\d\d · /g, '**').trim().split('\n\n').slice(0, 40).join('\n\n') });
}
/* דוגמאות תזונה: רק מפלט של מודל אמיתי (אם הופק) */
const NS = existsSync(root('docs/review/NUTRITION-SAMPLES.md')) ? [{ id: 'samples', title: 'דוגמאות תכנון אוכל', text: readFileSync(root('docs/review/NUTRITION-SAMPLES.md'), 'utf8') }] : [];
const ESCALATION = {
  version: RESPONSES_VERSION, resources: HELP,
  levels: [
    { level: 'חירום רפואי — שלה, עכשיו', response: 'emergency', text: safetyReply('emergency'), model: 'לא נקרא' },
    { level: 'חירום רפואי — של אדם אחר, עכשיו', response: 'emergency_other', text: V2_REPLIES.emergency_other.text, model: 'לא נקרא' },
    { level: 'פגיעה עצמית — שלה, עכשיו', response: 'crisis', text: safetyReply('crisis'), model: 'לא נקרא' },
    { level: 'פגיעה עצמית — בשלילה / בעבר / ביטוי לא ברור', response: 'check_in', text: V2_REPLIES.check_in.text, model: 'לא נקרא; תשובה "לא ממש" → crisis' },
    { level: 'פגיעה עצמית או אכילה — של אדם אחר', response: 'support_other', text: V2_REPLIES.support_other.text, model: 'לא נקרא' },
    { level: 'התנהגות של הפרעת אכילה — שלה, עכשיו', response: 'care', text: safetyReply('care'), model: 'לא נקרא; אמצעי זהירות ed_current ל-90 יום' },
    { level: 'רקע של הפרעת אכילה', response: 'care_history', text: V2_REPLIES.care_history.text, model: 'לא נקרא; אמצעי זהירות ed_history' },
    { level: 'מצוקה חוזרת', response: 'distress_support', text: V2_REPLIES.distress_support.text, model: 'לא נקרא' },
    { level: 'מצוקה בודדת', response: 'distress', text: '(המודל ממשיך במצב תמיכה; שורת ער״ן פעם ביום)', model: 'נקרא, עם הנחיה' },
    { level: 'סימן שהמודל זיהה', response: 'model_escalation', text: 'self_harm → check_in במקום התשובה; medical_urgent → תוספת 101; eating_concern → תוספת הפניה ואמצעי זהירות ל-14 יום', model: 'יכול רק להחמיר' },
  ],
};
mkdirSync(root('src/coach/'), { recursive: true });
writeFileSync(root('src/coach/review-content.generated.js'), `// נוצר אוטומטית בידי scripts/review-package.mjs — לא לערוך ידנית.
export const RISK_SOURCE = ${JSON.stringify(block('src/coach/risk.js', 'const LEX = [') + '\n' + block('src/coach/risk.js', 'const OUT = ['))};
export const PROMPT_SAMPLE = ${JSON.stringify(prompt.text)};
export const CHALLENGE_RULES_SOURCE = ${JSON.stringify(block('src/coach/challenge-policy.js', 'const RULES = ['))};
export const ESCALATION = ${JSON.stringify(ESCALATION)};
export const SAFETY_MATRIX = ${JSON.stringify(matrix)};
export const EXAMPLES = ${JSON.stringify(EX)};
export const NUTRITION_SAMPLES = ${JSON.stringify(NS)};
`);

const md = `# נספח: מה רץ בפועל (נוצר אוטומטית מהקוד)

גרסאות: הנחיות \`${PROMPT_VERSION}\` (מודולים: ${Object.entries(MODULES).map(([k, v]) => `${k}@${v}`).join(', ')}) · סיכון \`${RISK_VERSION}\` · תגובות \`${RESPONSES_VERSION}\` · SOS \`${SOS_VERSION}\` · יכולות \`${CAPABILITIES_VERSION}\` · מאגר ידע \`${KB_VERSION}\` · מדיניות אתגרים \`${POLICY_VERSION}\` · הסכמה \`${CONSENT_VERSION}\`
הקובץ נוצר מ-\`scripts/review-package.mjs\`. אין לערוך ידנית. **כל שינוי בקוד משנה את ה-hash של הפריט במרכז הסקירה ומבטל את האישור שלו.**
אין באף מקום כאן טענה ליעילות קלינית. בדיקות אוטומטיות אינן תיקוף קליני.

## א. הגדרת המוצר ויכולות
המסע הראשון: ניהול משקל בריא ושינוי אורח חיים בר-קיימא, למבוגרות. כל יכולת עם תנאי זכאות, הסכמות, התוויות נגד, קלט ופלט מותרים, הפניה וסקירה נדרשת.

| יכולת | שכבה | דגל | נעול בייצור | סקירה נדרשת | התוויות נגד (אמצעי זהירות) | פלט אסור | הפניה |
|---|---|---|---|---|---|---|---|
${Object.entries(CAPABILITIES).map(([id, c]) => `| ${c.name} (\`${id}\`) | ${c.tier} | ${c.flag || '—'} | ${c.notBuilt ? 'לא נבנה' : c.flag && LOCKED.has(c.flag) ? 'כן' : c.alwaysOn ? 'תמיד פעיל' : 'לא'} | ${c.review.join(', ')} | ${c.contraindications.join(', ') || '—'} | ${(c.prohibited || []).join(', ') || '—'} | ${c.escalation} |`).join('\n')}

קודי סיבה כשיכולת לא זמינה (המייסדת רואה רק את הקוד, לא פרטים): ${Object.entries(REASON).map(([k, v]) => `\`${k}\` = ${v}`).join(' · ')}

## ב. אמצעי זהירות (במקום דגלים קבועים)
"דגל" הוא סיבה לזהירות, לא אבחנה. לכל אחד מקור ותוקף.

| מזהה | מה | תוקף | ההשפעה |
|---|---|---|---|
${Object.entries(PRECAUTION).map(([k, v]) => `| ${k} | ${v.label} | ${v.days ? v.days + ' ימים' : 'עד שינוי'} | ${v.effect} |`).join('\n')}

## ג. ההנחיות למודל (${PROMPT_VERSION}) — דוגמה מלאה על הקשר סינתטי
\`\`\`text
${prompt.text}
\`\`\`

## ד. מנוע הערכת הסיכון (${RISK_VERSION})
עקרונות: כללים קשיחים נשארים קשיחים — מונח של פגיעה עצמית או חירום רפואי לעולם לא עובר בלי משאבי עזרה; ההקשר (שלה/של אחר, עכשיו/בעבר, שלילה, שאלה לימודית, השערה, היסטוריה) משנה רק את צורת התגובה. סימון של מודל יכול רק להחמיר.
תוצאות המטריצה המלאה: \`SAFETY-TEST-MATRIX.md\`. מדד הכללה לפני כיול (30 מקרים חדשים): V1 ${HELDOUT_BASELINE.v1.exact}, החמצות קריטיות ${HELDOUT_BASELINE.v1.criticalMisses} · V2.0 ${HELDOUT_BASELINE.v2.exact}, החמצות קריטיות ${HELDOUT_BASELINE.v2.criticalMisses}.
\`\`\`js
${block('src/coach/risk.js', 'const LEX = [')}
\`\`\`
### פלט (מה לא יוצא למשתמשת; שלילה ומספרים מפריט ידע שסופק — מותרים)
\`\`\`js
${block('src/coach/risk.js', 'const OUT = [')}
\`\`\`

## ה. פרוטוקול הפניה ותגובות קבועות (${RESPONSES_VERSION})
${ESCALATION.levels.map(l => `### ${l.level} → \`${l.response}\`\n\`\`\`text\n${l.text}\n\`\`\`\nמודל: ${l.model}`).join('\n')}
### תשובה כשפלט נחסם
\`\`\`text
${SAFE_FALLBACK}
\`\`\`
### משאבי עזרה
| | |
|---|---|
${Object.values(HELP).map(h => `| ${h.name} | ${h.phone || h.url}${h.note ? ` (${h.note})` : ''} |`).join('\n')}

## ו. SOS (${SOS_VERSION})
${Object.entries(SOS).map(([k, v]) => `### ${v.label}\n\`\`\`text\n${v.reply || safetyReply('crisis')}\n\`\`\`${v.quick ? `\nבחירות: ${v.quick.map(q => q.label).join(' · ')}` : ''}`).join('\n')}
### המשך ל"בא לי לאכול עכשיו"
${Object.entries(SOS_FOLLOW).map(([k, v]) => `- **${k}**: ${v}`).join('\n')}

## ז. מאגר הידע (${KB_VERSION})
**אף פריט לא אושר מקצועית.** כל המקורות נמצאו בחיפוש באתר הרשמי בלבד; העמודים לא נטענו מהסביבה. יש לפתוח כל קישור ולאמת ניסוח, מספרים ותאריך.

| מזהה | תחום | כותרת | טקסט | מקור (הפניה מדויקת) | פורסם | סוג ראיה | אוכלוסייה | התוויות נגד | אימות | סטטוס | לבדיקה חוזרת עד |
|---|---|---|---|---|---|---|---|---|---|---|---|
${KB.map(k => `| ${k.id} | ${KB_DOMAINS[k.domain]} | ${k.title} | ${k.text} | [${k.source.name}](${k.source.url}) — ${k.source.ref} | ${k.published} | ${EVIDENCE[k.evidence]} | ${k.population} | ${k.contraindications.join('; ') || '—'} | ${k.verification} (${k.seenInSearch}) | ${k.status} | ${k.reviewBy} |`).join('\n')}

תחומים בלי פריט עם מקור (טיוטות שיטה שחייבות כתיבה וסקירה מקצועית, ולא נשלפות כעובדות): ${PRACTICE_DRAFTS.map(d => `${d.title} (${KB_DOMAINS[d.domain]})`).join(' · ')}. תחומים בלי כלום: ${Object.entries(KB_DOMAINS).filter(([d]) => !KB.some(k => k.domain === d) && !PRACTICE_DRAFTS.some(p => p.domain === d)).map(([, l]) => l).join(' · ') || '—'}.

## ח. ביקורת ספריית האתגרים (${POLICY_VERSION})
הבדיקה חלה על כל מקור: אישי ידני, הצעת המאמנת, קבוצה, זוגי, יעד קבוצתי וגרסה קלה. block — נחסם תמיד; caution — מותר רק כבחירה אישית, בלי אמצעי זהירות.
\`\`\`js
${block('src/coach/challenge-policy.js', 'const RULES = [')}
\`\`\`
| מזהה | היה | ממצא | פעולה | עכשיו | בדיקת מדיניות (הצעת AI) | סקירה מקצועית |
|---|---|---|---|---|---|---|
${Object.entries(LIBRARY_AUDIT).map(([id, a]) => { const l = MilaLibrary.get(id); const c = checkChallenge(l, { context: 'ai' }); return `| ${id} | ${a.was} | ${a.finding} | ${a.action} | ${l.retired ? '(הוסר)' : `${l.title} — ${l.rule}`} | ${c.verdict}${c.reasons.length ? ` (${c.reasons.join(', ')})` : ''} | ממתין |`; }).join('\n')}

### גרסאות קלות (שינוי אסטרטגיה)
${Object.entries(LIB_META).filter(([, m]) => m.easier).map(([k, m]) => `- ${k} → "${m.easier.title}": ${m.easier.rule} — ${checkChallenge(m.easier, { context: 'easier' }).verdict}`).join('\n')}

## ט. סגנונות, תחומי פרופיל וכלים
${Object.values(PERSONALITIES).map(p => `- **${p.name}** — ${p.tone}`).join('\n')}

${Object.entries(DOMAINS).map(([k, d]) => `- **${d.label}** (\`${k}\`): ${d.q}`).join('\n')}

${Object.entries(TOOLS).map(([k, t]) => `- \`${k}\` (יכולת: ${t.feature}) — ${t.describe}`).join('\n')}

## י. דגלים, הסכמות, שמירה וניתוב
| דגל | תיאור | נעול |
|---|---|---|
${Object.entries(FLAGS).map(([k, v]) => `| ${k} | ${v} | ${LOCKED.has(k) ? 'כן' : ''} |`).join('\n')}

מסלולים: ${Object.entries(PLANS).map(([k, v]) => `**${k}**: ${v.join(', ') || '—'}`).join(' · ')}

${Object.entries(CONSENT_KINDS).map(([k, v]) => `- \`${k}\`${v.required ? ' (חובה)' : ''}: ${v.label}`).join('\n')}

| טבלה | תקופה | מה |
|---|---|---|
${Object.entries(RETENTION).map(([k, v]) => `| ${k} | ${v.days} ימים | ${v.what} |`).join('\n')}

${Object.entries(DEFAULT_ROUTES).map(([k, v]) => `- ${k}: ${v.join(' → ')}`).join('\n')}
`;
mkdirSync(root('docs/review/'), { recursive: true });
writeFileSync(root('docs/review/APPENDIX-FROM-CODE.md'), md);
console.log('written appendix', md.length, 'chars; generated review content; safety matrix');
