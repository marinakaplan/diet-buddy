/* סיכום שבועי חכם: חישובים מדויקים + ניתוח של מודל, וכל תובנה חייבת להישען על עובדה אמיתית.
   1. facts() מחשבת עובדות עם מזהים (מהדיווחים, הבדיקות היומיות, הארוחות והפרופיל).
   2. בלי מספיק נתונים — אומרות את זה, ולא ממציאות.
   3. המודל מקבל רק את העובדות ומחזיר תובנות עם רשימת מזהי עובדות. השרת מוחק כל תובנה בלי עובדה קיימת.
   4. בלי מודל (או אם נכשל): תובנות מכללים קבועים, מאותן עובדות. */
import { nowISO, addDays } from '../util.js';
import { can, planOf, AI_DAILY_PER_USER } from '../flags.js';
import { complete } from '../ai/gateway.js';
import { weeklySchema } from '../ai/schemas.js';
import { screenOutput } from './safety.js';
import { facts, recommend } from './strategy.js';
import { contractOf, contractLine, hasConsent } from './profile.js';

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];
const SECTIONS = { learned: 'מה למדתי עלייך השבוע', patterns: 'דפוסים שזיהיתי', helped: 'מה עזר לך', didnt: 'מה פחות עזר', change: 'מה כדאי לשנות', focus: 'במה להתמקד בשבוע הבא' };

function rules(F, mem, rec) {
  const c = F.filter(f => f.kind === 'commitment');
  const out = { learned: [], patterns: [], helped: [], didnt: [], change: [], focus: null };
  for (const m of mem.slice(0, 3)) out.learned.push({ text: `סיפרת לי: "${m.text}"`, facts: [m.id] });
  for (const f of F.filter(x => ['dow', 'mood_link', 'meals_late', 'meals_breakfast', 'meals_hungry', 'contradiction'].includes(x.kind))) out.patterns.push({ text: f.text, facts: [f.id] });
  for (const f of c.filter(x => x.n >= 3 && x.rate >= 0.7)) out.helped.push({ text: `"${f.title}" עובד לך: ${f.kept} מתוך ${f.n}.`, facts: [f.id] });
  for (const f of c.filter(x => x.n >= 3 && x.rate < 0.4)) out.didnt.push({ text: `"${f.title}" לא מחזיק כרגע: ${f.kept} מתוך ${f.n}.`, facts: [f.id] });
  for (const f of F.filter(x => x.kind === 'review')) out.didnt.push({ text: f.text, facts: [f.id] });
  for (const f of c.filter(x => x.n >= 3 && x.rate < 0.4)) out.change.push({ text: `להקטין את "${f.title}", או להזיז אותו לשעה אחרת. לא לנסות שוב את אותו דבר באותה דרך.`, facts: [f.id] });
  const contra = F.find(x => x.kind === 'contradiction'); if (contra) out.change.push({ text: 'להתאים את השעה למה שסיפרת לי על הימים שלך.', facts: [contra.id] });
  const worst = c.filter(x => x.n >= 3).sort((a, b) => a.rate - b.rate)[0];
  if (worst && worst.rate < 0.5) out.focus = { text: `לגרום ל"${worst.title}" לעבוד — בגרסה קטנה יותר אם צריך.`, facts: [worst.id] };
  else if (rec.items[0]) out.focus = { text: `להוסיף צעד אחד: "${rec.items[0].title}". ${rec.items[0].reason}.`, facts: ['total'] };
  return out;
}
function validate(sec, ids) {
  const fix = (x) => { if (!x || typeof x.text !== 'string' || !x.text.trim()) return null; const f = (Array.isArray(x.facts) ? x.facts : []).filter(id => ids.has(id)); if (!f.length || screenOutput(x.text).length) return null; return { text: x.text.trim().slice(0, 280), facts: f, ai: true }; };
  const out = {};
  for (const k of Object.keys(SECTIONS)) out[k] = k === 'focus' ? fix(sec && sec.focus) : (Array.isArray(sec && sec[k]) ? sec[k].map(fix).filter(Boolean).slice(0, 3) : []);
  return out;
}

