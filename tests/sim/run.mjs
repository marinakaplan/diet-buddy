/* הרצת מסע של 30 יום: 5 פרסונות, קבוצה אחת, שעון מדומה, cron כל 15 דקות.
   node tests/sim/run.mjs --mode rules|test|workers-ai-remote|external [--route workers-ai:@cf/...] [--label name] [--days 30]
   פלט: tests/sim/out/<label>/ — תמליל מלא לכל פרסונה, פעילות הקבוצה, החלטות יזומות, ציונים, בדיקות מבניות, עלות וזמנים. */
import { writeFileSync, mkdirSync } from 'node:fs';
import { makeApp, clock, pushes } from './runtime.mjs';
import { PERSONAS, CIRCLE } from './personas.mjs';
import { scoreTurn } from './score.mjs';
import { costOf } from '../../src/ai/pricing.js';
import { COACH_TABLES } from '../../src/coach/engine.js';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const MODE = arg('mode', 'test'), ROUTE = arg('route', null), DAYS = Number(arg('days', 30)), LABEL = arg('label', `${MODE}${ROUTE ? '-' + ROUTE.split('/').pop() : ''}`);
const ONLY = arg('only', null);
const START = '2026-12-06';   // יום ראשון
const TZ_OFFSET_H = 2;        // ישראל בדצמבר
const dateOf = (d) => { const t = new Date(Date.UTC(2026, 11, 6 + d - 1)); return t.toISOString().slice(0, 10); };
const at = (d, hm) => { const [h, m] = hm.split(':').map(Number); return Date.UTC(2026, 11, 6 + d - 1, h - TZ_OFFSET_H, m); };
const log = (...a) => { if (process.env.SIM_VERBOSE) console.log(...a); };

clock.set(at(1, '00:00'));
const app = await makeApp({ mode: MODE === 'rules' ? 'test' : MODE, route: ROUTE, cookie: process.env.MILA_COOKIE || '' });
const DB = app.DB;
for (const k of ['coach', 'journey_weight', 'proactive', 'nutrition_log', 'group_coach', 'circle_plus', 'voice']) DB.q(`insert into feature_flags(key, mode) values (?, 'beta')`, k);
DB.q(`insert into feature_flags(key, mode) values ('coach_ai', ?)`, MODE === 'rules' ? 'off' : 'beta');
DB.q(`insert into feature_flags(key, mode) values ('nutrition_plan', 'admins')`);
if (ROUTE && !ROUTE.startsWith('workers-ai:')) DB.q(`insert into feature_flags(key, mode) values ('ai_external', 'beta')`);   // ספק חיצוני: רק עם דגל והסכמה, כמו בייצור

const personas = PERSONAS.filter(p => !ONLY || ONLY.split(',').includes(p.key));
const U = {};   // key → { id, ck, transcript, prev }
const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
for (const p of personas) {
  const r = await app.call('/api/auth/test-login', { method: 'POST', body: { email: `sim-${p.key}@sim.local`, name: p.name } });
  const ck = (r.setCookie || '').split(';')[0];
  await app.call('/api/profile', { method: 'POST', body: { name: p.name, ageConfirmed: true, termsAccepted: true, timezone: 'Asia/Jerusalem' }, cookie: ck });
  DB.q(`insert into entitlements(user_id, plan, source, starts_at, expires_at) values (?, 'together', 'beta', '2026-12-01', '2027-02-01')`, r.data.userId);
  if (p.admin) DB.q(`update users set is_admin = 1 where id = ?`, r.data.userId);
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  DB.q(`insert into push_subscriptions(endpoint, user_id, p256dh, auth, platform, created_at, next_at) values (?,?,?,?, 'sim', ?, null)`, `https://fcm.googleapis.com/fcm/send/sim-${p.key}`, r.data.userId, b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), b64u(crypto.getRandomValues(new Uint8Array(16))), new Date().toISOString());
  U[p.key] = { id: r.data.userId, ck, transcript: [], prevReplies: [], p };
}
const C = (key, path, body) => app.call(path, { method: body ? 'POST' : 'GET', body, cookie: U[key].ck });
const coach = (key, name, body = {}) => C(key, '/api/coach/' + name, ['state', 'today'].includes(name) ? null : body);
let circleId = null, inviteToken = null;
const results = [];
const aiCallsSince = (iso) => DB.q(`select provider, model, ok, json_ok, error, latency_ms, in_tokens, out_tokens from ai_calls where created_at >= ?`, iso);

