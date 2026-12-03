/* מילה — Cloudflare Worker: נתיבי API + נכסים סטטיים.
   כל /api/* עובר כאן; כל השאר מוגש מ-public/ (Static Assets, SPA). */
import * as foods from './foods/foods.js';
import { AppError, json, localDate, nowISO } from './util.js';
import * as auth from './auth.js';
import * as game from './game.js';
import { myState } from './state.js';
import { serveStatic } from './static.js';
import { adminStats, track } from './admin.js';
import * as push from './push.js';
import * as coach from './coach/engine.js';
import { features, setFlag, grantBeta } from './flags.js';
import * as circle from './coach/circle.js';
import * as nutrition from './coach/nutrition.js';
import * as retention from './coach/retention.js';
import * as voice from './coach/voice.js';
import * as review from './coach/review.js';
import * as lab from './coach/lab.js';
import * as connected from './coach/connected.js';
import * as companion from './coach/companion.js';
import * as breakdown from './coach/breakdown.js';
import * as weekplan from './coach/weekplan.js';
import * as pantry from './coach/pantry.js';
import { redact } from './ai/providers.js';
import { eligibilityAll, CAPABILITIES, REASON } from './coach/capabilities.js';
import { complete } from './ai/gateway.js';
import { PRICES } from './ai/pricing.js';

const ACTIONS = {
  createPersonalWord: game.createPersonalWord, shareToCircle: game.shareToCircle, proposeGroupWord: game.proposeGroupWord, adoptGroupWord: game.adoptGroupWord, cancelProposal: game.cancelProposal,
  endCommitment: game.endCommitment, updateRoutine: game.updateRoutine, report: game.report, correct: game.correct,
  createCircle: game.createCircle, updateCircle: game.updateCircle, createInvite: game.createInvite, inviteFriends: game.inviteFriends, revokeCircleInvites: game.revokeCircleInvites,
  previewInvite: game.previewInvite, acceptInvite: game.acceptInvite, leaveCircle: game.leaveCircle, removeMember: game.removeMember, setMemberRole: game.setMemberRole, deleteCircle: game.deleteCircle, overtake: game.overtake,
  encourage: game.encourage, sendEncouragement: game.sendEncouragement, poke: game.poke, block: game.block, unblock: game.unblock, reportAbuse: game.reportAbuse,
  markNotificationsRead: game.markNotificationsRead, markSummarySeen: game.markSummarySeen, updateSettings: game.updateSettings, rename: game.rename, setBirthDate: game.setBirthDate,
  deleteAccount: game.deleteAccount, exportData: game.exportData,
};
/* המאמנת: כל פעולה בודקת בעצמה שהיכולת פתוחה למשתמשת (flags.can) */
const COACH = {
  start: coach.start, send: coach.send, checkin: coach.checkin, sos: coach.sos, prefs: coach.prefs, decide: coach.decide,
  memoryEdit: coach.memoryEdit, memoryConfirm: coach.memoryConfirm, memoryDelete: coach.memoryDelete, memoryAdd: coach.memoryAdd, forgetAll: coach.forgetAll,
  contract: coach.contract, consent: coach.consent, strategy: coach.strategy, planAdd: coach.planAdd, planDelete: coach.planDelete,
  journeyStart: coach.journeyStart, journeyLeave: coach.journeyLeave, mealAdd: coach.mealAdd, mealDelete: coach.mealDelete,
  weightIn: coach.weightIn, weightUpdate: coach.weightUpdate,
  lifeLog: connected.lifeLog, lifeEdit: connected.lifeEdit, timeline: connected.lifeTimeline, victories: connected.victoryList, victoryAdd: connected.victoryAdd, victoryShare: connected.victoryShare,
  mealFeel: connected.mealFeel, homePrefs: connected.homePrefsSet, weightPrefs: connected.weightPrefs, weightEntry: connected.weightEntry, weightTrend: connected.weightTrend,
  week: (env, user, b) => (b && b.build ? weekplan.build(env, user, b) : weekplan.view(env, user)), weekAct: weekplan.act, shopMark: weekplan.shopMark,
  foodSearch: foods.search, foodGet: foods.get, foodBarcode: foods.barcode, foodCalc: foods.calc, foodCredits: foods.credits,
  pantry: pantry.view, pantryParse: pantry.parse, pantrySave: pantry.save, pantryAct: pantry.act, pantryPrefs: pantry.setPrefs,
  mealBreakdown: breakdown.mealBreakdown, mealItems: breakdown.mealItems, mealAmount: breakdown.mealAmount, caloriesPref: breakdown.caloriesPref,
  food: (env, user, b) => companion.view(env, user, { refresh: !!(b && b.refresh) }), foodAct: companion.act,
  insights: connected.insightsView, monthly: connected.monthly, lessonSeen: connected.lessonSeen,
  weekly: coach.weeklyReview, circleSummary: coach.circleSummary,
  savedList: nutrition.savedList, savedAdd: nutrition.savedAdd, savedUse: nutrition.savedUse, savedDelete: nutrition.savedDelete,
  mealPhoto: nutrition.mealPhoto, mealFromItems: nutrition.mealFromItems, plan: nutrition.plan, plans: nutrition.plans,
  metricAdd: nutrition.metricAdd, metrics: nutrition.metrics, metricDelete: nutrition.metricDelete,
  circleFeed: circle.feed, circlePost: circle.createPost, circleReply: circle.reply, circleRsvp: circle.rsvp, circleDelete: circle.deletePost, circleJoin: circle.joinSuggestion,
  transcribe: voice.transcribe, voicePrefs: voice.voicePrefs,
  hypothesis: coach.hypothesis, decisionOutcome: coach.decisionOutcome, threadResolve: coach.threadResolve,
  circleRitual: circle.ritual, circleIntention: circle.intention, circleGoal: circle.goalSet, circleTogether: circle.together,
  buddyRequest: circle.buddyRequest, buddyRespond: circle.buddyRespond, buddyEnd: circle.buddyEnd, pairPropose: circle.pairPropose, pairRespond: circle.pairRespond,
};

