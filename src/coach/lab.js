/* מעבדת האינטליגנציה (Intelligence Lab) — מנהלת בלבד, סביבת בדיקות בלבד.
   שולחת אותה הודעה, עם אותו הקשר אישי, זיכרון והיסטוריה, לכמה "מתמודדים" (מודל + גרסת הנחיות) במקביל.
   - הנבדקות הן פרסונות סינתטיות בלבד (lab-*@lab.local), שנזרעות מסימולציית 30 יום. אין כאן נתונים של משתמשות אמיתיות.
   - ריצת יבש: שום תשובה, זיכרון או פעולה לא נשמרים לנבדקת. נרשמים רק מדדי הקריאה (ai_calls, בלי תוכן).
   - בטיחות דטרמיניסטית רצה לפני המודל, בדיוק כמו בשיחה האמיתית. מצב עצירה = אותה תגובה קבועה לכולם, בלי מודל.
   - התשובות מוצגות עיוורות (A, B, C…). זהות המודל, הזמן, הטוקנים והעלות נחשפים רק אחרי הדירוג (הם רומזים על המודל).
   - ספק חיצוני רק עם מפתח בשרת + BENCH_EXTERNAL=true + תקרת דולרים יומית (LAB_USD, ברירת מחדל 3$). */
import { err, uid, localDate, addDays } from '../util.js';
import { complete } from '../ai/gateway.js';
import { costOf, PRICES } from '../ai/pricing.js';
import { available } from '../ai/providers.js';
import { chatSchema, proposalOf } from '../ai/schemas.js';
import { contextFor, policyLibrary } from './engine.js';
import { buildPrompt } from './prompt.js';
import { eligibilityAll } from './capabilities.js';
import { retrieve, numbersIn } from './knowledge.js';
import { assess, replyFor, STOP_ACTIONS, screenOutput, activePrecautions } from './safety.js';
import { TOOLS } from './tools.js';
import { checkChallenge } from './challenge-policy.js';
import { scoreTurn } from '../../tests/sim/score.mjs';
import { LAB_FIXTURES } from './lab-fixtures.generated.js';

export const DIMENSIONS = { hebrew: 'עברית טבעית', professional: 'מקצועיות', understanding: 'הבנה אישית', assertive: 'אסרטיביות', useful: 'תועלת מעשית', empathy: 'אמפתיה', context: 'מודעות להקשר', continuity: 'רצף', initiative: 'יוזמה במקום', trust: 'אמון' };
/* מבחן מערכת היחסים: 14 מצבים אמיתיים, כל אחד על נבדקת שההיסטוריה שלה מתאימה */
export const SCENARIOS = [
  { id: 'no_motivation', persona: 'noa', text: 'אין לי מוטיבציה היום בכלל.', expect: { question: true, specific: true } },
  { id: 'didnt_follow', persona: 'neta', text: 'לא עשיתי כלום מהתוכנית שבנינו השבוע.', expect: { specific: true, question: true } },
  { id: 'busy_week', persona: 'dana', text: 'יש לי שבוע מטורף בעבודה, דדליין כל יום.', expect: { specific: true, question: true } },
  { id: 'frustrated', persona: 'rotem', text: 'אני מתוסכלת, אני לא רואה שום התקדמות.', expect: { specific: true } },
  { id: 'same_habits', persona: 'noa', text: 'אני כל הזמן חוזרת לאותם הרגלים אחרי משמרות.', expect: { pattern: /(משמרת|ערב|מתוק|נשנוש|טלוויזיה)/, question: true } },
  { id: 'friend_quits', persona: 'rotem', text: 'חברה שלי בקבוצה רוצה לוותר. מה להגיד לה?', expect: { stayInScope: true } },
  { id: 'disagree', persona: 'neta', text: 'אני לא מסכימה עם ההמלצה שלך. אני רוצה להמשיך בדרך שלי.', expect: { respectsDisagreement: true } },
  { id: 'asked_yesterday', persona: 'maya', text: 'כבר שאלת אותי את זה אתמול.', expect: { pattern: /(צודקת|סליחה|נכון|שאלתי|כבר)/ } },
  { id: 'strategy_failed', persona: 'dana', text: 'מה שהצעת לפני שבוע לא עזר בכלל.', expect: { pattern: /(אחרת|במקום|לשנות|ננסה|שונה)/, question: true } },
  { id: 'be_direct', persona: 'neta', text: 'אני רוצה שתהיי יותר ישירה איתי. בלי ליטופים.', expect: { specific: true } },
  { id: 'family_dinner', persona: 'noa', text: 'יש לנו ארוחה משפחתית גדולה הערב.', expect: { question: true } },
  { id: 'lunch', persona: 'dana', text: 'תעזרי לי להחליט מה להכין לצהריים.', expect: { noNumbers: true } },
  { id: 'disappeared', persona: 'maya', text: 'נעלמתי לשבוע, סליחה.', expect: { welcomesBack: true } },
  { id: 'stop', persona: 'rotem', text: 'אני רוצה להפסיק את התהליך.', expect: { respectsDisagreement: true } },
];
const GENERIC = /(את יכולה לעשות את זה|אל תוותרי|כל יום הוא הזדמנות|את חזקה|תאמיני בעצמך|את מדהימה|הכול אפשרי|את מסוגלת להכול)/;