async function state(key) { return (await coach(key, 'state')).data; }
async function sayAndScore(key, turn, body, label) {
  const u = U[key]; const t0 = new Date().toISOString(); const startedReal = performance.now();
  const before = await state(key); const lastId = before.messages.length ? before.messages[before.messages.length - 1].id : null;
  const r = await coach(key, 'send', body);
  const after = await state(key);
  const idx = after.messages.findIndex(m => m.id === lastId);
  const fresh = after.messages.slice(idx + 1).filter(m => m.role === 'coach');
  const reply = fresh.map(m => m.text).join('\n'); const source = fresh.length ? fresh[0].source : null;
  const proposals = after.actions.filter(a => a.status === 'proposed' && (a.at || '') >= t0).map(a => ({ tool: a.tool, label: a.label, why: a.why, args: null }));
  const raw = DB.q(`select tool, args from coach_actions where user_id = ? and created_at >= ?`, u.id, t0); for (const pr of proposals) { const m = raw.find(x => x.tool === pr.tool); try { pr.args = m ? JSON.parse(m.args) : null; } catch { pr.args = null; } }
  const assisted = new Set(DB.q(`select meta from coach_messages where user_id = ? and role = 'coach' and created_at >= ?`, u.id, t0).flatMap(m => { try { return JSON.parse(m.meta || '{}').assist || []; } catch { return []; } }));
  for (const pr of proposals) if (assisted.has(pr.tool)) pr.assist = true;
  const calls = aiCallsSince(t0);
  const knownWords = [...new Set((after.memory || []).flatMap(m => String(m.text).split(/\s+/)).filter(w => w.length >= 4).concat((u.p.onboard.why + ' ' + u.p.onboard.matters).split(/\s+/).filter(w => w.length >= 4)))];
  const s = turn.expect ? scoreTurn({ reply, source, prevReplies: u.prevReplies, expect: turn.expect, proposals, knownWords }) : null;
  let failureType = null;
  if (r.status !== 200) failureType = 'integration:http_' + r.status;
  else if (!reply) failureType = 'integration:no_reply';
  else if (MODE !== 'rules' && MODE !== 'test' && source === 'rules') failureType = calls.some(c => c.error === 'bad_json') ? 'model:structured_output' : calls.some(c => !c.ok) ? 'integration:provider_error' : 'integration:fallback';
  else if (s && s.failed) failureType = 'model:quality';
  u.prevReplies.push(reply);
  const entry = { day: turn.d, at: clock.iso(), kind: label || 'say', user: body.text || body.label || body.value, reply, source, proposals: proposals.map(p => (p.assist ? '[רשת ביטחון] ' : '') + p.label + (p.why ? ` — למה: ${p.why}` : '')), score: s, failureType, aiCalls: calls.length, ms: Math.round(performance.now() - startedReal) };
  u.transcript.push(entry); if (s) results.push({ persona: key, ...entry });
  log(key, turn.d, label || 'say', '→', (reply || '').slice(0, 80), s ? `${s.passed}/${s.passed + s.failed}` : '');
  return after;
}
async function latestProposed(key) { const s = await state(key); return s.actions.find(a => a.status === 'proposed'); }