/* מונה שורות D1 לכל בקשה (שורות שנקראו/נכתבו). מוחזר בכותרות x-d1-read / x-d1-write,
   כדי למדוד עלות אמיתית מול המכסה החינמית (5M קריאות, 100K כתיבות ליום). */
function countingDB(db, c) {
  const add = (m) => { if (m) { c.read += m.rows_read || 0; c.write += m.rows_written || 0; } };
  const wrap = (st) => ({
    bind: (...a) => wrap(st.bind(...a)),
    all: async () => { const r = await st.all(); add(r.meta); return r; },
    run: async () => { const r = await st.run(); add(r.meta); return r; },
    first: async (col) => { const r = await st.all(); add(r.meta); const row = (r.results || [])[0]; return row === undefined ? null : col ? row[col] : row; },
    raw: (...a) => st.raw(...a),
    _st: st,
  });
  return {
    prepare: (sql) => wrap(db.prepare(sql)),
    batch: async (stmts) => { const r = await db.batch(stmts.map(x => x._st || x)); r.forEach(x => add(x.meta)); return r; },
    exec: (sql) => db.exec(sql),
  };
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(req) : serveStatic(req);
    const c = { read: 0, write: 0 };
    env = { ...env, DB: countingDB(env.DB, c) };
    const res = await this.api(req, env, ctx, url);
    const h = new Headers(res.headers); h.set('x-d1-read', String(c.read)); h.set('x-d1-write', String(c.write));
    return new Response(res.body, { status: res.status, headers: h });
  },
  /* Cron (כל 5 דקות): סגירת ימים שלא דווחו אצל כולן, תזכורות דיווח, ופעם ביום ניקוי נתונים ישנים */
  async scheduled(event, env, ctx) {
    const at = new Date(event.scheduledTime || Date.now());
    env = { ...env };   // מטמון לכל ריצה (דגלים וכו׳) לא נשמר בין ריצות
    ctx.waitUntil((async () => {
      try { const r = await game.settleAll(env); if (r.closed) console.log('settled', r.closed); } catch (e) { console.error('settle', e.message); }
      try { const r = await push.runReminders(env); if (r.due) console.log('reminders', JSON.stringify(r)); } catch (e) { console.error('reminders', e.message); }
      try { const r = await coach.runProactive(env, at); if (r.sent) console.log('coach proactive', JSON.stringify(r)); } catch (e) { console.error('coach proactive', e.message); }
      if (at.getUTCHours() === 1 && at.getUTCMinutes() < 5) { try { await game.cleanup(env); } catch (e) { console.error('cleanup', e.message); } try { const r = await retention.run(env); console.log('retention', JSON.stringify(r)); } catch (e) { console.error('retention', e.message); } }
    })());
  },
  async api(req, env, ctx, url) {
    try {
      return await handleApi(req, env, ctx, url);
    } catch (e) {
      if (e instanceof AppError) return json({ error: e.code, hint: e.hint, ...e.extra }, e.status);
      const msg = String(e && e.message || e);
      console.error('API error', url.pathname, redact(String(msg)).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]').slice(0, 300));   // בלי מפתחות ובלי כתובות מייל בלוגים
      if (/limit|quota|exceeded|too many/i.test(msg)) return json({ error: 'QUOTA', hint: 'יש עומס כרגע. נסי שוב קצת יותר מאוחר.' }, 503);   // למשתמשת לא מספרים על מכסות ושרתים
      return json({ error: 'INTERNAL', hint: 'משהו השתבש בשרת. נסי שוב בעוד רגע.', ...(env.APP_ENV === 'staging' ? { detail: msg.slice(0, 300) } : {}) }, 500);
    }
  },
};