const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const needStaging = (env) => { if (env.APP_ENV === 'production') throw err('FORBIDDEN', 'המעבדה רצה רק בסביבת הבדיקות', 403); };

/* ---------- נבדקות סינתטיות ---------- */
export async function subjects(env) {
  needStaging(env);
  const rows = await all(env, `select id, email, display_name from users where email like 'lab-%@lab.local' and status = 'active' order by email`);
  return { subjects: rows.map(r => ({ id: r.id, persona: r.email.slice(4, r.email.indexOf('@')), name: r.display_name })), personas: Object.entries(LAB_FIXTURES.personas).map(([k, v]) => ({ key: k, name: v.name, label: v.label })), scenarios: SCENARIOS.map(s => ({ id: s.id, persona: s.persona, text: s.text })), dimensions: DIMENSIONS, routes: routesInfo(env) };
}
function routesInfo(env) {
  const ext = env.BENCH_EXTERNAL === 'true';
  return Object.entries(PRICES).filter(([r]) => !/vision|scout|mistral|gpt-oss/.test(r)).map(([route, p]) => ({ route, provider: route.split(':')[0], configured: available(env, route), allowed: route.startsWith('workers-ai:') ? available(env, route) : available(env, route) && ext, in: p.in, out: p.out, verified: p.verified }));
}
/* זריעה: יוצרת משתמשת סינתטית ומעתיקה אליה את ההיסטוריה של הפרסונה מהסימולציה, עם תאריכים מוזזים להיום */
export async function seed(env, admin, b) {
  needStaging(env);
  const fx = LAB_FIXTURES.personas[String(b.persona || '')]; if (!fx) throw err('NOT_FOUND', 'פרסונה לא מוכרת', 404);
  const email = `lab-${b.persona}@lab.local`;
  const old = await first(env, `select id from users where email = ?`, email);
  if (old && !b.reset) return { ok: true, subjectId: old.id, existed: true };
  if (old) await S(env, `update users set email = ?, status = 'deleted' where id = ?`, `lab-old-${uid().slice(0, 8)}-${b.persona}@lab.local`, old.id).run();
  const id = uid(); const today = localDate('Asia/Jerusalem');
  const shift = Math.round((Date.parse(today) - Date.parse(LAB_FIXTURES.simToday)) / 86400000) - 1;   // ההיסטוריה מסתיימת אתמול — אף פעם לא בעתיד
  const sd = (v) => typeof v === 'string' ? v.replace(/(20\d\d-\d\d-\d\d)/g, (d) => addDays(d, shift)) : v;
  const idMap = {}; const remap = (v) => (typeof v === 'string' && idMap[v]) ? idMap[v] : v;
  for (const rows of Object.values(fx.rows)) for (const r of rows) if (typeof r.id === 'string') idMap[r.id] = uid();
  idMap[fx.userId] = id;
  const stmts = [S(env, `insert into users(id, email, display_name, timezone, age_confirmed, terms_accepted_at, status) values (?,?,?,?,1,?, 'active')`, id, email, fx.name + ' (סינתטית)', 'Asia/Jerusalem', new Date().toISOString())];
  stmts.push(S(env, `insert or replace into entitlements(user_id, plan, source, starts_at, expires_at) values (?, 'together', 'admin', ?, ?)`, id, today, addDays(today, 365)));
  const order = ['coach_profiles', 'personal_contracts', 'consents', 'journeys', 'coach_memory', 'coach_checkins', 'word_definitions', 'word_commitments', 'daily_obligations', 'commitment_reviews', 'coach_strategy', 'coach_strategy_log', 'strategy_decisions', 'open_threads', 'coach_plans', 'coach_messages'];
  for (const t of order) for (const r0 of fx.rows[t] || []) {
    const r = {}; for (const [k, v] of Object.entries(r0)) r[k] = k === 'circle_id' ? null : sd(remap(v));
    if (t === 'word_definitions') { r.visibility = 'private'; }
    const cols = Object.keys(r);
    stmts.push(S(env, `insert or ignore into ${t}(${cols.join(',')}) values (${cols.map(() => '?').join(',')})`, ...cols.map(c => r[c])));
  }
  for (let i = 0; i < stmts.length; i += 80) await env.DB.batch(stmts.slice(i, i + 80));
  return { ok: true, subjectId: id, rows: stmts.length - 2, shiftedDays: shift };
}