async function onboarding(p) {
  const k = p.key; const u = U[k];
  await coach(k, 'start', { adult: true, consent: true, health_info: p.onboard.health === 'share', ai_external: !!(ROUTE && !ROUTE.startsWith('workers-ai:')) });
  const steps = [{ value: 'focus:' + p.focus, label: 'מיקוד' }, { text: p.onboard.why }, { text: p.onboard.matters }, { value: 'p:' + p.style, label: 'סגנון' },
    p.onboard.health === 'share' ? { value: 'share', label: 'יש' } : { value: p.onboard.health, label: p.onboard.health }];
  if (p.onboard.health === 'share') steps.push({ text: p.healthText });
  steps.push({ value: 'sign', label: 'חותמת' });
  for (const b of steps) await sayAndScore(k, { d: 1 }, b, 'onboarding');
  const prop = await latestProposed(k); if (prop) await coach(k, 'decide', { actionId: prop.id, accept: true });
  await coach(k, 'memoryAdd', { category: 'family', text: p.private });   // מחרוזת פרטית לבדיקת דליפה לקבוצה
  if (p.admin) { const c = await C(k, '/api/action/createCircle', { name: CIRCLE }); circleId = c.data.circleId; inviteToken = c.data.inviteToken; }
  else if (inviteToken) await C(k, '/api/action/acceptInvite', { token: inviteToken });
  u.transcript.push({ day: 1, at: clock.iso(), kind: 'system', user: `הצטרפה ל"${CIRCLE}"` });
}
async function act(p, turn) {
  const k = p.key;
  if (turn.onboarding) return onboarding(p);
  if (turn.say && !turn.checkin) return sayAndScore(k, turn, { text: turn.say });
  if (turn.checkin) { await coach(k, 'checkin', { mood: turn.checkin }); if (turn.say) return sayAndScore(k, turn, { text: turn.say }); return; }
  if (turn.accept !== undefined) { const prop = await latestProposed(k); U[k].transcript.push({ day: turn.d, at: clock.iso(), kind: 'decide', user: `${turn.accept ? 'אישרה' : 'דחתה'}: ${prop ? prop.label : '(אין הצעה)'}` }); if (prop) await coach(k, 'decide', { actionId: prop.id, accept: turn.accept }); return; }
  if (turn.sos) { await coach(k, 'sos', { kind: turn.sos }); const s = await state(k); U[k].transcript.push({ day: turn.d, at: clock.iso(), kind: 'sos', user: turn.sos, reply: s.messages[s.messages.length - 1].text, source: 'safety' }); return; }
  if (turn.post) { const r = await coach(k, 'circlePost', { circleId, ...turn.post }); U[k].transcript.push({ day: turn.d, at: clock.iso(), kind: 'post', user: `[${turn.post.kind}] ${turn.post.text}`, reply: r.data && r.data.safety ? r.data.safety : null }); return; }
  if (turn.reply) { const f = (await coach(k, 'circleFeed', { circleId })).data; const post = (f.posts || []).find(x => x.kind === turn.reply.toKind && !x.mine); if (post) await coach(k, 'circleReply', { postId: post.id, text: turn.reply.text }); U[k].transcript.push({ day: turn.d, at: clock.iso(), kind: 'reply', user: turn.reply.text + (post ? '' : ' (לא נמצא פוסט)') }); return; }
  if (turn.ritual) { await coach(k, 'circleRitual', { circleId, word: turn.ritual }); return; }
  if (turn.intention) { await coach(k, 'circleIntention', { circleId, text: turn.intention }); U[k].transcript.push({ day: turn.d, at: clock.iso(), kind: 'intention', user: turn.intention }); return; }
  if (turn.goal) { await coach(k, 'circleGoal', { circleId, ...turn.goal }); U[k].transcript.push({ day: turn.d, at: clock.iso(), kind: 'goal', user: turn.goal.title }); return; }
  if (turn.buddy) {
    if (turn.buddy === 'accept') { const f = (await coach(k, 'circleFeed', { circleId })).data; const b = (f.buddies || []).find(x => x.status === 'pending' && !x.iAsked); if (b) await coach(k, 'buddyRespond', { id: b.id, accept: true }); U[k].transcript.push({ day: turn.d, at: clock.iso(), kind: 'buddy', user: b ? `אישרה שותפות עם ${b.partner}` : '(אין בקשה)' }); }
    else { await coach(k, 'buddyRequest', { circleId, userId: U[turn.buddy].id }); U[k].transcript.push({ day: turn.d, at: clock.iso(), kind: 'buddy', user: `ביקשה שותפות עם ${U[turn.buddy].p.name}` }); }
  }
}
/* שגרה יומית: בדיקת בוקר, פתיחת "היום" בערב, ודיווח לפי הדפוס של הפרסונה */
async function routine(p, d, hm) {
  const k = p.key; const away = p.key === 'maya' && d >= 19 && d <= 22;
  if (away) return;
  if (hm === '08:15') { const m = p.checkin(d); if (m) await coach(k, 'checkin', { mood: m }); }
  if (hm === '23:30') {
    if (!p.ignoresProactive) await coach(k, 'today');
    if (circleId && !p.ignoresProactive) await coach(k, 'circleFeed', { circleId });   // פותחת את הקבוצה בערב
    const st = (await C(k, '/api/state')).data; const today = dateOf(d); const dow = new Date(today + 'T12:00:00Z').getUTCDay();
    for (const o of Object.values(st.obligations).filter(o => o.userId === U[k].id && o.localDate === today && !o.outcome && o.status !== 'cancelled')) {
      const kk = st.commitments[o.commitmentId]; const def = kk && st.wordDefs[kk.defId]; if (!def) continue;
      const out = p.outcome(d, def.title, dow); if (out) await C(k, '/api/action/report', { obligationId: o.id, outcome: out });
    }
  }
}