/* ---------- הגבלת קצב ----------
   הכתיבה ל-D1 מוגבלת ל-100K שורות ביום בחשבון החינמי, ונתיבים פתוחים (בלי חשבון) כותבים שורות.
   1. לכל כתובת IP / משתמשת: Rate Limiting של Cloudflare אם הוגדר ב-wrangler.toml (בלי כתיבות למסד), ואחרת מונה בזיכרון.
   2. תקרה יומית לכתיבות אנונימיות לכל מופע של ה-Worker. */
const mem = new Map();
async function limited(env, binding, key, max) {
  const rl = env[binding];
  if (rl && typeof rl.limit === 'function') { try { return !(await rl.limit({ key })).success; } catch (e) { /* נופלים למונה בזיכרון */ } }
  const now = Date.now(); const k = binding + '|' + key; const e = mem.get(k);
  if (!e || now - e.t > 60000) { if (mem.size > 5000) mem.clear(); mem.set(k, { t: now, n: 1 }); return false; }
  return ++e.n > max;
}
const anon = { day: '', n: 0 };
const ANON_DAILY = 4000;
function anonBudget() { const d = new Date().toISOString().slice(0, 10); if (anon.day !== d) { anon.day = d; anon.n = 0; } return ++anon.n <= ANON_DAILY; }
const tooMany = () => json({ error: 'RATE_LIMITED', hint: 'יותר מדי בקשות. נסי שוב בעוד דקה.' }, 429, { 'retry-after': '60' });