export async function weeklyIntelligence(env, user, { force = false } = {}) {
  const F = await facts(env, user, { days: 7 });
  const today = F.today; const weekStart = addDays(today, -7);
  if (!force) { const cached = (await all(env, `select data, created_at from weekly_reviews where user_id = ? and week_start = ?`, user.id, weekStart))[0]; if (cached) { try { const d = JSON.parse(cached.data); if (d.sections && Date.now() - Date.parse(cached.created_at) < 6 * 3600000) return d; } catch { /* מחשבות מחדש */ } } }
  const mem = (await all(env, `select id, content from coach_memory where user_id = ? and status = 'active' and created_at > ? order by created_at desc limit 5`, user.id, new Date(Date.now() - 7 * 86400000).toISOString())).map(m => ({ id: `mem:${m.id}`, text: m.content }));
  const allFacts = [...F.facts, ...mem.map(m => ({ id: m.id, text: `היא סיפרה: ${m.text}`, kind: 'memory' }))];
  const ids = new Set(allFacts.map(f => f.id));
  const rec = await recommend(env, user);
  let data;
  if (!F.enough) {
    data = { from: F.from, to: F.to, enough: false, facts: allFacts, sections: null, text: 'השבוע עוד אין לי מספיק מידע כדי להגיד משהו אמיתי. אחרי עוד כמה ימים של דיווחים ובדיקות יומיות, אוכל להראות לך דפוסים. מה שאני כן יודעת: ' + (F.facts.find(f => f.id === 'total') || {}).text };
  } else {
    const base = rules(F.facts, mem, rec); let sections = base; let source = 'rules';
    if (await can(env, user, 'coach_ai')) {
      const contract = await contractOf(env, user.id);
      const system = ['את המאמנת במילה, כותבת סיכום שבועי אישי בעברית, בלשון נקבה, ישיר ומכבד.', 'מותר להשתמש רק בעובדות שברשימה. כל משפט חייב להפנות לפחות לעובדה אחת לפי המזהה שלה (facts). אם אין עובדה שתומכת — אל תכתבי את המשפט.',
        'בלי מספרי קלוריות, משקל או מידות. בלי אשמה. ישירות היא לא השפלה.', contract && contract.matters ? `מה שחשוב לה (מהחוזה האישי שלה): "${contract.matters}"` : '',
        `העובדות:\n${allFacts.map(f => `${f.id}: ${f.text}`).join('\n')}`,
        'החזירי JSON בלבד: {"learned":[{"text":"...","facts":["id"]}],"patterns":[...],"helped":[...],"didnt":[...],"change":[...],"focus":{"text":"...","facts":["id"]}} — עד 3 פריטים בכל רשימה.'].filter(Boolean).join('\n');
      const plan = await planOf(env, user);
      // ספק חיצוני רק עם דגל והסכמה שלה — אותו כלל כמו בשיחה
      const external = await can(env, user, 'ai_external') && await hasConsent(env, user.id, 'ai_external');
      const r = await complete(env, { task: 'weekly', external, system, messages: [{ role: 'user', content: 'הסיכום השבועי שלי' }], userId: user.id, perUser: AI_DAILY_PER_USER[plan] || 0, maxTokens: 900, schema: weeklySchema });
      if (r.ok && r.json) {
        const v = validate(r.json, ids);
        sections = {}; for (const k of Object.keys(SECTIONS)) sections[k] = k === 'focus' ? (v.focus || base.focus) : (v[k].length ? v[k] : base[k]);
        source = 'ai';
      }
    }
    const contract = await contractOf(env, user.id); const line = contractLine(contract, 'weekly');
    const text = Object.entries(SECTIONS).map(([k, label]) => { const v = sections[k]; if (!v || (Array.isArray(v) && !v.length)) return null; return `${label}:\n${(Array.isArray(v) ? v : [v]).map(x => '• ' + x.text).join('\n')}`; }).filter(Boolean).join('\n\n') + (line ? `\n\n${line}` : '');
    data = { from: F.from, to: F.to, enough: true, facts: allFacts, sections, source, text };
  }
  await S(env, `insert into weekly_reviews(user_id, week_start, data, created_at) values (?,?,?,?) on conflict(user_id, week_start) do update set data = excluded.data, created_at = excluded.created_at`, user.id, weekStart, JSON.stringify(data), nowISO()).run();
  return data;
}
export { SECTIONS };