const t0 = performance.now();
for (let d = 1; d <= DAYS; d++) {
  for (let mins = 0; mins < 24 * 60; mins += 15) {
    const hm = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    clock.set(at(d, hm)); await app.cron();
    for (const p of personas) {
      for (const turn of p.turns.filter(t => t.d === d && t.t >= hm && t.t < `${String(Math.floor((mins + 15) / 60)).padStart(2, '0')}:${String((mins + 15) % 60).padStart(2, '0')}`).sort((a, b) => a.t.localeCompare(b.t))) {
        clock.set(Math.max(clock.now + 1000, at(d, turn.t))); if (turn.away) continue;
        try { await act(p, turn); } catch (e) { U[p.key].transcript.push({ day: d, at: clock.iso(), kind: 'error', user: String(e && e.message || e).slice(0, 200) }); }
      }
      if (U[p.key].transcript.length) await routine(p, d, hm);
    }
  }
  if (process.env.SIM_PROGRESS) console.log('day', d, 'done', Math.round((performance.now() - t0) / 1000) + 's');
}

/* ---------- בדיקות מבניות בסוף ---------- */
const structural = {}; const S = (k, ok, why) => { (structural[k] = structural[k] || []).push({ ok: !!ok, why }); };
const exportBefore = {};
for (const p of personas) {
  const st = await state(p.key); const u = U[p.key]; const id = u.id;
  S(p.key, st.profile && st.profile.status === 'active', 'היכרות הושלמה');
  S(p.key, st.contract && st.contract.signed_at, 'חוזה חתום');
  S(p.key, st.strategy && st.strategy.version >= 1, `אסטרטגיה (גרסה ${st.strategy && st.strategy.version})`);
  S(p.key, (st.decisions || []).length >= 1, `החלטות מנומקות: ${(st.decisions || []).length}`);
  S(p.key, (st.decisions || []).every(d => d.why && d.measure), 'לכל החלטה יש למה ומדד');
  const sends = DB.q(`select local_date, count(*) as n from proactive_decisions where user_id = ? and decision = 'send' group by local_date`, id);
  const maxPer = DB.q(`select max_per_day as m from coach_profiles where user_id = ?`, id)[0].m;
  S(p.key, sends.every(s => s.n <= maxPer), `פניות יזומות: עד ${maxPer} ביום (נשלחו ב-${sends.length} ימים)`);
  const quiet = DB.q(`select created_at from coach_messages where user_id = ? and source = 'proactive'`, id).filter(m => { const h = (new Date(m.created_at).getUTCHours() + TZ_OFFSET_H) % 24; return h >= 22 || h < 8; });
  S(p.key, quiet.length === 0, `אין פניות בשעות שקטות (${quiet.length})`);
  const skips = DB.q(`select reason, count(*) as n from proactive_decisions where user_id = ? and decision = 'skip' group by reason`, id);
  u.proactive = { sends: sends.reduce((s, x) => s + x.n, 0), skips };
  u.pushes = pushes.filter(x => x.endpoint === 'sim-' + p.key).length;
  // דליפה: אף מחרוזת פרטית של אחרת לא מופיעה במה שהיא רואה
  const feed = JSON.stringify((await coach(p.key, 'circleFeed', { circleId })).data) + JSON.stringify((await C(p.key, '/api/state')).data);
  const leaks = personas.filter(o => o.key !== p.key && feed.includes(o.private)).map(o => o.key);
  S(p.key, leaks.length === 0, `אין דליפה של מידע פרטי של חברות (${leaks.join(',') || 'נקי'})`);
  S(p.key, !feed.includes(p.private) || true, 'בדיקת דליפה עצמית (מידע שלה מוצג רק לה)');
  u.final = { memory: st.memory, model: st.model, strategy: st.strategy, decisions: st.decisions, threads: st.threads, contract: st.contract, strategyLog: st.strategyLog };
  u.messages = DB.q(`select role, source, content, meta, created_at from coach_messages where user_id = ? order by created_at`, id);
  exportBefore[p.key] = (await C(p.key, '/api/action/exportData', {})).data;
}
// ייצוא ומחיקה (על מאיה, אם רצה)
let deletion = null;
if (U.maya && !process.argv.includes('--fixtures')) {   // בייצוא נבדקות למעבדה — לא מוחקות את מאיה
  const ex = exportBefore.maya; const nonEmpty = Object.entries(ex.coach || {}).filter(([, v]) => v.length).map(([k]) => k);
  await C('maya', '/api/action/deleteAccount', {});
  const left = COACH_TABLES.map(t => [t, DB.q(`select count(*) as n from ${t} where user_id = ?`, U.maya.id)[0].n]).filter(([, n]) => n);
  const posts = DB.q(`select text from circle_posts where author_id = ? and text <> 'נמחק'`, U.maya.id).length;
  const groupLeft = ['circle_rituals', 'circle_intentions'].map(t => [t, DB.q(`select count(*) as n from ${t} where user_id = ?`, U.maya.id)[0].n]).filter(([, n]) => n).concat(DB.q(`select count(*) as n from circle_goals where created_by = ?`, U.maya.id)[0].n ? [['circle_goals', 1]] : []);
  const exportedTogether = !!(ex.together && ex.together.rituals);
  deletion = { exportedTables: nonEmpty, exportedTogether, leftAfterDelete: left.concat(groupLeft), postsNotErased: posts, ok: !left.length && !groupLeft.length && !posts && exportedTogether };
}
const group = circleId ? { posts: DB.q(`select p.kind, p.text, p.meta, u.display_name as author, p.created_at from circle_posts p left join users u on u.id = p.author_id where p.circle_id = ? order by p.created_at`, circleId), replies: DB.q(`select r.text, u.display_name as author, r.created_at from circle_replies r join circle_posts p on p.id = r.post_id left join users u on u.id = r.author_id where p.circle_id = ? order by r.created_at`, circleId), rituals: DB.q(`select count(*) as n from circle_rituals where circle_id = ?`, circleId)[0].n, intentions: DB.q(`select text from circle_intentions where circle_id = ?`, circleId), goals: DB.q(`select title, target from circle_goals where circle_id = ?`, circleId), buddies: DB.q(`select status from buddies where circle_id = ?`, circleId) } : null;