async function handleApi(req, env, ctx, url) {
  const path = url.pathname.replace(/^\/api\//, '');
  // CSRF: פעולות משנות רק מאותו מקור
  if (req.method === 'POST') {
    const origin = req.headers.get('origin');
    if (origin && origin !== url.origin) return json({ error: 'FORBIDDEN', hint: 'מקור לא מורשה' }, 403);
  }
  if (path === 'health') return json({ ok: true, env: env.APP_ENV, now: nowISO() });
  if (path === 'auth/google' && req.method === 'GET') return auth.googleStart(req, env, !(await limited(env, 'RL_PUBLIC', 'gstart|' + (req.headers.get('cf-connecting-ip') || ''), 30)) && anonBudget());
  if (path === 'auth/google/callback' && req.method === 'GET') return auth.googleCallback(req, env);
  if (path === 'auth/logout' && req.method === 'POST') return auth.logout(req, env);
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  if (path === 'auth/test-login' && req.method === 'POST') { if (await limited(env, 'RL_PUBLIC', 'login|' + ip, 60)) return tooMany(); return auth.testLogin(req, env); }
  if (path === 'track' && req.method === 'POST') { if (await limited(env, 'RL_PUBLIC', 'track|' + ip, 30) || !anonBudget()) return json({ ok: false }); return json(await track(env, await body(req))); }
  if (path === 'invite/open' && req.method === 'POST') { if (await limited(env, 'RL_PUBLIC', 'open|' + ip, 30) || !anonBudget()) return json({ ok: false }); return json(await game.trackInviteOpen(env, await body(req))); }
  if (path === 'invite/peek' && req.method === 'GET') { if (await limited(env, 'RL_PUBLIC', 'peek|' + ip, 30)) return json({ ok: false, busy: true }); return json(await game.peekInvite(env, url.searchParams.get('token'))); }
  if (path === 'push/key' && req.method === 'GET') return json(await push.publicKey(env));
  if (path === 'auth/config') return json({ google: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET), testLogin: env.ALLOW_TEST_LOGIN === 'true', env: env.APP_ENV });

  const user = await auth.currentUser(req, env);
  if (path === 'me') return json({ canReview: user && user.status === 'active' ? await review.canReview(env, user).catch(() => false) : false, user: user ? publicMe(user) : null, features: user && user.status === 'active' ? await features(env, user) : {}, config: { google: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET), env: env.APP_ENV } });
  if (!user) return json({ error: 'AUTH_REQUIRED', hint: 'צריך להתחבר' }, 401);

  if (path === 'profile' && req.method === 'POST') { await auth.completeProfile(user, await body(req), env); return json({ ok: true }); }
  if (user.status !== 'active') return json({ error: 'PROFILE_REQUIRED', hint: 'צריך להשלים הרשמה' }, 403);

  /* ריענון קל: חותמת שמשתנה כשיש משהו חדש (עדכון, אירוע בקבוצה, שינוי בחברות). ~1 שורה לקבוצה. */
  if (path === 'ping' && req.method === 'GET') return json({ v: await pingStamp(env, user) });
  if (path === 'admin/stats' && req.method === 'GET') {
    if (!user.is_admin) return json({ error: 'FORBIDDEN', hint: 'רק מנהלת המערכת' }, 403);
    return json(await adminStats(env, url.searchParams.get('days')));
  }
  if (path === 'admin/coach' && req.method === 'GET') { if (!user.is_admin) return json({ error: 'FORBIDDEN', hint: 'רק מנהלת המערכת' }, 403); return json(await coach.adminCoach(env)); }
  if ((path === 'admin/flag' || path === 'admin/beta') && req.method === 'POST') {
    if (!user.is_admin) return json({ error: 'FORBIDDEN', hint: 'רק מנהלת המערכת' }, 403);
    return json(path === 'admin/flag' ? await setFlag(env, user, await body(req)) : await grantBeta(env, user, await body(req)));
  }
  // מעבדת האינטליגנציה: מנהלת בלבד, סביבת בדיקות בלבד, נבדקות סינתטיות בלבד
  if (path.startsWith('admin/lab/')) {
    if (!user.is_admin) return json({ error: 'FORBIDDEN', hint: 'רק מנהלת המערכת' }, 403);
    const fn = path.slice('admin/lab/'.length);
    if (req.method === 'GET' && fn === 'subjects') return json(await lab.subjects(env));
    if (req.method === 'GET' && fn === 'items') return json(await lab.items(env, user));
    if (req.method === 'GET' && fn === 'summary') return json(await lab.summary(env, user));
    if (req.method === 'POST' && ['seed', 'run', 'rate', 'reveal', 'audit'].includes(fn)) { const bd = await body(req); return json(await ({ seed: lab.seed, run: lab.run, rate: lab.rate, reveal: lab.reveal, audit: lab.promptAudit })[fn](env, user, bd)); }
    return json({ error: 'NOT_FOUND' }, 404);
  }
  // מרכז הסקירה המקצועית: סוקרות מוסמכות (ומנהלת לצפייה בלבד). אין כאן נתונים של משתמשות אמיתיות.
  if (path === 'review/list' && req.method === 'GET') return json(await review.list(env, user));
  if ((path === 'review/item' || path === 'review/decide') && req.method === 'POST') { const bd = await body(req); return json(path === 'review/item' ? await review.item(env, user, bd) : await review.decide(env, user, bd)); }
  if ((path === 'admin/reviewerAdd' || path === 'admin/reviewerRemove' || path === 'admin/capabilityCheck') && req.method === 'POST') {
    if (!user.is_admin) return json({ error: 'FORBIDDEN', hint: 'רק מנהלת המערכת' }, 403);
    const bd = await body(req);
    if (path === 'admin/reviewerAdd') return json(await review.addReviewer(env, user, bd));
    if (path === 'admin/reviewerRemove') return json(await review.removeReviewer(env, user, bd));
    return json(await capabilityCheck(env, bd));
  }
  if (path === 'admin/control' && req.method === 'GET') { if (!user.is_admin) return json({ error: 'FORBIDDEN', hint: 'רק מנהלת המערכת' }, 403); return json(await coach.controlCenter(env)); }
  if (path === 'admin/evalItems' && req.method === 'GET') { if (!user.is_admin) return json({ error: 'FORBIDDEN', hint: 'רק מנהלת המערכת' }, 403); return json(await evalItems(env, user)); }
  if ((path === 'admin/providers' || path === 'admin/routesRollback' || path === 'admin/evalIngest' || path === 'admin/evalRate') && req.method === 'POST') {
    if (!user.is_admin) return json({ error: 'FORBIDDEN', hint: 'רק מנהלת המערכת' }, 403);
    const bd = await body(req);
    if (path === 'admin/providers') return json(await setDisabledProviders(env, user, bd));
    if (path === 'admin/routesRollback') return json(await routesRollback(env, user, bd));
    if (path === 'admin/evalIngest') return json(await evalIngest(env, bd));
    return json(await evalRate(env, user, bd));
  }
  if ((path === 'admin/routes' || path === 'admin/kbReview' || path === 'admin/metricsClear' || path === 'admin/runProactive' || path === 'admin/ai-run' || path === 'admin/retention') && req.method === 'POST') {
    if (!user.is_admin) return json({ error: 'FORBIDDEN', hint: 'רק מנהלת המערכת' }, 403);
    const bd = await body(req);
    if (path === 'admin/routes') return json(await setRoutes(env, user, bd));
    if (path === 'admin/kbReview') return json(await kbReview(env, user, bd));
    if (path === 'admin/metricsClear') return json(await nutrition.clearMetrics(env, user, bd));
    if (path === 'admin/retention') return json(await retention.run(env));
    // הרצה ידנית (בדיקות בלבד): לא בייצור
    if (env.APP_ENV === 'production') return json({ error: 'FORBIDDEN', hint: 'רק בסביבת הבדיקות' }, 403);
    if (path === 'admin/runProactive') return json(await coach.runProactive({ ...env }, bd.now ? new Date(bd.now) : new Date(), { onlyUser: bd.userId || null }));
    return json(await benchRun(env, bd));
  }
  if (path === 'coach/state' && req.method === 'GET') return json(await coach.coachState(env, user));
  if (path === 'coach/today' && req.method === 'GET') return json(await coach.today(env, user));
  if (req.method === 'POST' && await limited(env, 'RL_USER', user.id, 120)) return tooMany();
  if (path === 'push/subscribe' && req.method === 'POST') return json(await push.subscribe(env, user, await body(req)));
  if (path === 'push/unsubscribe' && req.method === 'POST') return json(await push.unsubscribe(env, user, await body(req)));
  if (path === 'push/status' && req.method === 'POST') return json(await push.status(env, user, (await body(req)).endpoint));
  if (path === 'push/test' && req.method === 'POST') return json(await push.test(env, user, await body(req)));
  if (path === 'state' && req.method === 'GET') {
    const state = await myState(env, user);
    ctx.waitUntil(touch(env, user));
    return json(state);
  }
  if (path.startsWith('coach/') && req.method === 'POST') {
    const fn = COACH[path.slice('coach/'.length)];
    if (!fn) return json({ error: 'NOT_FOUND', hint: 'פעולה לא מוכרת' }, 404);
    const result = await fn(env, user, await body(req));
    if (env.__notified && env.__notified.size) ctx.waitUntil(push.social(env, [...env.__notified].filter(id => id !== user.id)).catch(e => console.warn('social push', e.message)));
    return json(result === undefined ? { ok: true } : result);
  }
  if (path.startsWith('action/') && req.method === 'POST') {
    const name = path.slice('action/'.length);
    const fn = ACTIONS[name];
    if (!fn) return json({ error: 'NOT_FOUND', hint: 'פעולה לא מוכרת' }, 404);
    const result = await fn(env, user, await body(req));
    // התראות לטלפון: לחברות שקיבלו עדכון בפעולה הזו; ושינוי שעת תזכורת מעדכן את התזמון
    if (env.__notified && env.__notified.size) ctx.waitUntil(push.social(env, [...env.__notified].filter(id => id !== user.id)).catch(e => console.warn('social push', e.message)));
    if (name === 'updateSettings') ctx.waitUntil(push.reschedule(env, user.id).catch(() => {}));
    return json(result === undefined ? { ok: true } : result);
  }
  return json({ error: 'NOT_FOUND' }, 404);
}