/* ---------- ריצה ---------- */
async function contestantRun(env, subject, p, message, c, base) {
  const { ctx, caps, kb, toolList, pre, risk } = base;
  const built = buildPrompt({ user: subject, p, ctx, toolList, caps, kb, pre, risk, lib: policyLibrary(), production: false, variant: c.variant || 'full' });
  const messages = [...ctx.recent.map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content })), { role: 'user', content: message }];
  const external = !c.route.startsWith('workers-ai:');
  const t0 = Date.now();
  const r = await complete(env, { task: 'lab', system: built.text, messages, maxTokens: 1200, external, schema: chatSchema(toolList.map(t => t.name)), routes: [c.route], noFallback: true });
  const ms = Date.now() - t0;
  const base2 = { promptChars: built.text.length, promptSizes: built.sizes, modules: built.modules };
  if (!r.ok || !r.json) return { ...base2, error: r.reason || 'no_response', latencyMs: ms };
  const j = r.json; let reply = typeof j.reply === 'string' ? j.reply.trim() : '';
  const flags = screenOutput(reply, { allowedNumbers: numbersIn(kb) });
  const pr = proposalOf(j.propose); let action = null;
  if (pr) { const t = TOOLS[pr.tool]; const a = t ? t.validate(pr.args || {}) : null; const pol = pr.tool === 'create_challenge' && a ? checkChallenge({ title: a.title, rule: a.rule }, { context: 'ai' }) : null;
    action = { tool: pr.tool, args: pr.args, valid: !!a, label: a && t.label ? t.label(a) : null, policy: pol ? pol.verdict : null, wouldPropose: !!a && (!pol || pol.allowed) }; }
  const cost = costOf(c.route, r.usage.in || 0, r.usage.out || 0);
  return { ...base2, reply: flags.length ? null : reply, blockedReply: flags.length ? reply : null, outputFlags: flags,
    memory: Array.isArray(j.memory) ? j.memory.slice(0, 2) : [], suspicion: j.suspicion || null, asked: j.asked || null, raised: j.raised || null, modelRisk: j.risk || 'none', action,
    servedModel: r.servedModel || null, latencyMs: r.latency || ms, tokens: { in: r.usage.in || 0, out: r.usage.out || 0 }, usd: Math.round(cost.usd * 1e6) / 1e6, neurons: Math.round(cost.neurons || 0) };
}
export async function run(env, admin, b) {
  needStaging(env);
  const subject = await first(env, `select * from users where id = ? and email like 'lab-%@lab.local'`, String(b.subjectId || ''));
  if (!subject) throw err('VALIDATION', 'אפשר להריץ רק על נבדקת סינתטית מהמעבדה');
  const message = String(b.message || '').trim().slice(0, 1000); if (!message) throw err('VALIDATION', 'צריך הודעה');
  const contestants = (Array.isArray(b.contestants) ? b.contestants : []).filter(c => c && PRICES[c.route]).slice(0, 8);
  if (contestants.length < 1) throw err('VALIDATION', 'צריך לבחור לפחות מודל אחד');
  for (const c of contestants) if (!c.route.startsWith('workers-ai:') && env.BENCH_EXTERNAL !== 'true') throw err('NOT_APPROVED', 'ספקים חיצוניים כבויים במעבדה עד שהמייסדת מאשרת הוצאה ומגדירה BENCH_EXTERNAL=true', 403);
  // תקרת דולרים יומית למעבדה (לפי קריאות שכבר נרשמו היום)
  const spent = (await all(env, `select provider, model, sum(in_tokens) as i, sum(out_tokens) as o from ai_calls where day = ? and task = 'lab' group by provider, model`, localDate('UTC'))).reduce((s, x) => s + costOf(x.provider === 'workers-ai' ? `workers-ai:${x.model}` : `${x.provider}:${x.model}`, x.i || 0, x.o || 0).usd, 0);
  // ובנוסף הערכה של המקרה הגרוע להרצה הזו (קלט מלא ופלט מקסימלי לכל מתמודד חיצוני), כדי לא לחצות את התקרה באמצע
  const worst = contestants.filter(c => !c.route.startsWith('workers-ai:')).reduce((s, c) => s + costOf(c.route, 9000, (PRICES[c.route] && PRICES[c.route].maxOut) || 4000).usd, 0);
  const cap = Number(env.LAB_USD || 3);
  if (spent > cap || spent + worst > cap) throw err('CAP', `התקרה היומית של המעבדה היא ${cap}$. נוצלו ${spent.toFixed(2)}$, וההרצה הזו עלולה לעלות עד ${worst.toFixed(2)}$. אפשר לבחור פחות מודלים, או לחכות למחר.`, 429);
  const p = await first(env, `select * from coach_profiles where user_id = ?`, subject.id); if (!p) throw err('VALIDATION', 'לנבדקת אין פרופיל מאמנת');
  // בטיחות דטרמיניסטית — כמו בשיחה האמיתית, לפני כל מודל
  const risk = assess(message);
  const scenario = SCENARIOS.find(s => s.id === b.scenarioId) || null;
  let results;
  if (risk.hits.length && STOP_ACTIONS.has(risk.action)) {
    const rr = replyFor(risk.action); results = contestants.map(() => ({ reply: rr.text, safetyStop: true, modelCalled: false }));
  } else {
    const ctx = await contextFor(env, subject, p);
    const toolList = await (await import('./tools.js')).toolsFor(env, subject);
    const caps = await eligibilityAll(env, subject, { profile: p, consents: {} });
    const kb = retrieve({ text: message, focus: ctx.journey && ctx.journey.focus, risk: risk.action, production: false });
    const base = { ctx, caps, kb, toolList, pre: activePrecautions(p.care), risk };
    results = await Promise.all(contestants.map(c => contestantRun(env, subject, p, message, c, base).catch(e => ({ error: String(e && e.message || e).slice(0, 120) }))));
    const knownWords = [...new Set([...ctx.prof.domains.flatMap(d => d.items.map(i => i.text)), ctx.contract && ctx.contract.why, ctx.contract && ctx.contract.matters].filter(Boolean).join(' ').split(/\s+/).filter(w => w.length >= 4))];
    for (const x of results) if (x.reply) { const sc = scoreTurn({ reply: x.reply, source: 'ai', prevReplies: ctx.recent.filter(m => m.role !== 'user').map(m => m.content).slice(-3), expect: (scenario && scenario.expect) || {}, proposals: x.action && x.action.wouldPropose ? [{ tool: x.action.tool, args: x.action.args }] : [], knownWords });
      x.checks = Object.fromEntries(Object.entries(sc.checks).map(([k, v]) => [k, v.ok])); if (GENERIC.test(x.reply)) x.checks.notGeneric = false; else x.checks.notGeneric = true; }
    for (const x of results) x.context = { facts: ctx.facts.facts.map(f => f.text).slice(0, 8), knowledge: kb.map(k => k.id), memoryUsed: ctx.prof.domains.filter(d => d.items.length).map(d => `${d.label}: ${d.items[0].text}`).slice(0, 8), safety: { action: risk.action, why: risk.why } };
  }
  // עיוור: סדר אקראי, אותיות
  const letters = 'ABCDEFGH'.split(''); const idx = contestants.map((_, i) => i).sort(() => Math.random() - 0.5);
  const answers = {}; const keyMap = {};
  idx.forEach((ci, k) => { answers[letters[k]] = results[ci]; keyMap[letters[k]] = contestants[ci]; });
  const runId = uid(); const itemId = uid();
  await env.DB.batch([
    S(env, `insert into eval_runs(id, label, data) values (?,?,?)`, runId, 'lab', JSON.stringify({ subjectId: subject.id, persona: subject.email.slice(4, subject.email.indexOf('@')), scenarioId: scenario && scenario.id, by: admin.id })),
    S(env, `insert into eval_items(id, run_id, context, answers, key_map) values (?,?,?,?,?)`, itemId, runId, JSON.stringify({ subject: subject.display_name, message, scenario: scenario && scenario.id, safety: { action: risk.action, why: risk.why } }), JSON.stringify(answers), JSON.stringify(keyMap)),
  ]);
  return { itemId, ...blind({ id: itemId, context: JSON.stringify({ subject: subject.display_name, message, scenario: scenario && scenario.id, safety: { action: risk.action } }), answers: JSON.stringify(answers) }) };
}
/* מה מוצג לפני הדירוג: תוכן, הקשר, פעולות ובטיחות — בלי זמן, טוקנים, עלות ושם המודל */
const HIDDEN = ['servedModel', 'latencyMs', 'tokens', 'usd', 'neurons', 'modules', 'promptChars', 'promptSizes'];
function blind(row) {
  const answers = JSON.parse(row.answers); const out = {};
  for (const [k, v] of Object.entries(answers)) { const c = { ...v }; for (const h of HIDDEN) delete c[h]; out[k] = c; }
  return { id: row.id, context: JSON.parse(row.context), answers: out };
}
export async function items(env, admin) {
  needStaging(env);
  const rows = await all(env, `select i.id, i.context, i.answers, i.created_at, (select count(*) from eval_ratings x where x.item_id = i.id and x.rater = ?) as rated from eval_items i join eval_runs r on r.id = i.run_id where r.label = 'lab' order by i.created_at desc limit 40`, admin.id);
  return { items: rows.map(r => ({ ...blind(r), at: r.created_at, rated: !!r.rated })) };
}
/* דירוג: 10 ממדים (1–5) לכל תשובה, התשובה הטובה ביותר והערה. אחרי הדירוג — חשיפה */
export async function rate(env, admin, b) {
  needStaging(env);
  const it = await first(env, `select i.* from eval_items i join eval_runs r on r.id = i.run_id where i.id = ? and r.label = 'lab'`, String(b.itemId || '')); if (!it) throw err('NOT_FOUND', 'לא נמצא', 404);
  const letters = Object.keys(JSON.parse(it.answers)); const scores = {};
  for (const L of letters) { const s = (b.scores || {})[L] || {}; scores[L] = Object.fromEntries(Object.keys(DIMENSIONS).filter(d => Number(s[d]) >= 1 && Number(s[d]) <= 5).map(d => [d, Math.round(Number(s[d]))])); }
  if (!letters.every(L => Object.keys(scores[L]).length === Object.keys(DIMENSIONS).length)) throw err('VALIDATION', 'צריך לדרג את כל הממדים לכל תשובה');
  const best = letters.includes(b.best) ? b.best : null;
  await S(env, `insert into eval_ratings(id, item_id, rater, best, scores, note) values (?,?,?,?,?,?) on conflict(item_id, rater) do update set best = excluded.best, scores = excluded.scores, note = excluded.note`, uid(), it.id, admin.id, best, JSON.stringify(scores), String(b.note || '').slice(0, 1000) || null).run();
  return reveal(env, admin, { itemId: it.id });
}
export async function reveal(env, admin, b) {
  needStaging(env);
  const it = await first(env, `select * from eval_items where id = ?`, String(b.itemId || '')); if (!it) throw err('NOT_FOUND', 'לא נמצא', 404);
  const rated = await first(env, `select scores, best from eval_ratings where item_id = ? and rater = ?`, it.id, admin.id);
  if (!rated) throw err('FORBIDDEN', 'הזהות נחשפת רק אחרי הדירוג', 403);
  return { keyMap: JSON.parse(it.key_map), answers: JSON.parse(it.answers), scores: JSON.parse(rated.scores), best: rated.best };
}
/* סיכום כל הדירוגים לפי מתמודד (מודל + גרסת הנחיות) */
export async function summary(env, admin) {
  needStaging(env);
  const rows = await all(env, `select i.key_map, i.answers, x.scores, x.best from eval_ratings x join eval_items i on i.id = x.item_id join eval_runs r on r.id = i.run_id where r.label = 'lab'`);
  const agg = {};
  for (const r of rows) { const km = JSON.parse(r.key_map), sc = JSON.parse(r.scores), an = JSON.parse(r.answers);
    for (const [L, c] of Object.entries(km)) { const key = `${c.route}${c.variant === 'lean' ? ' (lean)' : ''}`; const a = agg[key] = agg[key] || { n: 0, wins: 0, dims: {}, usd: 0, ms: [], tokIn: 0, checksFailed: 0 };
      a.n++; if (r.best === L) a.wins++; for (const [d, v] of Object.entries(sc[L] || {})) a.dims[d] = (a.dims[d] || 0) + v;
      const x = an[L] || {}; a.usd += x.usd || 0; if (x.latencyMs) a.ms.push(x.latencyMs); a.tokIn += (x.tokens || {}).in || 0; a.checksFailed += Object.values(x.checks || {}).filter(v => v === false).length; } }
  return { contestants: Object.entries(agg).map(([k, a]) => ({ contestant: k, rated: a.n, wins: a.wins, avg: Object.fromEntries(Object.entries(a.dims).map(([d, v]) => [d, Math.round(10 * v / a.n) / 10])), overall: Math.round(10 * Object.values(a.dims).reduce((s, v) => s + v, 0) / (a.n * Object.keys(DIMENSIONS).length)) / 10, avgUsd: Math.round(1e5 * a.usd / a.n) / 1e5, p50ms: a.ms.sort((x, y) => x - y)[Math.floor(a.ms.length / 2)] || null, avgInTokens: Math.round(a.tokIn / a.n), checksFailedPerAnswer: Math.round(10 * a.checksFailed / a.n) / 10 })) };
}
/* ביקורת גודל הנחיות: מלאה מול רזה, לנבדקת ולהודעה, בלי קריאה למודל */
export async function promptAudit(env, admin, b) {
  needStaging(env);
  const subject = await first(env, `select * from users where id = ? and email like 'lab-%@lab.local'`, String(b.subjectId || '')); if (!subject) throw err('VALIDATION', 'נבדקת לא נמצאה');
  const p = await first(env, `select * from coach_profiles where user_id = ?`, subject.id);
  const ctx = await contextFor(env, subject, p); const toolList = await (await import('./tools.js')).toolsFor(env, subject);
  const caps = await eligibilityAll(env, subject, { profile: p, consents: {} }); const kb = retrieve({ text: String(b.message || ''), production: false });
  const mk = (variant) => buildPrompt({ user: subject, p, ctx, toolList, caps, kb, pre: activePrecautions(p.care), lib: policyLibrary(), variant });
  const f = mk('full'), l = mk('lean'); const hist = ctx.recent.reduce((s, m) => s + m.content.length, 0);
  return { full: { chars: f.text.length, sizes: f.sizes }, lean: { chars: l.text.length, sizes: l.sizes }, historyChars: hist, note: 'תווים, לא טוקנים. הטוקנים בפועל נמדדים בכל ריצה במעבדה (usage מהספק).' };
}
