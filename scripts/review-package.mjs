// מייצר את נספח חבילת הסקירה המקצועית ישירות מהקוד, כדי שמה שהמסקרות קוראות הוא בדיוק מה שרץ.
// הרצה: node scripts/review-package.mjs  →  docs/review/APPENDIX-FROM-CODE.md
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { systemPrompt } from '../src/coach/engine.js';
import { SOS, HELP, safetyReply, SAFE_FALLBACK } from '../src/coach/safety.js';
import { KNOWLEDGE, PERSONALITIES, DOMAINS, PROMPT_VERSION, CONSENT_VERSION, LIB_META } from '../src/coach/content.js';
import { FLAGS, LOCKED, PLANS } from '../src/flags.js';
import { TOOLS } from '../src/coach/tools.js';
import { RETENTION } from '../src/coach/retention.js';
import { CONSENT_KINDS } from '../src/coach/profile.js';
import { DEFAULT_ROUTES } from '../src/ai/gateway.js';

const safetySrc = readFileSync(new URL('../src/coach/safety.js', import.meta.url), 'utf8');
const rules = (name) => { const a = safetySrc.indexOf(`const ${name} = [`); const b = safetySrc.indexOf('];', a); return safetySrc.slice(a, b + 2); };
const sampleCtx = {
  today: '2026-11-27', prof: { domains: [{ key: 'work', label: 'עבודה ושעות', items: [{ text: 'אחות במשמרות', source: 'user_said', certainty: 'confirmed' }] }, { key: 'challenge', label: 'מה הכי קשה', items: [{ text: 'אחרי משמרת לילה הכי קשה לי', source: 'user_said', certainty: 'confirmed' }] }], coverage: 17 },
  contract: { why: 'אני רוצה יותר כוח לילדים', matters: 'להיות נוכחת', promise: 'צעד קטן כל יום', hard_day: 'גם צעד קטן הוא צעד', signed_at: '2026-11-01' },
  facts: { facts: [{ id: 'c:1', text: '"בלי מתוק אחרי ארוחת ערב": עמדה 1 מתוך 6 ימים.' }] }, rec: { items: [{ libraryId: 'food_8_water', title: '8 כוסות מים ביום', reason: 'ולא בערב, כי סיפרת שהערבים קשים' }] },
  recent: [], pending: [], avoid: ['בלי מתוק אחרי ארוחת ערב'], plans: [], reviews: [], active: [{ title: 'בלי מתוק אחרי ארוחת ערב', today: 'open' }], nextQ: { key: 'sleep' },
};
const toolList = Object.entries(TOOLS).map(([name, t]) => ({ name, describe: t.describe }));
const prompt = systemPrompt({ display_name: 'דוגמה' }, { personality: 'adaptive', care: '{"no_numbers":true}' }, sampleCtx, toolList);

const md = `# נספח: מה רץ בפועל (נוצר אוטומטית מהקוד)

נוצר: ${new Date().toISOString().slice(0, 10)} · גרסת הנחיות למודל: \`${PROMPT_VERSION}\` · גרסת הסכמה: \`${CONSENT_VERSION}\`
הקובץ נוצר מ-\`scripts/review-package.mjs\`. אין לערוך אותו ידנית — כל שינוי בקוד מחייב הפקה מחדש וסקירה מחדש.

## א. ההנחיות שהמודל מקבל (דוגמה מלאה, עם הקשר לדוגמה)
\`\`\`text
${prompt}
\`\`\`

## ב. כללי בטיחות — קלט (לפני כל מודל)
\`\`\`js
${rules('INPUT_RULES')}
\`\`\`
## ג. כללי בטיחות — פלט (מה שלא יוצא למשתמשת)
\`\`\`js
${rules('OUTPUT_RULES')}
\`\`\`
## ד. תשובות בטיחות קבועות
${['crisis', 'emergency', 'care', 'reframe', 'minor'].map(k => `### ${k}\n\`\`\`text\n${safetyReply(k)}\n\`\`\``).join('\n')}
### תשובה כשהפלט נחסם
\`\`\`text
${SAFE_FALLBACK}
\`\`\`
## ה. "אני צריכה אותך עכשיו" (SOS)
${Object.entries(SOS).map(([k, v]) => `### ${v.label}\n\`\`\`text\n${v.reply || safetyReply('crisis')}\n\`\`\``).join('\n')}
## ו. משאבי עזרה שמוצגים
| | |
|---|---|
${Object.values(HELP).map(h => `| ${h.name} | ${h.phone || h.url}${h.note ? ` (${h.note})` : ''} |`).join('\n')}

## ז. מאגר הידע
| מזהה | גרסה | עודכן | טקסט | מקור |
|---|---|---|---|---|
${KNOWLEDGE.map(k => `| ${k.id} | ${k.version} | ${k.updated} | ${k.text} | [${k.source.name}](${k.source.url}) |`).join('\n')}

## ח. סגנונות המאמנת
${Object.values(PERSONALITIES).map(p => `- **${p.name}** — ${p.tone}`).join('\n')}

## ט. תחומי הפרופיל והשאלות
${Object.entries(DOMAINS).map(([k, d]) => `- **${d.label}** (\`${k}\`): ${d.q}`).join('\n')}

## י. כלים שהמאמנת יכולה להציע (כולם דורשים אישור של המשתמשת)
${Object.entries(TOOLS).map(([k, t]) => `- \`${k}\` (יכולת: ${t.feature}) — ${t.describe}`).join('\n')}

## יא. גרסאות קלות לאתגרים (שינוי אסטרטגיה אחרי 3 פספוסים)
${Object.entries(LIB_META).filter(([, m]) => m.easier).map(([k, m]) => `- ${k} → "${m.easier.title}": ${m.easier.rule}`).join('\n')}

## יב. דגלים ונעילות
| דגל | תיאור | נעול |
|---|---|---|
${Object.entries(FLAGS).map(([k, v]) => `| ${k} | ${v} | ${LOCKED.has(k) ? 'כן' : ''} |`).join('\n')}

מסלולים: ${Object.entries(PLANS).map(([k, v]) => `**${k}**: ${v.join(', ') || '—'}`).join(' · ')}

## יג. הסכמות
${Object.entries(CONSENT_KINDS).map(([k, v]) => `- \`${k}\`${v.required ? ' (חובה)' : ''}: ${v.label}`).join('\n')}

## יד. שמירת מידע
| טבלה | תקופה | מה |
|---|---|---|
${Object.entries(RETENTION).map(([k, v]) => `| ${k} | ${v.days} ימים | ${v.what} |`).join('\n')}

## טו. ניתוב מודלים ברירת מחדל
${Object.entries(DEFAULT_ROUTES).map(([k, v]) => `- ${k}: ${v.join(' → ')}`).join('\n')}
`;
mkdirSync(new URL('../docs/review/', import.meta.url), { recursive: true });
writeFileSync(new URL('../docs/review/APPENDIX-FROM-CODE.md', import.meta.url), md);
console.log('written docs/review/APPENDIX-FROM-CODE.md', md.length, 'chars');