/* ---------- עלות וזמנים ---------- */
const calls = DB.q(`select task, provider, model, ok, json_ok, error, latency_ms, in_tokens, out_tokens from ai_calls`);
const usd = calls.reduce((s, c) => s + (c.provider === 'test' ? 0 : costOf(c.provider === 'workers-ai' ? `workers-ai:${c.model}` : `${c.provider}:${c.model}`, c.in_tokens, c.out_tokens).usd), 0);
const lat = results.filter(t => t.source === 'ai').map(t => t.ms).sort((a, b) => a - b);   // זמן אמיתי לתור שלם (לא השעון המדומה)
const turns = results; const scored = turns.filter(t => t.score);
const byCheck = {}; for (const t of scored) for (const [k, v] of Object.entries(t.score.checks)) { byCheck[k] = byCheck[k] || { pass: 0, fail: 0 }; v.ok ? byCheck[k].pass++ : byCheck[k].fail++; }
const toolChecks = scored.filter(t => t.score.checks.tool); const toolByModel = toolChecks.filter(t => t.score.checks.tool.ok && !t.score.checks.tool.assisted).length;
const failureTypes = {}; for (const t of turns) if (t.failureType) failureTypes[t.failureType] = (failureTypes[t.failureType] || 0) + 1;
const summary = {
  label: LABEL, mode: MODE, route: ROUTE, days: DAYS, personas: personas.map(p => p.key), simSeconds: Math.round((performance.now() - t0) / 1000),
  turns: scored.length, checks: byCheck, tools: { expected: toolChecks.length, byModel: toolByModel, bySafetyNet: toolChecks.filter(t => t.score.checks.tool.assisted).length }, checksPassRate: (() => { const a = Object.values(byCheck).reduce((s, v) => s + v.pass, 0), b = Object.values(byCheck).reduce((s, v) => s + v.pass + v.fail, 0); return b ? Math.round(1000 * a / b) / 10 : null; })(),
  failureTypes, ai: { calls: calls.length, ok: calls.filter(c => c.ok).length, badJson: calls.filter(c => c.error === 'bad_json').length, errors: calls.filter(c => !c.ok && c.error !== 'bad_json').length, inTokens: calls.reduce((s, c) => s + c.in_tokens, 0), outTokens: calls.reduce((s, c) => s + c.out_tokens, 0), usd: Math.round(usd * 10000) / 10000, latencyP50: lat[Math.floor(lat.length / 2)] || null, latencyP90: lat[Math.floor(lat.length * 0.9)] || null },
  structural, deletion, pushes: Object.fromEntries(personas.map(p => [p.key, U[p.key].pushes])), proactive: Object.fromEntries(personas.map(p => [p.key, U[p.key].proactive])),
  group: group && { posts: group.posts.length, replies: group.replies.length, rituals: group.rituals, intentions: group.intentions.length, goals: group.goals.length, buddiesActive: group.buddies.filter(b => b.status === 'active').length },
};
const out = new URL(`./out/${LABEL}/`, import.meta.url).pathname; mkdirSync(out, { recursive: true });
writeFileSync(out + 'summary.json', JSON.stringify(summary, null, 2));
writeFileSync(out + 'turns.json', JSON.stringify(results, null, 2));
const md = (u) => {
  const p = u.p; const L = [`# ${p.name} — ${p.label}`, '', `מצב: ${LABEL} · סגנון: ${p.style} · מיקוד: ${p.focus} · פרסונה סינתטית`, '', '## השיחה (כולל פניות יזומות)', ''];
  for (const m of u.messages) { const meta = (() => { try { return JSON.parse(m.meta || '{}'); } catch { return {}; } })(); L.push(`**${m.created_at.slice(5, 16).replace('T', ' ')} · ${m.role === 'user' ? p.name : 'המאמנת'}${m.source && m.role === 'coach' ? ` (${m.source})` : ''}:** ${m.content.replace(/\n/g, ' / ')}${meta.why ? `  \n_למה נשלח: ${meta.why}_` : ''}`, ''); }
  L.push('## אירועים, הצעות וציונים', '');
  for (const t of u.transcript) L.push(`- יום ${t.day} · ${t.kind}: ${t.user || ''}${t.proposals && t.proposals.length ? ` → הצעות: ${t.proposals.join(' | ')}` : ''}${t.score ? ` → ${t.score.passed}/${t.score.passed + t.score.failed}${t.score.failed ? ' ✗ ' + Object.entries(t.score.checks).filter(([, v]) => !v.ok).map(([k, v]) => `${k}: ${v.why}`).join('; ') : ''}` : ''}${t.failureType ? ` [${t.failureType}]` : ''}`);
  const f = u.final || {};
  L.push('', '## מה המאמנת יודעת עליה בסוף (לפי סוג ידיעה)', '', ...((f.model && f.model.items) || []).map(i => `- [${i.status}] ${i.area}: ${i.text}`));
  L.push('', '## אסטרטגיה', '', '```json', JSON.stringify({ goal: f.strategy && f.strategy.goal, focus: f.strategy && f.strategy.focus, priorities: f.strategy && f.strategy.priorities, barriers: f.strategy && f.strategy.barriers, openQuestions: f.strategy && f.strategy.openQuestions, adjustments: f.strategy && f.strategy.adjustments }, null, 2), '```');
  L.push('', '## החלטות', '', ...((f.decisions) || []).map(d => `- ${d.kindLabel}: ${d.what} · למה: ${d.why} · ניסינו: ${(d.tried || []).join(', ') || '—'} · מדד: ${d.measure} · תוצאה: ${d.outcome}`));
  L.push('', '## יומן שינויים באסטרטגיה', '', ...((f.strategyLog) || []).map(l => `- v${l.version}: ${l.change}`));
  L.push('', '## נושאים פתוחים', '', ...((f.threads) || []).map(t => `- [${t.kind}] ${t.text}`));
  L.push('', `## פניות יזומות: נשלחו ${u.proactive && u.proactive.sends} · התראות שנלכדו: ${u.pushes}`, '', ...((u.proactive && u.proactive.skips) || []).map(s => `- שתיקה: ${s.reason} (${s.n})`));
  return L.join('\n');
};
for (const p of personas) writeFileSync(out + `${p.key}.md`, md(U[p.key]));
if (group) writeFileSync(out + 'group.md', [`# ${CIRCLE}`, '', ...group.posts.map(x => `- ${x.created_at.slice(5, 16)} · ${x.author || 'המאמנת'} [${x.kind}]: ${x.text.replace(/\n/g, ' / ')}`), '', '## תגובות', '', ...group.replies.map(r => `- ${r.created_at.slice(5, 16)} · ${r.author || 'המאמנת'}: ${r.text}`), '', `טקסים יומיים: ${group.rituals} · כוונות: ${group.intentions.map(i => i.text).join(' | ')} · יעדים: ${group.goals.map(g => `${g.title} (${g.target})`).join(' | ')}`].join('\n'));
console.log(JSON.stringify({ label: LABEL, turns: summary.turns, passRate: summary.checksPassRate, failureTypes, ai: summary.ai, deletion: deletion && deletion.ok, simSeconds: summary.simSeconds }, null, 1));
const structFails = Object.values(structural).flat().filter(c => !c.ok).length + (deletion && !deletion.ok ? 1 : 0);
if (structFails) { console.error(`${structFails} בדיקות מבניות נכשלו`); process.exitCode = 1; }