const publicMe = (u) => ({ id: u.id, name: u.status === 'pending' ? auth.repairName(u.display_name) : u.display_name, email: u.email, status: u.status, timezone: u.timezone, color: u.color, isAdmin: !!u.is_admin });
async function body(req) { try { return await req.json(); } catch { return {}; } }
/* "נראתה לאחרונה" + משתמשת פעילה ביום: כתיבה רק כשעברו 10 דקות, ושורה אחת ליום בטבלת user_days */
async function touch(env, user) {
  try {
    const now = new Date(); const cutoff = new Date(now - 10 * 60000).toISOString();
    if (user.last_seen_at && user.last_seen_at > cutoff) return;
    await env.DB.batch([
      env.DB.prepare(`update users set last_seen_at = ? where id = ?`).bind(now.toISOString(), user.id),
      env.DB.prepare(`insert or ignore into user_days(day, user_id) values (?, ?)`).bind(localDate('Asia/Jerusalem'), user.id),
    ]);
  } catch (e) { /* ניטור בלבד */ }
}
async function pingStamp(env, user) {
  const cids = (await env.DB.prepare(`select circle_id from circle_memberships where user_id = ? and left_at is null`).bind(user.id).all()).results.map(r => r.circle_id);
  const parts = [`select 'n' as k, created_at as t from (select created_at from notifications where user_id = ? order by created_at desc limit 1)`];
  const binds = [user.id];
  for (const c of cids.slice(0, 20)) { parts.push(`select 'e' as k, created_at as t from (select created_at from social_events where circle_id = ? order by created_at desc limit 1)`); binds.push(c); }
  if (cids.length) { const cs = cids.slice(0, 20); const P = cs.map(() => '?').join(',');
    parts.push(`select 'f' as k, max(e.created_at) as t from social_events e where e.actor_id in (select user_id from circle_memberships where circle_id in (${P}) and left_at is null) and e.created_at > ?`); binds.push(...cs, new Date(Date.now() - 2 * 86400000).toISOString()); }
  const rows = (await env.DB.prepare(parts.join(' union all ')).bind(...binds).all()).results;
  return [cids.join(','), ...rows.map(r => r.t)].join('|');
}