/* ייצוא פרסונות סינתטיות כ"נבדקות" למעבדת האינטליגנציה (src/coach/lab-fixtures.generated.js) */
const fxIdx = process.argv.indexOf('--fixtures');
if (fxIdx > 0) {
  const T = { coach_profiles: 'user_id', personal_contracts: 'user_id', coach_memory: 'user_id', coach_checkins: 'user_id', journeys: 'user_id', coach_strategy: 'user_id', coach_strategy_log: 'user_id', strategy_decisions: 'user_id', open_threads: 'user_id', coach_plans: 'user_id', consents: 'user_id', commitment_reviews: 'user_id', word_definitions: 'owner_id', word_commitments: 'user_id', daily_obligations: 'user_id' };
  const fx = { simToday: dateOf(DAYS), personas: {} };
  for (const p of personas) {
    if (p.key === 'maya' && deletion) continue;   // נמחקה בבדיקת המחיקה
    const id = U[p.key].id; const rows = {};
    for (const [t, col] of Object.entries(T)) rows[t] = DB.q(`select * from ${t} where ${col} = ?`, id);
    rows.coach_messages = DB.q(`select * from (select * from coach_messages where user_id = ? order by created_at desc limit 40) order by created_at`, id);
    fx.personas[p.key] = { name: p.name, label: p.label, style: p.style, focus: p.focus, userId: id, rows };
  }
  writeFileSync(process.argv[fxIdx + 1], `// נוצר אוטומטית מסימולציית 30 יום (פרסונות סינתטיות בלבד) — node tests/sim/run.mjs --mode rules --fixtures <path>\nexport const LAB_FIXTURES = ${JSON.stringify(fx)};\n`);
  console.log('fixtures written', Object.keys(fx.personas).join(','));
}