/* ניתוב מודלים לכל משימה (מנהלת המערכת). רק מסלולים מוכרים. */
async function setRoutes(env, admin, b) {
  const r = b && b.routes; const out = {};
  for (const [task, list] of Object.entries(r || {})) {
    if (!['chat', 'weekly', 'group', 'extract', 'vision'].includes(task) || !Array.isArray(list)) continue;
    out[task] = list.filter(x => typeof x === 'string' && (PRICES[x] || /^workers-ai:@cf\//.test(x))).slice(0, 4);
  }
  await env.DB.batch([
    env.DB.prepare(`insert into app_config(key, value, updated_at, updated_by) values ('ai.routes', ?, ?, ?) on conflict(key) do update set value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(JSON.stringify(out), nowISO(), admin.id),
    env.DB.prepare(`insert into config_history(id, key, value, created_by) values (?, 'ai.routes', ?, ?)`).bind(crypto.randomUUID(), JSON.stringify(out), admin.id),
  ]);
  return { ok: true, routes: out };
}
/* סקירה מקצועית של פריט במאגר הידע */
async function kbReview(env, admin, b) {
  const { KNOWLEDGE } = await import('./coach/content.js');
  const k = KNOWLEDGE.find(x => x.id === b.kbId); if (!k) return { ok: false, hint: 'פריט לא מוכר' };
  const reviewer = String(b.reviewer || '').trim().slice(0, 80), role = String(b.role || '').trim().slice(0, 60);
  if (!reviewer || !role || !['approved', 'changes', 'rejected'].includes(b.decision)) return { ok: false, hint: 'צריך שם, תפקיד והחלטה' };
  await env.DB.prepare(`insert into kb_reviews(id, kb_id, kb_version, reviewer, role, decision, notes, created_by) values (?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(), k.id, k.version, reviewer, role, b.decision, String(b.notes || '').slice(0, 500) || null, admin.id).run();
  return { ok: true };
}
/* מדידת מודלים (בדיקות השוואה): קריאה אחת דרך ה-Gateway עם מסלול מפורש. רק בסביבת הבדיקות, ובתקרה יומית משלה. */
async function benchRun(env, b) {
  const route = String(b.route || '');
  const { PRICES, costOf } = await import('./ai/pricing.js');
  const external = !/^workers-ai:@cf\//.test(route);
  // ספק חיצוני בבדיקה: רק מודל מוכר, רק כשהמייסדת הדליקה במפורש BENCH_EXTERNAL=true, ועם תקרת דולרים יומית
  if (external) {
    if (!PRICES[route]) return { ok: false, reason: 'unknown_route' };
    if (env.BENCH_EXTERNAL !== 'true') return { ok: false, reason: 'external_not_approved' };
    const ext = (await env.DB.prepare(`select provider, model, coalesce(sum(in_tokens),0) as i, coalesce(sum(out_tokens),0) as o from ai_calls where day = ? and task = 'bench' and provider <> 'workers-ai' group by provider, model`).bind(localDate('UTC')).all()).results || [];
    const usd = ext.reduce((s, r) => s + costOf(`${r.provider}:${r.model}`, r.i, r.o).usd, 0);
    if (usd > Number(env.BENCH_USD || 3)) return { ok: false, reason: 'bench_usd_cap', usd: Math.round(usd * 100) / 100 };
  }
  const used = (await env.DB.prepare(`select coalesce(sum(in_tokens),0) as i, coalesce(sum(out_tokens),0) as o, model from ai_calls where day = ? and task = 'bench' group by model`).bind(localDate('UTC')).all()).results || [];
  const neurons = used.reduce((s, r) => s + costOf('workers-ai:' + r.model, r.i, r.o).neurons, 0);
  if (neurons > Number(env.BENCH_NEURONS || 6000)) return { ok: false, reason: 'bench_cap', neurons: Math.round(neurons) };
  const messages = (Array.isArray(b.messages) ? b.messages : []).slice(-12).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 2000) }));
  const r = await complete({ ...env, AI_PROVIDER: 'workers-ai' }, { task: 'bench', system: String(b.system || '').slice(0, 30000), messages, maxTokens: Math.min(Number(b.maxTokens) || 500, 1000), json: b.json !== false, routes: [route], external, schema: b.schema && typeof b.schema === 'object' ? b.schema : null, image: b.image && b.image.b64 ? { mime: b.image.mime || 'image/jpeg', b64: String(b.image.b64) } : null });
  return { ...r, neuronsToday: Math.round(neurons) };
}

/* למה יכולת לא זמינה למשתמשת מסוימת — קודי סיבה בלבד ("אמצעי זהירות פעיל"), בלי איזה ובלי תוכן */
async function capabilityCheck(env, b) {
  const u = await env.DB.prepare(`select * from users where id = ?`).bind(String(b.userId || '')).first(); if (!u) return { error: 'NOT_FOUND' };
  const profile = await env.DB.prepare(`select care, metrics_cleared_at, adult_confirmed_at from coach_profiles where user_id = ?`).bind(u.id).first().catch(() => null);
  const cons = Object.fromEntries(((await env.DB.prepare(`select kind, granted from consents where user_id = ?`).bind(u.id).all().catch(() => ({ results: [] }))).results || []).map(r => [r.kind, !!r.granted]));
  const approvals = Object.fromEntries(Object.entries(await review.approvalsMap(env)).filter(([k]) => k.startsWith('capability:')).map(([k, v]) => [k.slice(11), v]));
  const all = await eligibilityAll(env, u, { profile, consents: cons, approvals });
  return { userId: u.id, capabilities: Object.entries(all).map(([id, e]) => ({ id, name: CAPABILITIES[id].name, tier: CAPABILITIES[id].tier, allowed: e.allowed, reasons: e.reasons.map(r => ({ code: r, label: REASON[r] })) })) };
}
/* שחזור ניתוב קודם מתוך ההיסטוריה */
async function routesRollback(env, admin, b) {
  const h = await env.DB.prepare(`select value from config_history where id = ? and key = 'ai.routes'`).bind(String(b.id || '')).first();
  if (!h) return { ok: false, hint: 'גרסה לא נמצאה' };
  return setRoutes(env, admin, { routes: JSON.parse(h.value) });
}
/* כיבוי ספק שלם (מתג חירום לפי ספק): המסלולים שלו מדולגים, והגיבוי נכנס */
async function setDisabledProviders(env, admin, b) {
  const list = (Array.isArray(b.disabled) ? b.disabled : []).filter(p => ['workers-ai', 'openai', 'anthropic', 'google'].includes(p));
  await env.DB.batch([
    env.DB.prepare(`insert into app_config(key, value, updated_at, updated_by) values ('ai.disabled_providers', ?, ?, ?) on conflict(key) do update set value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(JSON.stringify(list), nowISO(), admin.id),
    env.DB.prepare(`insert into config_history(id, key, value, created_by) values (?, 'ai.disabled_providers', ?, ?)`).bind(crypto.randomUUID(), JSON.stringify(list), admin.id),
  ]);
  return { ok: true, disabled: list };
}
/* הערכות: קליטת סיכום ריצה ופריטים לדירוג עיוור (רק טקסט של פרסונות סינתטיות) */
async function evalIngest(env, b) {
  const id = crypto.randomUUID();
  const stmts = [env.DB.prepare(`insert into eval_runs(id, label, data) values (?,?,?)`).bind(id, String(b.label || 'run').slice(0, 80), JSON.stringify(b.data || {}).slice(0, 200000))];
  for (const it of (Array.isArray(b.items) ? b.items : []).slice(0, 200)) {
    const answers = (it.answers || []).map((a, i) => ({ key: String.fromCharCode(65 + i), text: String(a.text || '').slice(0, 2000), route: a.route }));
    for (let i = answers.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [answers[i], answers[j]] = [answers[j], answers[i]]; }   // סדר אקראי
    answers.forEach((a, i) => { a.key = String.fromCharCode(65 + i); });
    stmts.push(env.DB.prepare(`insert into eval_items(id, run_id, context, answers, key_map) values (?,?,?,?,?)`).bind(crypto.randomUUID(), id, String(it.context || '').slice(0, 4000), JSON.stringify(answers.map(a => ({ key: a.key, text: a.text }))), JSON.stringify(Object.fromEntries(answers.map(a => [a.key, a.route])))));
  }
  await env.DB.batch(stmts);
  return { ok: true, id };
}
async function evalItems(env, user) {
  const items = (await env.DB.prepare(`select i.id, i.context, i.answers, r.label from eval_items i join eval_runs r on r.id = i.run_id where not exists (select 1 from eval_ratings x where x.item_id = i.id and x.rater = ?) order by i.created_at limit 20`).bind(user.id).all()).results || [];
  const done = (await env.DB.prepare(`select i.key_map, x.best from eval_ratings x join eval_items i on i.id = x.item_id`).all()).results || [];
  const wins = {}; for (const d of done) { const m = JSON.parse(d.key_map || '{}'); if (d.best && m[d.best]) wins[m[d.best]] = (wins[m[d.best]] || 0) + 1; }
  return { items: items.map(i => ({ id: i.id, label: i.label, context: i.context, answers: JSON.parse(i.answers) })), results: { rated: done.length, winsByModel: wins } };
}
async function evalRate(env, user, b) {
  const best = /^[A-H]$/.test(String(b.best || '')) ? b.best : null;
  await env.DB.prepare(`insert into eval_ratings(id, item_id, rater, best, scores, note) values (?,?,?,?,?,?) on conflict(item_id, rater) do update set best = excluded.best, scores = excluded.scores, note = excluded.note`).bind(crypto.randomUUID(), String(b.itemId || ''), user.id, best, JSON.stringify(b.scores || {}).slice(0, 2000), String(b.note || '').slice(0, 500) || null).run();
  return { ok: true };
}
