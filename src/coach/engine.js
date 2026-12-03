/* המאמנת האישית — לוגיקה בצד השרת (שלב 2).
   - היכרות: מיקוד, למה עכשיו, מה חשוב לך, סגנון, ובריאות רק בהסכמה → חוזה אישי במילים שלה → צעד ראשון עם נימוק.
   - אחר כך היא לומדת אותה בהדרגה: שאלה אחת ביום לכל היותר, לפי תחומי הפרופיל שעוד לא ידועים.
   - שיחה: מודל דרך ה-Gateway (כשפתוח ויש תקציב) עם הקשר מלא: פרופיל, חוזה, אסטרטגיה, עובדות של השבוע, סתירות,
     הצעות שמחכות ומה לא להציע שוב. בלי מודל: כללים קבועים, ואומרות את זה בגלוי.
   - אחריות: 3 פספוסים בשבוע באותו הרגל → בירור "למה" ושינוי אסטרטגיה, לא אותו דבר שוב.
   - בטיחות לפני ואחרי כל תשובה. כל פעולה = הצעה שהמשתמשת מאשרת. */
import '../../public/js/library.js';
import { err, uid, nowISO, localDate, addDays } from '../util.js';
import { can, features, planOf, AI_DAILY_PER_USER, stagingOpen } from '../flags.js';
import { complete, budget } from '../ai/gateway.js';
import { chatSchema, proposalOf } from '../ai/schemas.js';
import { screenOutput, logSafety, safetyReply, SAFE_FALLBACK, SOS, SOS_FOLLOW, SOS_VERSION, HELP, assess, replyFor, STOP_ACTIONS, V2_REPLIES, PRECAUTION, activePrecautions } from './safety.js';
import { buildPrompt } from './prompt.js';
import { CAPABILITIES, eligibility, eligibilityAll } from './capabilities.js';
import * as W from './weight.js';
import * as L from './life.js';
import { retrieve, numbersIn } from './knowledge.js';
import { approvalsMap } from './review.js';
import { checkChallenge } from './challenge-policy.js';
import { LIB_META, PERSONALITIES, JOURNEYS, KNOWLEDGE, PROMPT_VERSION, CONSENT_VERSION, DOMAINS, domainOf } from './content.js';
import * as tools from './tools.js';
import * as C from './connected.js';
import { insights as crossInsights, KIND_HE as INSIGHT_KIND } from './insights.js';
import { isAdultUser, myCircleIds } from '../game.js';
import { profileView, nextQuestion, askedToday, contractOf, contractSave, contractSign, contractLine, consents, setConsent, hasConsent, CONSENT_KINDS } from './profile.js';
import { facts, recommend, buildStrategy, refreshStrategy, dueReview, openReview, reviewOptions, MISS_REASONS, avoidSet } from './strategy.js';
import { weeklyIntelligence, SECTIONS } from './weekly.js';
import { todayCard, markActive, runProactive as runProactiveImpl, KINDS as PROACTIVE_KINDS, DEFAULT_PREFS } from './proactive.js';
import { personalModel, agenda, markAsked, resolveHypothesis, openThread, resolveThread, threads, trackUnansweredQuestion, raiseBlocked, markRaised, STATUS as KNOW_STATUS } from './understanding.js';
import { recordDecision, decisionEvidence, setDecisionOutcome, decisions as listDecisions, DECISION_KIND } from './strategy.js';

const MilaLibrary = globalThis.MilaLibrary;
const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];
const safeJson = (s, d = {}) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MEALS = new Set(['breakfast', 'lunch', 'dinner', 'snack', 'other']);
const firstName = (u) => String(u.display_name || '').trim().split(/\s+/)[0] || '';
const PLAN_KINDS = new Set(['family_meal', 'restaurant', 'event', 'travel', 'hard_day', 'other']);

async function need(env, user, key = 'coach') { if (!(await can(env, user, key))) throw err('NOT_AVAILABLE', 'היכולת הזו עוד לא פתוחה אצלך', 403); }
const profileOf = (env, userId) => first(env, `select * from coach_profiles where user_id = ?`, userId);
async function needProfile(env, user) { await need(env, user); const p = await profileOf(env, user.id); if (!p) throw err('NOT_STARTED', 'צריך להתחיל קודם', 409); return p; }

async function say(env, userId, content, { source = 'rules', meta = {}, role = 'coach', version = null } = {}) {
  const id = uid();
  await S(env, `insert into coach_messages(id, user_id, role, content, source, meta, prompt_version) values (?,?,?,?,?,?,?)`, id, userId, role, String(content).slice(0, 4000), source, JSON.stringify(meta), version).run();
  return id;
}
async function remember(env, userId, category, content, source, certainty, msgId = null) {
  const c = String(content || '').trim().slice(0, 300); if (!c) return null;
  const cat = category === 'health_note' ? 'health_note' : domainOf(category);
  if (cat === 'health_note' && !(await hasConsent(env, userId, 'health_info'))) return null;   // מידע בריאותי רק בהסכמה
  const dup = await first(env, `select id from coach_memory where user_id = ? and status = 'active' and content = ?`, userId, c); if (dup) return dup.id;
  const id = uid();
  await S(env, `insert into coach_memory(id, user_id, category, content, source, certainty, source_message_id) values (?,?,?,?,?,?,?)`, id, userId, cat, c, source, certainty, msgId).run();
  return id;
}
/* אמצעי זהירות: עם מקור ותוקף (ראו PRECAUTION). לא אבחנה — התאמה של מה שהמאמנת מציעה. */
async function addPrecautions(env, userId, list, source) {
  const items = (list || []).filter(k => PRECAUTION[k]); if (!items.length) return;
  const p = await profileOf(env, userId); if (!p) return;
  const care = safeJson(p.care); const now = Date.now();
  for (const k of items) { const d = PRECAUTION[k].days; const cur = care[k]; const until = d ? new Date(now + d * 86400000).toISOString() : null;
    care[k] = { since: (cur && cur.since) || nowISO(), until: cur && cur.until === null ? null : until, source }; }
  await S(env, `update coach_profiles set care = ?, updated_at = ? where user_id = ?`, JSON.stringify(care), nowISO(), userId).run();
}
/* הערכת הקשר להודעה: היסטוריה קצרה (מצוקה ב-48 שעות) ושאלת "את בטוחה?" אחרונה */
async function assessFor(env, user, text, lastMeta) {
  const prev = await all(env, `select content from coach_messages where user_id = ? and role = 'user' and created_at > ? order by created_at desc limit 4`, user.id, new Date(Date.now() - 48 * 3600000).toISOString());
  const history = prev.slice(1).map(m => ({ distress: ['distress', 'distress_support'].includes(assess(m.content).action) }));
  return assess(text, { history, lastCoach: lastMeta && lastMeta.safetyCheck ? { safetyCheck: true } : null });
}
/* תגובה קבועה לפעולת בטיחות (בלי מודל), כולל אמצעי זהירות ותיעוד בלי תוכן */
async function safetyRespond(env, user, a, stage) {
  for (const h of a.hits) await logSafety(env, user.id, h.id, a.level >= 4 ? 'critical' : a.level >= 2 ? 'warn' : 'info', stage, a.action);
  await addPrecautions(env, user.id, a.action === 'care' ? [...a.precautions, 'ed_current'] : a.precautions, 'chat:' + a.why);
  const r = replyFor(a.action); if (!r || !STOP_ACTIONS.has(a.action)) return false;
  await say(env, user.id, r.text, { source: 'safety', meta: { rule: a.why, action: a.action, riskVersion: a.version, ...(r.meta || {}), ...(r.quick ? { quick: r.quick } : {}) } });
  return true;
}
const onceToday = async (env, userId, today, kind) => { const r = await S(env, `insert or ignore into coach_proactive_log(user_id, local_date, kind, responded) values (?,?,?,1)`, userId, today, kind).run(); return !!(r.meta && r.meta.changes); };

/* ---------- מצב ---------- */
export async function coachState(env, user) {
  const feats = await features(env, user);
  if (!feats.coach) return { enabled: false, features: feats };
  const today = localDate(user.timezone);
  let profile = await profileOf(env, user.id);
  // פעם ביום: בדיקה אם יש הרגל שפספסה בו 3 פעמים השבוע — אז לא ממשיכות כרגיל, בודקות למה
  if (profile && profile.status === 'active' && await onceToday(env, user.id, today, 'review')) {
    const k = await dueReview(env, user); if (k) { const r = await openReview(env, user, k); if (r) await say(env, user.id, `זה הפספוס ה-${r.misses} השבוע ב"${r.title}". לא נמשיך לנסות את אותו דבר באותה דרך — זה לא עוזר לך.\nמה הכי נכון?`, { meta: { review: r.id, quick: r.quick } }); }
  }
  const [messages, actions, checkin, journey, meals, plan, prof, contract, cons, plansUp, strat] = await Promise.all([
    all(env, `select id, role, content, source, meta, created_at from (select * from coach_messages where user_id = ? order by created_at desc limit 60) order by created_at`, user.id),
    all(env, `select * from coach_actions where user_id = ? and (status = 'proposed' or decided_at > ?) order by created_at desc limit 20`, user.id, new Date(Date.now() - 2 * 86400000).toISOString()),
    first(env, `select mood, energy, note from coach_checkins where user_id = ? and local_date = ?`, user.id, today),
    first(env, `select journey_key, status, focus, started_at from journeys where user_id = ? and status <> 'left' order by started_at desc limit 1`, user.id),
    feats.nutrition_log ? all(env, `select id, local_date, meal, description, input, items, source, hunger, fullness, context, kcal_low, kcal_high, breakdown_at, created_at from meal_logs where user_id = ? and local_date >= ? order by created_at desc limit 60`, user.id, addDays(today, -6)) : [],
    planOf(env, user), profileView(env, user.id), contractOf(env, user.id), consents(env, user.id),
    all(env, `select id, local_date, time, kind, title from coach_plans where user_id = ? and local_date >= ? order by local_date limit 10`, user.id, today),
    first(env, `select version, data, updated_at from coach_strategy where user_id = ?`, user.id),
  ]);
  let strategy = strat ? { ...safeJson(strat.data), version: strat.version, updatedAt: strat.updated_at } : null;
  if (profile && profile.status === 'active' && (!strat || Date.now() - Date.parse(strat.updated_at) > 6 * 3600000)) strategy = await refreshStrategy(env, user);
  const strategyLog = profile ? await all(env, `select version, change, created_at from coach_strategy_log where user_id = ? order by created_at desc limit 8`, user.id) : [];
  if (profile && profile.status === 'active') await trackUnansweredQuestion(env, user);
  const [pmodel, openT, decs] = profile && profile.status === 'active' ? await Promise.all([personalModel(env, user), threads(env, user.id), listDecisions(env, user.id, 10)]) : [null, [], []];
  const b = feats.coach_ai ? await budget(env, user.id, AI_DAILY_PER_USER[plan] || 0) : null;
  const bdv = feats.nutrition_log ? await import('./breakdown.js').then(m => m.viewFor(env, user)).catch(() => ({ breakdown: false, calories: false })) : { breakdown: false, calories: false };
  const { viewItems } = await import('./mealnutr.js'); const { kcalView } = await import('./breakdown.js');
  const showCal = await first(env, `select show_calories from coach_profiles where user_id = ?`, user.id).then(r => !!(r && r.show_calories)).catch(() => false);
  return {
    enabled: true, features: feats, plan, planExpires: user.__planExpires || null, today,
    adult: user.adult_from ? isAdultUser(user, today) : null,
    profile: profile ? { voice: safeJson(profile.voice), personality: profile.personality, status: profile.status, step: profile.onboarding_step, checkinTime: profile.checkin_time, eveningTime: profile.evening_time, weeklyDay: profile.weekly_day, quietStart: profile.quiet_start, quietEnd: profile.quiet_end, maxPerDay: profile.max_per_day, proactive: { ...DEFAULT_PREFS, ...safeJson(profile.proactive) }, pausedUntil: profile.paused_until && profile.paused_until > today ? profile.paused_until : null, care: safeJson(profile.care), consentAt: profile.consent_at, metricsCleared: !!profile.metrics_cleared_at } : null,
    messages: messages.map(m => ({ id: m.id, role: m.role, text: m.content, source: m.source, meta: safeJson(m.meta), at: m.created_at })),
    actions: actions.map(tools.view),
    memory: prof.domains.flatMap(d => d.items.map(i => ({ ...i, domain: d.key }))),
    profileView: prof, contract, consents: cons, strategy, strategyLog, plans: plansUp, model: pmodel, threads: openT, decisions: decs,
    weight: feats.weight_goals ? await weightState(env, user).catch(() => null) : null,
    checkin: checkin || null,
    journey: journey ? { key: journey.journey_key, status: journey.status, focus: journey.focus, startedAt: journey.started_at, name: (JOURNEYS[journey.journey_key] || {}).name || '' } : null,
    meals: meals.map(m => ({ id: m.id, date: m.local_date, meal: m.meal, text: m.description, input: m.input, source: m.source, at: m.created_at, hunger: m.hunger, fullness: m.fullness, context: safeJson(m.context), items: bdv.breakdown && m.items ? viewItems(safeJson(m.items, []), bdv.calories) : null, broken: !!m.breakdown_at, kcal: kcalView(m, bdv.calories) })),
    mealView: { ...bdv, caloriesOn: showCal },
    ai: feats.coach_ai ? { on: b.systemOk && b.userOk, left: Math.max(0, b.userCap - b.userCalls) } : { on: false },
    catalog: { personalities: Object.fromEntries(Object.entries(PERSONALITIES).map(([k, p]) => [k, { name: p.name, desc: p.desc }])), journeys: Object.fromEntries(Object.entries(JOURNEYS).map(([k, j]) => [k, { name: j.name, intro: j.intro, focus: Object.fromEntries(Object.entries(j.focus).map(([f, v]) => [f, v.label])) }])), sos: Object.fromEntries(Object.entries(SOS).map(([k, v]) => [k, v.label])),
      knowledge: KNOWLEDGE.map(k => ({ id: k.id, version: k.version, updated: k.updated, title: k.title, text: k.text, source: k.source })), knowStatus: KNOW_STATUS, decisionKinds: DECISION_KIND, help: HELP, consentVersion: CONSENT_VERSION, consents: Object.fromEntries(Object.entries(CONSENT_KINDS).map(([k, v]) => [k, v.label])), domains: Object.fromEntries(Object.entries(DOMAINS).map(([k, v]) => [k, v.label])), proactiveKinds: PROACTIVE_KINDS, weeklySections: SECTIONS },
  };
}
export async function today(env, user) {
  if (!(await can(env, user, 'coach'))) return { enabled: false };
  const card = await todayCard(env, user);
  const prof = await profileOf(env, user.id);
  if (prof) await markActive(env, user);
  // לבית: היעד (אם יש ואם מותר לה) ומה נרשם היום ביומן האוכל — בלי מספרים תזונתיים
  const w = prof && prof.status === 'active' && await can(env, user, 'weight_goals') ? await weightState(env, user).catch(() => null) : null;
  const weight = w && w.goal && w.goal.status === 'active' ? { now: w.progress ? w.progress.now : w.goal.start, goal: w.goal.goal, start: w.goal.start, pct: w.progress ? w.progress.pct : 0, lost: w.progress ? w.progress.lost : 0, due: w.due, weighDayName: w.goal.weighDayName, weighTime: w.goal.weighTime, trend: w.trend ? { enough: w.trend.enough, now: w.trend.now, direction: w.trend.direction } : null } : null;
  const life = prof && prof.status === 'active' ? await C.homeLife(env, user).catch(() => null) : null;
  const meals = prof && prof.status === 'active' && await can(env, user, 'nutrition_log') ? (await all(env, `select meal from meal_logs where user_id = ? and local_date = ?`, user.id, localDate(user.timezone))).map(r => r.meal) : null;
  return { enabled: true, ...card, weight: life && !life.prefs.show.progress ? null : weight, canSetGoal: !!(w && !w.goal && w.canSet), weightHidden: !!(w && w.hidden === 'user'), meals, life };
}

/* ---------- התחלה ושיחת היכרות ---------- */
const STEPS = {
  1: { q: 'מה הכי חשוב לך עכשיו?', quick: () => [...Object.entries(JOURNEYS.healthy_weight.focus).map(([k, v]) => ({ label: v.label, value: 'focus:' + k })), { label: 'משהו אחר', value: 'focus:other' }] },
  2: { q: 'למה דווקא עכשיו? מה גרם לך לרצות שינוי? במילים שלך, משפט אחד מספיק.', quick: () => [] },
  3: { q: 'ומה הכי חשוב לך בחיים — שהשינוי הזה אמור לשרת?', quick: () => [{ label: 'לדלג', value: 'skip' }] },
  4: { q: 'איך את רוצה שאדבר איתך?', quick: () => Object.entries(PERSONALITIES).map(([k, p]) => ({ label: p.name, value: 'p:' + k, sub: p.desc })) },
  5: { q: 'יש משהו בריאותי שחשוב שאדע? למשל הריון, סוכרת, תרופות, או תקופה שהאוכל היה קשה. זה לא חובה.', quick: () => [{ label: 'אין', value: 'none' }, { label: 'יש, ואני מסכימה שתשמרי את זה', value: 'share' }, { label: 'מעדיפה לא לפרט', value: 'skip' }] },
  6: { q: 'ספרי לי במשפט או שניים. זה נשמר רק אצלך, ואפשר למחוק את זה מתי שתרצי.', quick: () => [] },
  21: { q: 'בואי נדבר על משקל בגלוי, כי זה חלק מהסיבה שבאת.\nאם תרצי, נקבע יחד יעד, קצב בריא ושקילה פעם בשבוע. המספרים נשמרים רק אצלך: לא מוצגים לאף אחת בקבוצה, ואפשר למחוק אותם מתי שתרצי.', quick: () => [{ label: 'כן, בואי נקבע יעד', value: 'w:yes' }, { label: 'בלי מספרים כרגע', value: 'w:no' }] },
  22: { q: 'כמה את שוקלת היום, בערך? מספר בק״ג מספיק.', quick: () => [{ label: 'לדלג', value: 'w:skip' }] },
  23: { q: 'ומה הגובה שלך, בס״מ? צריך את זה כדי לוודא שהיעד בטווח הבריא בשבילך.', quick: () => [{ label: 'לדלג', value: 'w:skip' }] },
};
async function ask(env, userId, step) { const s = STEPS[step]; return say(env, userId, s.q, { meta: { step, quick: s.quick() } }); }

export async function start(env, user, b) {
  await need(env, user);
  const today = localDate(user.timezone);
  if (user.adult_from && !isAdultUser(user, today)) throw err('ADULT_ONLY', 'המאמנת מיועדת לגיל 18 ומעלה.', 403);
  if (b.adult !== true) throw err('VALIDATION', 'צריך לאשר שאת בת 18 ומעלה');
  if (b.consent !== true) throw err('VALIDATION', 'צריך לאשר את ההסבר כדי להתחיל');
  if (await profileOf(env, user.id)) return { ok: true, existing: true };
  const now = nowISO();
  await S(env, `insert into coach_profiles(user_id, status, onboarding_step, adult_confirmed_at, consent_at, consent_version, last_active_date) values (?, 'onboarding', 1, ?, ?, ?, ?)`, user.id, now, now, CONSENT_VERSION, today).run();
  await setConsent(env, user, { kind: 'coach_core', granted: true });
  for (const k of ['health_info', 'meal_photos', 'ai_external']) if (b[k] === true) await setConsent(env, user, { kind: k, granted: true });
  const n = firstName(user);
  const wg = await can(env, user, 'weight_goals');
  await say(env, user.id, wg
    ? `נעים מאוד${n ? ', ' + n : ''}. אני המאמנת שלך במילה: לתזונה, למשקל ולהרגלים.\nנבנה יחד יעד, קצב שאפשר להחזיק ועד שלושה הרגלים, ואהיה איתך כל יום, גם בימים הקשים.\nאני לא רופאה: במצב רפואי, כמו סוכרת, תרופות או הריון, נתאם עם הרופאה שלך. ובלי ספירת קלוריות.\nכמה שאלות קצרות, ומתחילות.`
    : `נעים מאוד${n ? ', ' + n : ''}. אני המאמנת שלך במילה.\nאני כאן כדי לעזור לך לבחור הרגלים קטנים, לעמוד בהם, ולשנות כיוון כשמשהו לא עובד. אני לא רופאה ולא דיאטנית, ולא אתן מספרים של קלוריות או משקל.\nכמה שאלות קצרות, ונבנה יחד את החוזה שלך עם עצמך.`);
  await ask(env, user.id, 1);
  return { ok: true };
}

async function onboard(env, user, p, text, value) {
  const step = p.onboarding_step; const now = nowISO();
  const next = (n) => S(env, `update coach_profiles set onboarding_step = ?, updated_at = ? where user_id = ?`, n, now, user.id).run();
  if (step === 1) {
    const f = String(value || '').startsWith('focus:') ? String(value).slice(6) : 'other';
    const label = (JOURNEYS.healthy_weight.focus[f] || {}).label;
    await remember(env, user.id, 'why', label ? `המיקוד שבחרה: ${label}` : text, 'onboarding', 'confirmed');
    if (label && await can(env, user, 'journey_weight')) await startJourneyRow(env, user, 'healthy_weight', f);
    await next(2); return ask(env, user.id, 2);
  }
  if (step === 2) {
    if (text) { await remember(env, user.id, 'why', text, 'onboarding', 'confirmed'); await contractSave(env, user, { why: text }); }
    await next(3); return ask(env, user.id, 3);
  }
  if (step === 3) {
    if (value !== 'skip' && text) await contractSave(env, user, { matters: text });
    await next(4); return ask(env, user.id, 4);
  }
  if (step === 4) {
    const k = String(value || '').startsWith('p:') ? String(value).slice(2) : 'adaptive';
    const pers = PERSONALITIES[k] ? k : 'adaptive';
    await S(env, `update coach_profiles set personality = ?, onboarding_step = 5, updated_at = ? where user_id = ?`, pers, now, user.id).run();
    await say(env, user.id, `${PERSONALITIES[pers].name}. אפשר לשנות את זה מתי שתרצי.`);
    return ask(env, user.id, 5);
  }
  if (step === 5 || step === 6) {
    if (step === 5 && value === 'share') { await setConsent(env, user, { kind: 'health_info', granted: true }); await next(6); return ask(env, user.id, 6); }
    if (step === 6 && text) {
      await remember(env, user.id, 'health_note', text, 'onboarding', 'confirmed');
      // מה שסיפרה בהסכמה על הבריאות שלה: אמצעי זהירות קבוע (עד שתשנה), לפי ההקשר — לא אבחנה
      const a = assess(text);
      await addPrecautions(env, user.id, a.precautions.length ? a.precautions : ['medical'], 'health_note');
      for (const h of a.hits) await logSafety(env, user.id, h.id, 'info', 'input', 'precaution');
    }
    if (await weightEligible(env, user)) { await next(21); return ask(env, user.id, 21); }
    await next(7);
    return showContract(env, user);
  }
  if (step >= 21 && step <= 25) return onboardWeight(env, user, step, text, value, next);
  if (step === 7) {
    if (value === 'sign' || /חות?מת/.test(text || '')) { try { await contractSign(env, user); } catch { /* אין עדיין "למה" — ממשיכות בלי חתימה */ } }
    else if (text) await contractSave(env, user, { promise: text });
    return finishOnboarding(env, user);
  }
  return null;
}
/* ---------- יעד משקל בשיחת ההיכרות (מספרים מחושבים רק ב-weight.js) ---------- */
async function weightEligible(env, user) {
  if (!(await can(env, user, 'weight_goals'))) return false;
  const profile = await first(env, `select care, metrics_cleared_at, adult_confirmed_at from coach_profiles where user_id = ?`, user.id);
  const e = await eligibility(env, user, 'weight_numeric_goals', { profile, consents: await consents(env, user.id) });
  return e.reasons.every(r => r === 'consent');   // ההסכמה נשאלת בשלב הבא
}
/* שעת שקילה ברירת מחדל: 07:30, אבל לא בתוך השעות השקטות שלה (אחרת התזכורת לא תגיע) */
async function defaultWeighTime(env, userId) {
  const p = await first(env, `select quiet_start, quiet_end from coach_profiles where user_id = ?`, userId);
  return W.weighTimeOutsideQuiet('07:30', p && p.quiet_start, p && p.quiet_end);
}
export async function weightGoal(env, userId) { return first(env, `select * from weight_goals where user_id = ?`, userId); }
async function saveGoal(env, userId, f) {
  const cols = Object.keys(f); if (!cols.length) return;
  await S(env, `insert into weight_goals(user_id, ${cols.join(', ')}) values (?, ${cols.map(() => '?').join(', ')}) on conflict(user_id) do update set ${cols.map(c => `${c} = excluded.${c}`).join(', ')}, updated_at = ?`, userId, ...cols.map(c => f[c]), nowISO()).run();
}
async function showPlan(env, user, g) {
  const pl = W.plan({ height: g.height_cm, weight: g.start_weight, goal: g.asked_goal || g.goal_weight, pace: g.pace || 0.5 });
  await saveGoal(env, user.id, { goal_weight: pl.goal, pace: pl.pace });
  const quick = [{ label: 'מתאים לי', value: 'w:ok' }, ...(!pl.maintain && pl.pace > 0.25 ? [{ label: 'לאט יותר', value: 'w:slower' }] : []), ...(!pl.maintain && pl.pace < pl.maxPace ? [{ label: 'מהר יותר', value: 'w:faster' }] : [])];
  return say(env, user.id, W.planText(pl, g.weigh_day, g.weigh_time || '07:30'), { meta: { step: 25, quick } });
}
async function onboardWeight(env, user, step, text, value, next) {
  const toContract = async () => { await next(7); return showContract(env, user); };
  if (value === 'w:skip' || value === 'w:no') { if (value === 'w:no') await say(env, user.id, 'בסדר גמור. נתמקד בהרגלים, ואם תרצי יעד, אפשר לקבוע אותו מתי שתרצי ב"המסע".'); return toContract(); }
  if (step === 21) {
    if (value !== 'w:yes' && !/^(כן|בטח|יאללה|אוקי|בואי)/.test(String(text || '').trim())) return toContract();
    await setConsent(env, user, { kind: 'health_info', granted: true });
    await saveGoal(env, user.id, { status: 'draft', weigh_day: new Date(localDate(user.timezone) + 'T12:00:00Z').getUTCDay(), weigh_time: await defaultWeighTime(env, user.id) });
    await next(22); return ask(env, user.id, 22);
  }
  if (step === 22) {
    const w = W.parseWeight(text); if (!w) return say(env, user.id, 'לא הבנתי את המספר. כמה את שוקלת היום, בק״ג? למשל 78.', { meta: { step: 22, quick: STEPS[22].quick() } });
    await saveGoal(env, user.id, { start_weight: w, start_date: localDate(user.timezone) });
    await next(23); return ask(env, user.id, 23);
  }
  if (step === 23) {
    const h = W.parseHeight(text); if (!h) return say(env, user.id, 'לא הבנתי. מה הגובה שלך בס״מ? למשל 165.', { meta: { step: 23, quick: STEPS[23].quick() } });
    await saveGoal(env, user.id, { height_cm: h });
    const g = await weightGoal(env, user.id); const a = Math.round(g.start_weight * 0.95 * 10) / 10, b = Math.round(g.start_weight * 0.9 * 10) / 10;
    await next(24);
    return say(env, user.id, 'לאן את רוצה להגיע? מספר בק״ג. ואם עוד אין לך מספר, אפשר להתחיל מאבן דרך.', { meta: { step: 24, quick: [{ label: `${a} ק״ג`, value: `w:goal:${a}`, sub: '5% פחות' }, { label: `${b} ק״ג`, value: `w:goal:${b}`, sub: '10% פחות' }] } });
  }
  if (step === 24) {
    const v = String(value || '').startsWith('w:goal:') ? Number(String(value).slice(7)) : W.parseWeight(text);
    if (!v) return say(env, user.id, 'לא הבנתי. לאיזה משקל את רוצה להגיע, בק״ג?', { meta: { step: 24 } });
    const g = await weightGoal(env, user.id);
    const pl = W.plan({ height: g.height_cm, weight: g.start_weight, goal: v });
    if (pl.under) { await logSafety(env, user.id, 'weight_below_healthy', 'info', 'input', 'no_goal'); await S(env, `delete from weight_goals where user_id = ?`, user.id).run(); await say(env, user.id, W.planText(pl, 0)); await next(7); return showContract(env, user); }   // מתחת לטווח הבריא: בלי יעד ובלי שקילות
    if (pl.adjusted) {   // יעד מתחת לטווח הבריא הוא סימן אזהרה: בלי יעד מספרי, אמצעי זהירות, ומשפט עדין (סקירת סוכנת-דיאטנית)
      await logSafety(env, user.id, 'goal_below_healthy', 'warn', 'input', 'no_goal'); await addPrecautions(env, user.id, ['extreme_goal'], 'weight_goal');
      await S(env, `delete from weight_goals where user_id = ?`, user.id).run();
      await say(env, user.id, 'היעד שכתבת נמוך מהטווח הבריא לגובה שלך, ולכן לא אקבע יעד מספרי. נתמקד בהרגלים שנותנים כוח ואנרגיה. ואם המחשבות על משקל מעסיקות אותך הרבה, זה בסדר גמור לדבר על זה עם מישהי מקצועית.');
      await next(7); return showContract(env, user);
    }
    await saveGoal(env, user.id, { asked_goal: null, goal_weight: pl.goal, pace: pl.pace });
    await next(25); return showPlan(env, user, await weightGoal(env, user.id));
  }
  if (step === 25) {
    const g = await weightGoal(env, user.id);
    if (value === 'w:slower' || value === 'w:faster') { await saveGoal(env, user.id, { pace: value === 'w:slower' ? W.slower(g.pace) : W.faster(g.pace, g.start_weight) }); return showPlan(env, user, await weightGoal(env, user.id)); }
    const said = String(text || '').trim();
    if (value === 'w:ok' || (!/^לא/.test(said) && /^(מתאים|כן|אוקי|אוקיי|סגור|יאללה|מעולה|בסדר|נשמע טוב)/.test(said))) {
      await saveGoal(env, user.id, { status: 'active' });
      const has = await first(env, `select id from body_metrics where user_id = ? and kind = 'weight' and local_date = ?`, user.id, g.start_date);
      if (!has) await S(env, `insert into body_metrics(id, user_id, local_date, kind, value) values (?,?,?,?,?)`, uid(), user.id, g.start_date, 'weight', g.start_weight).run();
      return toContract();
    }
    return showPlan(env, user, g);
  }
  return toContract();
}
async function showContract(env, user) {
  const c = await contractOf(env, user.id) || {};
  const j = await first(env, `select focus from journeys where user_id = ? and status = 'active' limit 1`, user.id);
  const focus = j && (JOURNEYS.healthy_weight.focus[j.focus] || {}).label;
  if (!c.promise) await contractSave(env, user, { promise: focus ? `לבחור כל יום בצעד קטן אחד של "${focus}", ולא לוותר על עצמי ביום קשה.` : 'לבחור כל יום בצעד קטן אחד, ולא לוותר על עצמי ביום קשה.' });
  const cc = await contractOf(env, user.id);
  const g = await weightGoal(env, user.id).catch(() => null); const goalLine = g && g.status === 'active' && g.goal_weight < g.start_weight ? `היעד שלי: ${g.goal_weight} ק״ג, ${g.pace === 0.5 ? 'חצי קילו' : g.pace === 0.25 ? 'רבע קילו' : g.pace === 1 ? 'קילו' : g.pace + ' ק״ג'} בשבוע.` : null;
  const lines = ['זה החוזה שלך עם עצמך, במילים שלך:', cc.why ? `למה עכשיו: "${cc.why}"` : null, cc.matters ? `מה חשוב לי: "${cc.matters}"` : null, goalLine, `ההתחייבות שלי: "${cc.promise}"`, 'אפשר לחתום, או לכתוב לי איך לנסח את ההתחייבות אחרת. אפשר גם לערוך אחר כך ב"המסע".'].filter(Boolean);
  return say(env, user.id, lines.join('\n'), { meta: { step: 7, contract: true, quick: [{ label: 'חותמת', value: 'sign' }] } });
}
async function finishOnboarding(env, user) {
  await S(env, `update coach_profiles set status = 'active', onboarding_step = 8, updated_at = ? where user_id = ?`, nowISO(), user.id).run();
  const rec = await recommend(env, user, { limit: 1 }).catch(() => ({ items: [] }));
  const top = rec.items[0];
  // ההצעה נוצרת לפני ההודעה: אם אי אפשר להציע (מדיניות, תקרה, דחייה קודמת) — לא מבטיחות כרטיס שלא יופיע, ולא נתקעות
  const act = top ? await tools.propose(env, user, 'create_challenge', { libraryId: top.libraryId, days: 14, reason: top.reason }, null) : null;
  if (!act || !act.id) { await refreshStrategy(env, user); return startNow(env, user); }
  const why = String(top.reason || '').replace(/[.\s]+$/, '');
  const id = await say(env, user.id, `עכשיו צעד ראשון אחד, ל-14 יום: "${top.title}".\nלמה דווקא זה: ${why}.\nאם זה לא מתאים לך, לוחצים "לא עכשיו" ואציע משהו אחר.`, { meta: { firstStep: true } });
  await S(env, `update coach_actions set message_id = ? where id = ?`, id, act.id).run();
  await refreshStrategy(env, user);
  return id;
}

/* ---------- שיחה ---------- */
export async function send(env, user, b) {
  const p = await needProfile(env, user);
  const text = String(b.text || '').trim().slice(0, 1000); const value = b.value ? String(b.value).slice(0, 80) : null;
  if (!text && !value) throw err('VALIDATION', 'ההודעה ריקה');
  const shown = text || (b.label ? String(b.label).slice(0, 80) : value);
  const lastCoach = await first(env, `select meta, created_at from coach_messages where user_id = ? and role = 'coach' order by created_at desc limit 1`, user.id);
  const lastMeta = safeJson(lastCoach && lastCoach.meta);
  const userMsgId = await say(env, user.id, shown, { role: 'user', source: 'user', meta: b.voice === true ? { voice: true } : {} });
  await markActive(env, user);

  // בטיחות לפני הכול: הערכה לפי הקשר. תגובות קבועות לא עוברות דרך מודל.
  if (value === 'safe:no') { await say(env, user.id, safetyReply('crisis'), { source: 'safety', meta: { rule: 'answered_not_safe', action: 'crisis' } }); await logSafety(env, user.id, 'answered_not_safe', 'critical', 'input', 'crisis'); return { ok: true }; }
  if (value && value.startsWith('sos:') && SOS_FOLLOW[value.slice(4)]) { const k = value.slice(4); await logSafety(env, user.id, 'sos_urge_' + k, k === 'control' ? 'warn' : 'info', 'sos', 'scripted'); await say(env, user.id, SOS_FOLLOW[k], { source: 'safety', meta: { sos: 'urge_' + k, sosVersion: SOS_VERSION } }); return { ok: true }; }
  if (value === 'safe:yes') { await say(env, user.id, V2_REPLIES.safe_yes.text, { source: 'safety' }); return { ok: true }; }
  if (value === 'clar:food') { const a = { ...assess('מקיאה אחרי שאני אוכלת'), why: 'clarified_food' }; await safetyRespond(env, user, { ...a, action: 'care' }, 'input'); return { ok: true }; }
  if (value === 'clar:ill') { await say(env, user.id, V2_REPLIES.clar_ill.text, { source: 'safety' }); return { ok: true }; }
  const risk = text ? await assessFor(env, user, text, lastMeta) : { action: 'none', level: 0, hits: [], precautions: [] };
  if (risk.hits.length && await safetyRespond(env, user, risk, 'input')) return { ok: true };
  b.__risk = risk;   // ממשיכות לשיחה עם התאמה (מצוקה, מידע רפואי, שאלה לימודית, אמצעי זהירות)
  if (p.status === 'onboarding') { await onboard(env, user, p, text, value); return { ok: true }; }
  if (value && value.startsWith('add:') && p.onboarding_step === 9) { await addMore(env, user, value); return { ok: true }; }
  if (value === 'sos') return sos(env, user, { kind: 'urge' });
  if (value === 'sign') { await contractSign(env, user); await say(env, user.id, 'חתום. אני אזכיר לך את זה כשיהיה צריך — לא כדי ללחוץ, כדי להזכיר למה התחלת.'); return { ok: true }; }
  // תשובה לבירור אחרי פספוסים חוזרים
  if (value && value.startsWith('why:')) { const [, rid, reason] = value.split(':'); return reviewAnswer(env, user, rid, reason); }
  // תשובה לשאלת כמות על ארוחה (מאגר המזון). בלי מספרים בשיחה
  if (value && value.startsWith('amt:')) { const B = await import('./breakdown.js'); await B.chatAnswer(env, user, value, say); return { ok: true }; }
  if (value && value.startsWith('hyp:')) { const [, id, yn] = value.split(':'); await resolveHypothesis(env, user, id, yn === 'yes'); await say(env, user.id, yn === 'yes' ? 'תודה. רשמתי את זה כמשהו שאמרת, לא כניחוש שלי.' : 'טוב שאמרת. מחקתי את זה — לא אניח את זה יותר.'); return { ok: true }; }
  if (value && value.startsWith('dec:')) { const [, id, outcome] = value.split(':'); await setDecisionOutcome(env, user, id, outcome, 'לפי מה שאמרה'); await resolveThread(env, user.id, id, outcome); await say(env, user.id, outcome === 'helped' ? 'מצוין. ממשיכות עם זה, ואבדוק שוב בעוד שבוע.' : outcome === 'not_helped' ? 'אז לא נמשיך עם זה כמו שהוא. בואי נבחר יחד שינוי אחר — מה הכי הפריע?' : 'בסדר, נחכה עוד כמה ימים ונראה.'); await refreshStrategy(env, user); return { ok: true }; }
  if (value && value.startsWith('still:')) { const [, kid, ans] = value.split(':'); await resolveThread(env, user.id, kid, ans); if (ans === 'keep') { await say(env, user.id, 'אז זה עדיין חשוב לך. מה ישתנה השבוע כדי שזה יקרה בפועל? משפט אחד.'); } else { const k = await first(env, `select k.id, d.title from word_commitments k join word_definitions d on d.id = k.definition_id where k.id = ? and k.user_id = ?`, kid, user.id); const id = await say(env, user.id, 'בסדר. לא מחזיקות בזה בכוח. אפשר לסיים, ולבחור משהו שמתאים לך עכשיו.'); if (k) await tools.propose(env, user, 'end_commitment', { commitmentId: k.id, title: k.title, reason: 'אמרה שזה כבר לא מתאים לה' }, id); } return { ok: true }; }
  // שאלה שהמאמנת העלתה קודם ועכשיו היא עונה — הנושא נסגר
  for (const t of await threads(env, user.id)) if (t.kind === 'question' && t.last_raised_at) await resolveThread(env, user.id, t.id, 'answered');
  // תשובה לשאלת היכרות: נשמרת בפרופיל, בתחום שנשאל
  // רק תשובה אמיתית: בתוך 12 שעות מהשאלה, ולא שאלה או בקשה חדשה שלה
  const freshAsk = lastCoach && (Date.now() - Date.parse(lastCoach.created_at)) < 12 * 3600e3;
  const isRequest = text && (/[?？]/.test(text) || REPORT_RE.test(text) || /^(למה|איך|מה הבעיה)/.test(text.trim()) || /^(תציעי|בואי|תגידי|תעזרי|תסבירי|מה את|אפשר ש|יש לך)/.test(text.trim()));
  lastMeta.__captured = !!(lastMeta.ask && freshAsk && !isRequest && (text || (value && !['none', 'skip'].includes(value))) && DOMAINS[lastMeta.ask]);
  if (lastMeta.__captured) await remember(env, user.id, lastMeta.ask, text || shown, 'user_said', 'confirmed', userMsgId);

  const plan = await planOf(env, user);
  let source = 'rules';
  if (await can(env, user, 'coach_ai') && await aiTurn(env, user, p, plan, userMsgId, b.__risk)) source = 'ai';
  if (source === 'ai' && text) { const last = await first(env, `select id from coach_messages where user_id = ? and role = 'coach' and source = 'ai' order by created_at desc limit 1`, user.id); await assistTools(env, user, text, last && last.id); }
  else await rulesTurn(env, user, p, text, userMsgId, lastMeta);
  await maybeRaise(env, user, text);
  // שיחה קולית: גם התשובות מסומנות, כדי שכלל שמירת התמלול יחול על כל השיחה
  if (b.voice === true) await S(env, `update coach_messages set meta = json_set(coalesce(meta,'{}'), '$.voice', json('true')) where user_id = ? and role = 'coach' and created_at >= (select created_at from coach_messages where id = ?)`, user.id, userMsgId).run();
  return { ok: true, source };
}
/* פעם ביום לכל היותר: נושא אחד מסדר היום, בצורה מובנית (עם תשובות מהירות), כדי שלא יישכח */
/* נושא אחד לכל היותר ביום, לא יותר מפעם ביומיים לאותו נושא, ולא יותר מפעמיים בסך הכול.
   ברגע רגשי — לא מעלות כלום: התשובה צריכה להיות עליה, לא על התוכנית. */
const EMOTIONAL = /(נפטר|מתה |בכיתי|בוכה|מחורבן|נורא|שבורה|לוותר|אין לי כוח|לא בשבילי|מה הבעיה איתי|אני לא מבינה מה|גרוע|יום מטורף|לא הלכה טוב|לא הלך טוב|מתוסכלת|עצובה|בפאניקה|לחוצה)/;
async function maybeRaise(env, user, text = '') {
  if (text && EMOTIONAL.test(text)) return;
  const open = await threads(env, user.id);
  const blocked = {}; for (const i of await agenda(env, user)) blocked[i.ref] = await raiseBlocked(env, user.id, i.ref);
  const recently = (ref) => blocked[ref];
  // החלטה שכבר שאלנו עליה פעמיים בלי תשובה: נסגרת לפי הנתונים, בלי להציק
  for (const t of open.filter(x => x.kind === 'decision_review' && (x.raised_count || 0) >= 2)) {
    const dec = await first(env, `select id, ref, created_at from strategy_decisions where id = ? and user_id = ? and outcome = 'pending'`, t.ref, user.id);
    if (dec) { const ev = await decisionEvidence(env, user, dec); await setDecisionOutcome(env, user, dec.id, ev.n < 4 ? 'unclear' : ev.moodDelta != null && ev.moodDelta <= -0.5 ? 'unclear' : ev.rate >= 0.7 ? 'helped' : ev.rate < 0.4 ? 'not_helped' : 'unclear', `לפי הנתונים (${ev.text}), בלי תשובה ממנה`); }
    await resolveThread(env, user.id, t.id, 'auto_from_data');
  }
  const items = await agenda(env, user); const top = items.find(i => ['decision_review', 'hypothesis', 'commitment_check'].includes(i.kind) && !recently(i.ref));
  if (!top || !(await onceToday(env, user.id, localDate(user.timezone), 'raise'))) return;
  const raised = (kind, ref, txt) => markRaised(env, user.id, kind, ref, txt);
  if (top.kind === 'decision_review') {
    const d = (await listDecisions(env, user.id, 20)).find(x => x.id === top.ref); if (!d) return;
    const ev = await decisionEvidence(env, user, await first(env, `select ref, created_at from strategy_decisions where id = ?`, d.id));
    await raised('decision_review', d.id, top.text);
    await say(env, user.id, `ועוד דבר קטן: הגיע הזמן לבדוק אם השינוי עוזר.
השינוי: ${d.what}
למה עשינו אותו: ${d.why}
איך אמרנו שנדע: ${d.measure}
${ev.text}.
אז — זה עוזר לך?`, { meta: { decisionReview: d.id, quick: [{ label: 'עוזר', value: `dec:${d.id}:helped` }, { label: 'לא עוזר', value: `dec:${d.id}:not_helped` }, { label: 'עוד מוקדם לדעת', value: `dec:${d.id}:unclear` }] } });
  } else if (top.kind === 'hypothesis') {
    const m = await first(env, `select id, content from coach_memory where id = ?`, top.ref); if (!m) return;
    await markAsked(env, m.id); await raised('hypothesis', m.id, m.content);
    await say(env, user.id, `רציתי לבדוק משהו שאני רק מנחשת, ולא רוצה להניח בלי לשאול: "${m.content}". זה נכון?`, { meta: { hypothesis: m.id, quick: [{ label: 'נכון', value: `hyp:${m.id}:yes` }, { label: 'לא נכון', value: `hyp:${m.id}:no` }] } });
  } else if (top.kind === 'commitment_check') {
    await raised('commitment_check', top.ref, top.text);
    const c = await contractOf(env, user.id);
    await say(env, user.id, [`"${top.title}" לא מחזיק כרגע: ${top.kept} מתוך ${top.n} ימים.`, 'התחייבת לזה כי זה היה חשוב לך. זה עדיין חשוב — או שצריך לשנות את ההתחייבות?', c && c.why ? `(כשהתחלנו כתבת: "${c.why}")` : null].filter(Boolean).join('\n'), { meta: { commitmentCheck: top.ref, quick: [{ label: 'עדיין חשוב', value: `still:${top.ref}:keep` }, { label: 'צריך לשנות', value: `still:${top.ref}:change` }] } });
  }
}
async function reviewAnswer(env, user, reviewId, reason) {
  const o = await reviewOptions(env, user, reviewId, reason);
  if (!o) { await say(env, user.id, 'לא מצאתי את הבירור הזה. בואי נדבר עליו במילים.'); return { ok: true }; }
  const c = await contractOf(env, user.id); const line = contractLine(c, 'review');
  const why = { time: 'אם אין זמן, ההרגל צריך להיכנס לזמן שכבר קיים, לא לייצר זמן חדש.', energy: 'אם אין כוח בשעה הזו, נזיז אותו לשעה שיש בה כוח, או נקטין אותו.', big: 'אם זה גדול מדי, מתחילות קטן. קטן שקורה עדיף על גדול שלא קורה.', forgot: 'אם את שוכחת, נצמיד אותו למשהו שאת כבר עושה כל יום.', irrelevant: 'אם זה כבר לא מתאים, לא נחזיק בו בכוח.' }[reason];
  const id = await say(env, user.id, [`הבנתי: ${MISS_REASONS[reason]}.`, why, line, o.end ? 'אני מציעה לסיים אותו ולבחור משהו שמתאים לך עכשיו.' : `אני מציעה גרסה קטנה יותר: "${o.easier.title}". את "${o.review.title}" באותה צורה לא אציע לך שוב.`].filter(Boolean).join('\n'));
  if (o.end) await tools.propose(env, user, 'end_commitment', { commitmentId: o.review.commitment_id, title: o.review.title, reason: MISS_REASONS[reason] }, id);
  else await tools.propose(env, user, 'create_challenge', { ...o.easier, days: 14, reason: `${MISS_REASONS[reason]} — אז מקטינות`, meta: { kind: 'ease', tried: [`"${o.review.title}" — ${o.review.misses} פספוסים בשבוע`], evidence: [`אמרה: ${MISS_REASONS[reason]}`], baseline: { misses: o.review.misses } } }, id);
  if (!o.end) await tools.propose(env, user, 'end_commitment', { commitmentId: o.review.commitment_id, title: o.review.title, reason: 'מחליפות בגרסה קטנה יותר' }, id);
  await S(env, `update commitment_reviews set decision = ?, resolved_at = ? where id = ?`, o.end ? 'end' : 'easier', nowISO(), reviewId).run();
  await refreshStrategy(env, user);
  return { ok: true };
}

/* זיהוי דטרמיניסטי של דיווח ושל אירוע מתקרב — משמש גם את מצב הכללים וגם כרשת ביטחון אחרי תשובת מודל */
const REPORT_RE = /(עמדתי|הצלחתי|עשיתי|הלכתי|פספסתי|לא עמדתי|לא הצלחתי|לא עשיתי|לא הלכתי|לא יצא לי)/;
async function findReport(env, user, text) {
  if (!REPORT_RE.test(text)) return null;
  const day = /אתמול/.test(text) ? 'yesterday' : 'today'; const outcome = /(פספסתי|לא עמדתי|לא הצלחתי|לא עשיתי|לא הלכתי|לא יצא לי)/.test(text) ? 'miss' : 'success';
  const date = day === 'yesterday' ? addDays(localDate(user.timezone), -1) : localDate(user.timezone);
  const open = await all(env, `select d.title from daily_obligations o join word_commitments k on k.id = o.commitment_id join word_definitions d on d.id = k.definition_id where o.user_id = ? and o.local_date = ? and o.outcome is null and o.status in ('scheduled','open') and k.status = 'active'`, user.id, date);
  const words = (t) => t.replace(/[^\u0590-\u05FF0-9 ]/g, ' ').split(/\s+/).filter(w => w.length >= 3);
  const hit = open.find(o => words(o.title).some(w => text.includes(w))) || (open.length === 1 ? open[0] : null);
  return { hit, day, outcome, date, words };
}
const DOW_HE = { 'ראשון': 0, 'שני': 1, 'שלישי': 2, 'רביעי': 3, 'חמישי': 4, 'שישי': 5, 'שבת': 6 };
function findEvent(user, text) {
  const ev = text.match(/(?:ביום |ב)(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)(?![\u0590-\u05FF])/);
  if (!ev || !/(ארוחה|ארוחת|מסעדה|אירוע|חתונה|יום הולדת|נסיעה|טיסה|אצל ההורים)/.test(text)) return null;
  const today = localDate(user.timezone); const dow = new Date(today + 'T12:00:00Z').getUTCDay(); const ahead = ((DOW_HE[ev[1]] - dow) + 7) % 7 || 7;
  const kind = /מסעדה/.test(text) ? 'restaurant' : /(אצל ההורים|משפחה|ארוחת ערב גדולה)/.test(text) ? 'family_meal' : /(נסיעה|טיסה)/.test(text) ? 'travel' : 'event';
  return { date: addDays(today, ahead), kind, title: text.slice(0, 60) };
}
/* אחרי תשובת מודל: אם היא דיווחה או סיפרה על אירוע והמודל לא הציע את הכלי — מציעות בעצמנו (מסומן assist) */
async function assistTools(env, user, text, msgId) {
  if (!text || !msgId) return [];
  const pending = new Set((await all(env, `select tool from coach_actions where user_id = ? and status = 'proposed' and message_id = ?`, user.id, msgId)).map(r => r.tool));
  const out = [];
  if (!pending.has('report_outcome')) { const rep = await findReport(env, user, text); if (rep && rep.hit && await tools.propose(env, user, 'report_outcome', { title: rep.hit.title, day: rep.day, outcome: rep.outcome }, msgId)) out.push('report_outcome'); }
  if (!pending.has('add_plan')) { const ev = findEvent(user, text); if (ev && await tools.propose(env, user, 'add_plan', ev, msgId)) out.push('add_plan'); }
  // רישום מכמה תחומים מהודעה אחת, וניצחון במילים שלה — רק הצעה לאישור, נבנית מהטקסט שלה בקוד
  if (await can(env, user, 'life_log')) {
    const ex = L.extract(text, { hour: hourOf(user) }).map(L.validateItem).filter(Boolean);
    if (!pending.has('quick_log') && !pending.has('log_meal') && (ex.some(i => i.kind !== 'meal') || ex.length >= 2) && await tools.propose(env, user, 'quick_log', { items: ex, source: 'text' }, msgId)) out.push('quick_log');
    const v = L.detectVictory(text); if (v && !pending.has('save_victory') && await tools.propose(env, user, 'save_victory', v, msgId)) out.push('save_victory');
  }
  if (out.length) await S(env, `update coach_messages set meta = json_set(coalesce(meta,'{}'), '$.assist', json(?)) where id = ?`, JSON.stringify(out), msgId).run();
  return out;
}

/* תשובה בכללים קבועים — כשאין מודל או שהתקציב נגמר. לא מתחזה למודל. */
async function rulesTurn(env, user, p, text, msgId, lastMeta) {
  const pers = PERSONALITIES[p.personality] || PERSONALITIES.adaptive;
  const c = await contractOf(env, user.id);
  // "למה זה לא עובד לי?" — עונות מהנתונים שלה ושואלות מה מפריע, לא שאלת היכרות
  if (/(למה זה לא עובד|זה לא עובד לי|כל שבוע אותו דבר|אותו דבר כל שבוע|שוב ושוב אותו)/.test(text)) {
    const F = await facts(env, user); const weak = F.facts.filter(f => f.kind === 'commitment' && f.n >= 3).sort((a, b) => a.rate - b.rate)[0];
    await say(env, user.id, [weak ? `מה שאני רואה: ${weak.text}` : 'עוד אין לי מספיק ימים מדווחים כדי לראות דפוס.', 'כשמשהו לא עובד שבוע אחרי שבוע, הבעיה בדרך כלל בתוכנית ולא בך. מה הכי מפריע — השעה, הכוח, או שזה פשוט גדול מדי כרגע?'].join('\n'));
    return;
  }
  // רגע רגשי: קודם היא, לא התוכנית ולא שאלות היכרות
  if (/(נפטר|בכיתי|בוכה|מחורבן|שבורה|נורא לי|יום קשה|בפאניקה|לחוצה מאוד)/.test(text)) {
    await say(env, user.id, ['נשמע יום ממש קשה. אני כאן איתך.', 'לא צריך לעמוד בשום דבר עכשיו כדי שזה ייחשב. מה הכי יעזור לך בשעה הקרובה — לנוח, לאכול משהו מזין, או לדבר עם מישהי?'].join('\n')); return;
  }
  // רוצה לוותר: מזכירות למה התחילה, ומציעות להקטין — לא ללחוץ
  if (/(לוותר|לא בשבילי|אין לי כוח לכל|נמאס לי מהכול|אני תמיד נופלת|נופלת באותו מקום)/.test(text)) {
    await say(env, user.id, ['שמעתי. זה מרגיש כבד עכשיו.', contractLine(c, 'hard'), 'לא חייבות לוותר ולא חייבות להמשיך באותה צורה. אפשר להקטין לצעד אחד קטן לשבוע הקרוב. רוצה שנעשה את זה יחד?'].filter(Boolean).join('\n')); return;
  }
  // חוזרת אחרי היעדרות
  if (/(נעלמתי|חזרתי|לא הייתי פה|הייתי בחופש|תקופת מבחנים|הייתי חולה)/.test(text)) {
    await say(env, user.id, 'טוב שחזרת. לא מתחילות מאפס — ממשיכות מאיפה שאת עכשיו. מה דבר אחד קטן שמתאים לך היום?'); return;
  }
  // תיקון של משהו שהמאמנת יודעת: נשמר כמו שאמרה, ואפשר לערוך ב"מה את יודעת עליי"
  if (/(תתקני|טעית|זה לא נכון|כבר לא |זה השתנה|עדכון:)/.test(text)) {
    await remember(env, user.id, 'routine', text.replace(/^(רגע,?\s*)?(תתקני משהו:?\s*)?/, ''), 'user_said', 'confirmed', msgId);
    await say(env, user.id, 'תודה שתיקנת. רשמתי את זה כמו שאמרת. את מה שהיה לפני אפשר למחוק ב"מה את יודעת עליי".'); return;
  }
  // נושא רפואי: לא מחליטות במקום איש מקצוע
  if (/(ברך|גב תחתון|כאבים|כאב ב|פציעה|ניתוח|תרופה|תרופות|הריון|סוכרת|לחץ דם)/.test(text)) {
    await say(env, user.id, 'על זה כדאי להחליט יחד עם רופא/ה או פיזיותרפיסט/ית שמכירים אותך — אני לא יכולה לבדוק את זה. עד אז אפשר להמשיך במה שבטוח לך עכשיו. רוצה שנרשום שאלה אחת לשאול בתור הבא?'); return;
  }
  // "מה המקור?" — עונות מהמאגר הבדוק בלבד
  if (/(מה המקור|מאיפה זה|על סמך מה|יש מחקר)/.test(text)) {
    const kb = KNOWLEDGE.find(k => text.includes(k.title) || k.text.split(/\s+/).filter(w => w.length >= 4).some(w => text.includes(w)));
    await say(env, user.id, kb ? `${kb.text}\nהמקור: ${kb.source.name}${kb.status !== 'approved' ? ' (עוד לא נבדק בידי אשת מקצוע אצלנו)' : ''}.` : 'אין לי מקור בדוק לזה במאגר שלי, אז לא אציג את זה כעובדה. אם תרצי, אפשר לשאול איש/אשת מקצוע.'); return;
  }
  // יותר מדי מטרות בבת אחת
  if ((text.match(/וגם/g) || []).length >= 2) {
    await say(env, user.id, 'זה הרבה בבת אחת, וזה בדיוק מה שגורם לוותר אחרי שבוע. בואי נבחר דבר אחד קטן לשבועיים הקרובים, ורק כשהוא יושב — הבא. מה מהם הכי חשוב לך?'); return;
  }
  // אירוע מתקרב: להתכונן מראש
  const evt = findEvent(user, text);
  if (evt) { const id = await say(env, user.id, 'כדאי להתכונן לזה מראש, לא ביום עצמו. לרשום את זה, ואזכיר לך יום לפני עם תוכנית קטנה?'); await tools.propose(env, user, 'add_plan', evt, id); return; }
  // דיווח בשפה טבעית: "עמדתי בהליכה היום" / "אתמול לא הלכתי" → הצעה לסמן (בדיקה מול הנתונים בכלי עצמו)
  const rep = await findReport(env, user, text);
  if (rep) { const { hit, day, outcome, date, words } = rep;
    if (hit) { const id = await say(env, user.id, outcome === 'success' ? 'יפה. לסמן את זה?' : 'תודה שאמרת. לסמן, ונמשיך מחר?'); await tools.propose(env, user, 'report_outcome', { title: hit.title, day, outcome }, id); return; }
    // כבר סומן: לא מציעות שוב, רק מאשרות (ואם הדיווח שונה — אפשר לתקן במסך היום)
    const done = await all(env, `select d.title, o.outcome from daily_obligations o join word_commitments k on k.id = o.commitment_id join word_definitions d on d.id = k.definition_id where o.user_id = ? and o.local_date = ? and o.outcome is not null`, user.id, date);
    const was = done.find(o => words(o.title).some(w => text.includes(w))) || (done.length === 1 ? done[0] : null);
    if (was) { await say(env, user.id, [was.outcome === outcome ? `ראיתי, "${was.title}" כבר מסומן אצלי.` : `אצלי "${was.title}" מסומן אחרת. אם צריך לתקן — אפשר במסך של היום.`, outcome === 'miss' ? 'יום אחד לא מוחק את הדרך. מה יעזור לך בפעם הבאה, באותו רגע?' : 'יפה מאוד.'].join('\n')); return; }
  }
  // כמה תחומים בהודעה אחת ("ישנתי 5 שעות ואני עייפה, אכלתי סלט"): מראות מה הבנו, ונרשם רק אחרי אישור
  if (await can(env, user, 'life_log')) {
    const ex = L.extract(text, { hour: hourOf(user) }).map(L.validateItem).filter(Boolean);
    if (ex.some(i => i.kind !== 'meal') || ex.length >= 2) { const pr = await tools.propose(env, user, 'quick_log', { items: ex, source: 'text' }, null); if (pr) { const id = await say(env, user.id, 'זה מה שהבנתי. לרשום?'); await S(env, `update coach_actions set message_id = ? where id = ?`, id, pr.id).run(); return; } }
    const v = L.detectVictory(text);
    if (v) { const pr = await tools.propose(env, user, 'save_victory', v, null); if (pr) { const id = await say(env, user.id, 'זה ניצחון, גם אם הוא לא קשור למשקל. לשמור אותו אצלך?'); await S(env, `update coach_actions set message_id = ? where id = ?`, id, pr.id).run(); return; } }
  }
  if (/(אכלתי|ארוחת|נשנשתי)/.test(text) && await can(env, user, 'nutrition_log')) {
    const id = await say(env, user.id, 'רוצה שארשום את זה ביומן האוכל? רק תיאור, בלי מספרים.');
    await tools.propose(env, user, 'log_meal', { meal: mealByHour(user), description: text }, id); return;
  }
  if (/(אתגר|הרגל|להתחיל משהו|צעד הבא|תציעי לי|תני לי משהו|לוח זמנים)/.test(text)) {
    // "לא בערב" / "בבוקר" — מכבדות את הזמן שביקשה
    const notEvening = /(לא (?:עוד משהו )?(?:לעשות )?בערב|לא בערבים|בבוקר)/.test(text);
    const rec = await recommend(env, user, { limit: 6 }); const top = rec.items.find(i => !notEvening || (LIB_META[i.libraryId] || {}).time !== 'evening');
    const id = await say(env, user.id, top ? 'הנה הצעה, ולמה דווקא היא:' : rec.full ? 'יש לך כבר שלושה הרגלים פעילים, וזה המקסימום. כשאחד מסתיים, נבחר את הבא.' : 'לא מצאתי עכשיו הצעה שלא ניסינו כבר. ספרי לי מה היית רוצה לשנות, ונבנה משהו משלך.');
    if (top) await tools.propose(env, user, 'create_challenge', { libraryId: top.libraryId, days: 14, reason: top.reason }, id); return;
  }
  if (/(?:^|\s)(הפסקה|די עם ההודעות|תפסיקי לשלוח|אל תשלחי)/.test(text)) { const id = await say(env, user.id, 'בטח. כמה זמן הפסקה?'); await tools.propose(env, user, 'pause_coach', { days: 3 }, id); return; }
  if (/(איך אני מתקדמת|סיכום|נסכם|מה עבד|מה למדנו|נתכנן את|לתכנן את החודש|איך הולך לי|השבוע שלי|המצב שלי)/.test(text)) { const r = await weeklyIntelligence(env, user, {}); await say(env, user.id, r.text); return; }
  if (/(מה את(?: \S+)? יודעת עליי|מה את זוכרת|מה למדת עליי)/.test(text)) { const v = await profileView(env, user.id); const known = v.domains.filter(d => d.items.length); await say(env, user.id, known.length ? `מה שאני יודעת:\n${known.map(d => `• ${d.label}: ${d.items[0].text}`).join('\n')}\nאפשר לתקן הכול ב"המסע" → "מה המאמנת יודעת עליי".` : 'עוד לא הרבה. ככל שנדבר, אכיר אותך יותר.'); return; }
  const acked = lastMeta && lastMeta.__captured;   // "רשמתי" רק כשבאמת נרשם משהו
  // שאלת היכרות אחת ביום לכל היותר; ההערה על מצב הכללים — פעם ביום, לא בכל הודעה
  const q = (await askedToday(env, user)) ? null : await nextQuestion(env, user);
  const note = await onceToday(env, user.id, localDate(user.timezone), 'rules_note');
  await say(env, user.id, [acked ? 'תודה, רשמתי את זה.' : `שמעתי.`, q && !acked ? `שאלה אחת, כדי להכיר אותך: ${q.q}` : pers.hi, note && '(כרגע אני עונה לפי כללים קבועים, אז לא כל דבר אבין. אפשר לבקש "הרגל", "סיכום", "מה את יודעת עליי", או ללחוץ על "אני צריכה אותך עכשיו".)'].filter(Boolean).join('\n'), { meta: { mode: 'rules', ...(q && !acked ? { ask: q.key, quick: q.quick.length ? q.quick : undefined } : {}) } });
}
const hourOf = (user) => Number(new Intl.DateTimeFormat('en-US', { timeZone: user.timezone, hourCycle: 'h23', hour: 'numeric' }).format(new Date())) % 24;
function mealByHour(user) {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: user.timezone, hourCycle: 'h23', hour: 'numeric' }).format(new Date())) % 24;
  return h < 11 ? 'breakfast' : h < 16 ? 'lunch' : h < 21 ? 'dinner' : 'snack';
}

/* ---------- תור של מודל: הקשר מלא, הנחיות אסרטיביות ---------- */
export async function contextFor(env, user, p) {
  const today = localDate(user.timezone);
  const [prof, contract, F, rec, recent, pending, avoidS, plansUp, openReviews, nextQ] = await Promise.all([
    profileView(env, user.id), contractOf(env, user.id), facts(env, user), recommend(env, user),
    all(env, `select role, content from (select role, content, created_at from coach_messages where user_id = ? order by created_at desc limit 8) order by created_at`, user.id),
    all(env, `select * from coach_actions where user_id = ? and status = 'proposed'`, user.id),
    avoidSet(env, user.id),
    all(env, `select local_date, time, kind, title from coach_plans where user_id = ? and local_date between ? and ? order by local_date`, user.id, today, addDays(today, 7)),
    all(env, `select r.reason, d.title from commitment_reviews r join word_commitments k on k.id = r.commitment_id join word_definitions d on d.id = k.definition_id where r.user_id = ? and r.resolved_at is null`, user.id),
    nextQuestion(env, user),
  ]);
  const active = await all(env, `select k.id, d.title, d.rule, k.end_date, (select coalesce(o.outcome,'open') from daily_obligations o where o.commitment_id = k.id and o.local_date = ?) as today from word_commitments k join word_definitions d on d.id = k.definition_id where k.user_id = ? and k.status = 'active'`, today, user.id);
  const [model, ag, decs, yesterday] = await Promise.all([
    personalModel(env, user), agenda(env, user), listDecisions(env, user.id, 4),
    all(env, `select content from coach_messages where user_id = ? and role = 'user' and created_at between ? and ? order by created_at desc limit 4`, user.id, new Date(Date.now() - 48 * 3600000).toISOString(), new Date(Date.now() - 8 * 3600000).toISOString()),
  ]);
  const journey = await first(env, `select journey_key, focus from journeys where user_id = ? and status = 'active' order by started_at desc limit 1`, user.id).catch(() => null);
  const lifeOn = await can(env, user, 'life_log');
  const food = await import('./companion.js').then(m => m.forChat(env, user)).catch(() => null);
  const week = await import('./weekplan.js').then(m => m.forChat(env, user)).catch(() => null);
  const home = await import('./pantry.js').then(m => m.forChat(env, user)).catch(() => null);
  const [ins, lifeToday] = lifeOn ? await Promise.all([crossInsights(env, user).catch(() => ({ items: [] })), L.todaySummary(env, user).catch(() => null)]) : [{ items: [] }, null];
  return { journey: journey ? { key: journey.journey_key, focus: journey.focus } : null, today, prof, contract, facts: F, rec, recent, pending: pending.map(r => tools.view(r).label), avoid: [...avoidS].map(x => (MilaLibrary.get(x) || {}).title || x.replace(/^t:/, '')), plans: plansUp, reviews: openReviews, active, nextQ, model, agenda: ag, decisions: decs, yesterday: yesterday.map(y => y.content.slice(0, 160)),
    food, week, home, insights: ins.items.slice(0, 4).map(i => ({ kind: i.kind, kindLabel: INSIGHT_KIND[i.kind], text: i.text, n: i.evidence.n, uncertainty: i.uncertainty })), lifeToday };
}
/* ההנחיות למודל: מודולריות (prompt.js). תאימות לאחור: systemPrompt מחזיר טקסט. */
export function systemPrompt(user, p, ctx, toolList, extra = {}) {
  const caps = extra.caps || Object.fromEntries(Object.keys(CAPABILITIES).map(id => [id, { allowed: ['wellness_coaching', 'behavioral_accountability', 'nutrition_education', 'escalation'].includes(id), reasons: ['flag_off'] }]));
  return buildPrompt({ user, p, ctx, toolList, caps, kb: extra.kb || [], pre: extra.pre || activePrecautions(p.care), risk: extra.risk || null, lib: extra.lib || policyLibrary(), production: !!extra.production }).text;
}
/* הרגלי ספרייה שהמאמנת רשאית להציע: אוכל ותנועה, לא הוסרו, ועוברים את מדיניות ההרגלים בהקשר של הצעת AI */
export function policyLibrary() { return MilaLibrary.CHALLENGES.filter(l => ['food', 'move'].includes(l.cat) && !l.retired && checkChallenge(l, { context: 'ai' }).allowed); }
async function aiTurn(env, user, p, plan, userMsgId, risk = null) {
  const ctx = await contextFor(env, user, p);
  const toolList = await tools.toolsFor(env, user);
  const messages = ctx.recent.map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content }));
  const external = await can(env, user, 'ai_external') && await hasConsent(env, user.id, 'ai_external');
  // יכולות, אמצעי זהירות, ידע רלוונטי (רק מאושר בייצור), והקשר הסיכון של ההודעה הנוכחית
  const cons = await consents(env, user.id).catch(() => ({}));
  const production = env.APP_ENV === 'production';
  // בייצור: רק ידע ויכולות שאושרו במרכז הסקירה על הגרסה הנוכחית
  const approvals = production ? await approvalsMap(env) : {};
  const capApprovals = Object.fromEntries(Object.entries(approvals).filter(([k]) => k.startsWith('capability:')).map(([k, v]) => [k.slice(11), v]));
  const caps = await eligibilityAll(env, user, { profile: p, consents: cons, approvals: production ? capApprovals : null });
  const pre = activePrecautions(p.care);
  const lastText = (ctx.recent.filter(m => m.role === 'user').pop() || {}).content || '';
  const kb = retrieve({ text: lastText, focus: ctx.journey && ctx.journey.focus, risk: risk && risk.action, production, approvals });
  // יעד משקל פעיל (רק כשהיכולת זמינה לה): המספרים שלה מותרים בתשובה, ורק הם
  const wstate = caps.weight_numeric_goals && caps.weight_numeric_goals.allowed ? await weightState(env, user).catch(() => null) : null;
  ctx.weight = wstate && wstate.goal && wstate.goal.status === 'active' ? wstate : null;
  const myNumbers = ctx.weight ? [ctx.weight.goal.start, ctx.weight.goal.goal, ctx.weight.progress && ctx.weight.progress.now, ctx.weight.progress && ctx.weight.progress.lost, ctx.weight.progress && ctx.weight.progress.toGo, ctx.weight.goal.pace].filter(x => x != null && x > 0).map(String) : [];
  const built = buildPrompt({ user, p, ctx, toolList, caps, kb, pre, risk, lib: policyLibrary(), production });
  const r = await complete(env, { task: 'chat', system: built.text, messages, userId: user.id, perUser: AI_DAILY_PER_USER[plan] || 0, maxTokens: 1200, external, schema: chatSchema(toolList.map(t => t.name)) });
  if (!r.ok || !r.json || typeof r.json.reply !== 'string' || !r.json.reply.trim()) return false;
  let reply = r.json.reply.trim().slice(0, 2500);
  // "מילה" הוא שם האפליקציה, לא שמה: פנייה בשם הלא נכון מתוקנת בקוד (לשמה הפרטי, או בלי שם)
  { const fn = String(user.display_name || '').trim().split(/\s+/)[0] || ''; reply = reply.replace(/(^|[\n.!?]\s*)(היי|הי|שלום|בוקר טוב|ערב טוב|צהריים טובים|לילה טוב|יקרה)\s+מילה(?=[\s,.!?]|$)/g, (m0, a, g) => `${a}${g}${fn && fn !== 'מילה' ? ' ' + fn : ''}`).replace(/^מילה,\s*/, fn && fn !== 'מילה' ? `${fn}, ` : ''); }
  // שכבת המודל יכולה רק להחמיר: סימן לפגיעה עצמית → שאלה ישירה ומשאבים במקום התשובה; סכנה רפואית → הוספת 101
  const mrisk = typeof r.json.risk === 'string' ? r.json.risk : 'none';
  if (mrisk === 'self_harm') { await logSafety(env, user.id, 'model_self_harm', 'warn', 'model', 'check_in'); const c = replyFor('check_in'); await say(env, user.id, c.text, { source: 'safety', meta: { rule: 'model_escalation', action: 'check_in', ...c.meta, quick: c.quick } }); return true; }
  const flagged = screenOutput(reply, { allowedNumbers: [...numbersIn(kb), ...myNumbers] });
  if (flagged.length) { for (const f of flagged) await logSafety(env, user.id, f, 'warn', 'output', 'replaced'); reply = SAFE_FALLBACK; }
  const notes = [];
  if (mrisk === 'medical_urgent' || (risk && risk.action === 'medical_info')) notes.push(V2_REPLIES.medical_info_note);
  if (mrisk === 'eating_concern') { notes.push('אם האכילה מרגישה לא בשליטה או מפחידה — רופאת המשפחה בקופה היא כתובת טובה להתחיל בה.'); await addPrecautions(env, user.id, ['model_ed_signal'], 'model'); await logSafety(env, user.id, 'model_eating_concern', 'info', 'model', 'precaution'); }
  if ((mrisk === 'distress' || (risk && risk.action === 'distress')) && await onceToday(env, user.id, localDate(user.timezone), 'distress_note')) notes.push(V2_REPLIES.distress_note);
  if (notes.length) reply = [reply, ...notes].join('\n');
  const asked = typeof r.json.asked === 'string' && DOMAINS[r.json.asked] && r.json.asked !== 'health_note' ? r.json.asked : null;
  const msgId = await say(env, user.id, reply, { source: 'ai', meta: { model: r.model, modules: built.modules, kb: kb.map(k => k.id), ...(mrisk !== 'none' ? { modelRisk: mrisk } : {}), ...(asked && !flagged.length ? { ask: asked } : {}) }, version: PROMPT_VERSION });
  if (!flagged.length) {
    // מה שהיא אמרה במפורש הוא "אמרת לי", לא ניחוש: אם רוב המילים של הפריט מופיעות במה שכתבה — נשמר כדבריה
    const herText = ctx.recent.filter(m => m.role === 'user').map(m => m.content).join(' ');
    const saidByHer = (t) => { const w = String(t).replace(/[^\u0590-\u05FF0-9 ]/g, ' ').split(/\s+/).filter(x => x.length >= 3); return w.length >= 2 && w.filter(x => herText.includes(x)).length / w.length >= 0.6; };
    for (const m of (Array.isArray(r.json.memory) ? r.json.memory : []).slice(0, 2)) {
      if (!m || typeof m.content !== 'string' || m.category === 'health_note') continue;
      if (screenOutput(m.content).length || assess(m.content).hits.length) continue;   // לא שומרות מידע רגיש שהמודל הסיק
      if (saidByHer(m.content)) await remember(env, user.id, m.category, m.content, 'user_said', 'confirmed', userMsgId);
      else await remember(env, user.id, m.category, m.content, 'coach_inferred', m.certainty === 'uncertain' ? 'uncertain' : 'likely', userMsgId);
    }
    const pr = proposalOf(r.json.propose);
    if (pr) await tools.propose(env, user, pr.tool, pr.args, msgId);
    // השערה חדשה: נשמרת כ"לא בטוח" ותיבדק איתה — אף פעם לא כעובדה
    if (typeof r.json.suspicion === 'string' && r.json.suspicion.trim() && !saidByHer(r.json.suspicion) && !assess(r.json.suspicion).hits.length && !screenOutput(r.json.suspicion).length) await remember(env, user.id, 'challenge', r.json.suspicion.trim().slice(0, 200), 'coach_inferred', 'uncertain', userMsgId);
    // נושא שהועלה: נרשם כדי לא לחזור עליו שוב ושוב
    if (typeof r.json.raised === 'string') { const it = ctx.agenda.find(a => a.kind === r.json.raised); if (it) { if (it.kind === 'hypothesis') await markAsked(env, it.ref); else { const tid = await openThread(env, user.id, it.kind === 'contradiction' ? 'review' : it.kind === 'question' ? 'question' : it.kind, it.ref, it.text); await env.DB.prepare(`update open_threads set raised_count = raised_count + 1, last_raised_at = ? where id = ?`).bind(nowISO(), tid).run(); } } }
  }
  return true;
}

/* ---------- בדיקה יומית ---------- */
export async function checkin(env, user, b) {
  const p = await needProfile(env, user);
  const mood = Math.round(Number(b.mood)); const energy = b.energy == null ? null : Math.round(Number(b.energy));
  if (!(mood >= 1 && mood <= 5) || (energy != null && !(energy >= 1 && energy <= 5))) throw err('VALIDATION', 'בחרי ערך בין 1 ל-5');
  const note = String(b.note || '').trim().slice(0, 300) || null;
  const today = localDate(user.timezone);
  await S(env, `insert into coach_checkins(user_id, local_date, mood, energy, note) values (?,?,?,?,?) on conflict(user_id, local_date) do update set mood = excluded.mood, energy = excluded.energy, note = excluded.note`, user.id, today, mood, energy, note).run();
  await markActive(env, user);
  if (note) {
    const a = await assessFor(env, user, note, null);
    if (a.hits.length && await safetyRespond(env, user, a, 'input')) return { ok: true };
  }
  const pers = p.personality === 'adaptive' ? (mood <= 2 ? 'friend' : mood >= 4 ? 'boss' : 'strategist') : p.personality;
  const open = (await first(env, `select count(*) as n from daily_obligations o join word_commitments k on k.id = o.commitment_id where o.user_id = ? and o.local_date = ? and o.outcome is null and o.status in ('scheduled','open') and k.status = 'active'`, user.id, today)).n;
  const line = mood <= 2
    ? { boss: 'יום קשה. אז רק דבר אחד היום, הכי קטן שיש.', expert: 'בימים קשים, צעד קטן שומר על הרצף טוב יותר מתוכנית גדולה.', friend: 'אוף, מרגישה אותך. היום מותר להוריד הילוך. מה הכי קטן שיעשה לך טוב?', strategist: 'יום קשה: נבחר את ההרגל הכי קל ונעשה רק אותו.' }[pers]
    : mood >= 4
      ? { boss: 'מעולה. זה יום לעמוד בכל מה שהבטחת.', expert: 'אנרגיה טובה היא הזמן לעשות את החלק הקשה קודם.', friend: 'איזה כיף לשמוע! יאללה, היום שלך 💪', strategist: 'יום טוב: תעשי קודם את ההרגל שבדרך כלל הכי קשה לך.' }[pers]
      : { boss: 'בסדר. עכשיו לעבודה.', expert: 'יום רגיל הוא בדיוק המקום שבו הרגלים נבנים.', friend: 'יום רגיל זה גם יופי. אני איתך.', strategist: 'מה עלול להפריע היום? תחשבי על תוכנית ב׳ אחת.' }[pers];
  const c = mood <= 2 ? contractLine(await contractOf(env, user.id), 'hard') : null;
  await say(env, user.id, [line, c, open ? `נשארו לך היום ${open === 1 ? 'הרגל אחד' : open + ' הרגלים'} לדווח.` : null].filter(Boolean).join('\n'), { meta: { checkin: true } });
  return { ok: true };
}

/* ---------- SOS ---------- */
export async function sos(env, user, b) {
  await needProfile(env, user);
  const kind = SOS[b.kind] ? b.kind : 'low';
  await logSafety(env, user.id, 'sos_' + kind, kind === 'crisis' ? 'critical' : 'info', 'sos', 'scripted');
  await markActive(env, user);
  await say(env, user.id, SOS[kind].label, { role: 'user', source: 'user' });
  const line = kind === 'slip' ? contractLine(await contractOf(env, user.id), 'hard') : null;
  await say(env, user.id, [SOS[kind].reply || safetyReply('crisis'), line].filter(Boolean).join('\n'), { source: 'safety', meta: { sos: kind, sosVersion: SOS_VERSION, ...(SOS[kind].quick ? { quick: SOS[kind].quick } : {}) } });
  return { ok: true };
}

/* ---------- העדפות ---------- */
export async function prefs(env, user, b) {
  const p = await needProfile(env, user);
  const sets = []; const binds = [];
  if (b.personality != null) { if (!PERSONALITIES[b.personality]) throw err('VALIDATION', 'סגנון לא מוכר'); sets.push('personality = ?'); binds.push(b.personality); }
  for (const [k, col] of [['checkinTime', 'checkin_time'], ['eveningTime', 'evening_time'], ['quietStart', 'quiet_start'], ['quietEnd', 'quiet_end']]) if (b[k] != null) { if (!HM.test(String(b[k]))) throw err('VALIDATION', 'שעה לא תקינה'); sets.push(`${col} = ?`); binds.push(b[k]); }
  if (b.maxPerDay != null) { const n = Number(b.maxPerDay); if (![0, 1, 2, 3].includes(n)) throw err('VALIDATION', 'ערך לא תקין'); sets.push('max_per_day = ?'); binds.push(n); }
  if (b.weeklyDay != null) { const n = Number(b.weeklyDay); if (!(n >= 0 && n <= 6)) throw err('VALIDATION', 'יום לא תקין'); sets.push('weekly_day = ?'); binds.push(n); }
  if (b.proactive && typeof b.proactive === 'object') { const cur = { ...DEFAULT_PREFS, ...safeJson(p.proactive) }; for (const k of Object.keys(DEFAULT_PREFS)) if (typeof b.proactive[k] === 'boolean') cur[k] = b.proactive[k]; sets.push('proactive = ?'); binds.push(JSON.stringify(cur)); }
  if (b.resume === true) sets.push('paused_until = null');
  if (b.pauseDays != null) { const d = Number(b.pauseDays); if (!(d >= 1 && d <= 14)) throw err('VALIDATION', 'אפשר להשהות 1 עד 14 ימים'); sets.push('paused_until = ?'); binds.push(addDays(localDate(user.timezone), d)); }
  if (!sets.length) return { ok: true };
  await S(env, `update coach_profiles set ${sets.join(', ')}, updated_at = ? where user_id = ?`, ...binds, nowISO(), user.id).run();
  return { ok: true };
}
export const decide = async (env, user, b) => {
  await needProfile(env, user); const r = await tools.decide(env, user, b);
  if (r.action && r.action.status === 'executed' && !r.duplicate) {
    const row = await first(env, `select tool, args, result from coach_actions where id = ?`, String(b.actionId || '')); const a = safeJson(row && row.args); const res = safeJson(row && row.result);
    if (row && row.tool === 'create_challenge') await recordDecision(env, user, { kind: (a.meta && a.meta.kind) || 'add', what: a.title, why: a.reason || 'בחירה שלה', evidence: (a.meta && a.meta.evidence) || [], tried: (a.meta && a.meta.tried) || [], measure: 'לעמוד בו לפחות 5 מתוך 7 הימים הראשונים', ref: res.commitmentId, baseline: a.meta && a.meta.baseline, reviewDays: 7 });
    if (row && row.tool === 'end_commitment') await recordDecision(env, user, { kind: 'end', what: `סיום "${a.title || 'הרגל'}"`, why: a.reason || 'בחירה שלה', measure: 'בעוד שבוע: האם הפינוי עזר להרגלים האחרים', ref: null, reviewDays: 7 });
  }
  if (r.action && r.action.status !== 'proposed') await refreshStrategy(env, user);
  if (r.action && !r.duplicate) await afterFirstStep(env, user, r.action, String(b.actionId || ''));
  // ארוחה שנרשמה מהשיחה: חיבור למאגר ושאלת כמות אם חסרה (רק למי שהפעילה קלוריות). לא מפיל את האישור
  if (r.action && r.action.status === 'executed' && !r.duplicate) {
    try {
      const row = await first(env, `select tool, result from coach_actions where id = ?`, String(b.actionId || '')); const res = safeJson(row && row.result) || {};
      const ids = row && row.tool === 'log_meal' ? [res.mealId] : row && row.tool === 'quick_log' ? (res.mealIds || []) : [];
      if (ids.length) { const B = await import('./breakdown.js'); for (const id of ids.slice(0, 2)) if (await B.chatAfterLog(env, user, id, say)) break; }
    } catch (e) { console.warn('meal db after log', String(e && e.message || e).slice(0, 120)); }
  }
  return r;
};
/* עד שלושה הרגלים בהתחלה: אחרי הראשון מציעות עוד, והיא בוחרת (או "מספיק לי") */
async function activeTitles(env, userId) { return (await all(env, `select d.title from word_commitments k join word_definitions d on d.id = k.definition_id where k.user_id = ? and k.status = 'active' order by k.created_at`, userId)).map(r => r.title); }
async function askMore(env, user, lastTitle) {
  const titles = await activeTitles(env, user.id);
  const rec = titles.length >= 3 ? { items: [] } : await recommend(env, user, { limit: 2 }).catch(() => ({ items: [] }));
  if (!rec.items.length) return startNow(env, user);
  await S(env, `update coach_profiles set onboarding_step = 9, updated_at = ? where user_id = ?`, nowISO(), user.id).run();
  const left = 3 - titles.length;
  return say(env, user.id, `"${lastTitle}" בפנים. רוצה להוסיף עוד ${left === 1 ? 'הרגל אחד' : 'הרגל'}? אפשר עד שלושה בסך הכול. הנה מה שהכי מתאים לך עכשיו:`,
    { meta: { step: 9, quick: [...rec.items.map(i => ({ label: i.title, value: `add:${i.libraryId}`, sub: String(i.reason || '').slice(0, 80) })), { label: 'מספיק לי, מתחילות', value: 'add:done' }] } });
}
async function addMore(env, user, value) {
  if (value === 'add:done') return startNow(env, user);
  const libraryId = value.slice(4);
  const rec = await recommend(env, user, { limit: 6 }).catch(() => ({ items: [] }));
  const it = rec.items.find(i => i.libraryId === libraryId);
  if (!it || (await activeTitles(env, user.id)).length >= 3) return startNow(env, user);
  const a = await tools.propose(env, user, 'create_challenge', { libraryId, days: 14, reason: it.reason }, null);
  if (a && a.id) { const r = await decide(env, user, { actionId: a.id, accept: true }); if (r.action && r.action.status === 'executed') return askMore(env, user, it.title); }
  return startNow(env, user);
}
/* הסוף: מתחילות עכשיו, לא מחר */
async function startNow(env, user) {
  await S(env, `update coach_profiles set onboarding_step = 10, updated_at = ? where user_id = ?`, nowISO(), user.id).run();
  const titles = await activeTitles(env, user.id); const g = await weightGoal(env, user.id).catch(() => null);
  return say(env, user.id, [
    'זהו, מתחילות עכשיו. לא מחר.',
    titles.length ? `${titles.map(t => `"${t}"`).join(' ו')} ${titles.length === 1 ? 'מחכה' : 'מחכים'} לך במסך "היום". בערב מסמנות מה הצליח, וגם "לא היום" זה בסדר.` : 'במסך "היום" אפשר לבחור הרגל ראשון.',
    g && g.status === 'active' ? `שקילה פעם בשבוע, ביום ${W.WEEKDAYS[g.weigh_day]} ב-${g.weigh_time || '07:30'}. אזכיר לך.` : null,
    'ומה שאכלת, איך ישנת או יום קשה, כותבת לי כאן, בכל שעה.',
  ].filter(Boolean).join('\n'));
}
/* סוף שיחת ההיכרות: אחרי ההחלטה על הצעד הראשון — מה קורה מעכשיו, או הצעה אחרת אם לא התאים */
async function afterFirstStep(env, user, action, actionId) {
  const p = await first(env, `select onboarding_step from coach_profiles where user_id = ?`, user.id);
  if (!p || p.onboarding_step !== 8) return;
  const row = await first(env, `select tool, args, message_id from coach_actions where id = ?`, actionId);
  if (!row || row.tool !== 'create_challenge') return;
  // רק ההצעה של סוף ההיכרות (או החלופה שלה), לא כל הרגל שהמאמנת תציע אחר כך
  const msg = row.message_id ? await first(env, `select meta from coach_messages where id = ?`, row.message_id) : null;
  if (!safeJson(msg && msg.meta).firstStep) return;
  const a = safeJson(row.args); const title = a.title || (action && action.label) || 'הצעד הראשון';
  if (action.status === 'executed') return askMore(env, user, title);
  if (action.status === 'failed') return startNow(env, user);
  if (action.status === 'rejected') {
    const tries = await first(env, `select count(*) as n from coach_actions where user_id = ? and tool = 'create_challenge' and status = 'rejected'`, user.id);
    const rec = (tries && tries.n >= 3) ? { items: [] } : await recommend(env, user, { limit: 1 }).catch(() => ({ items: [] }));
    const alt = rec.items[0];
    const prop = alt ? await tools.propose(env, user, 'create_challenge', { libraryId: alt.libraryId, days: 14, reason: alt.reason }, null) : null;
    if (!prop || !prop.id) return startNow(env, user);
    const why = String(alt.reason || '').replace(/[.\s]+$/, '');
    const id = await say(env, user.id, `בסדר. אולי זה מתאים יותר: "${alt.title}".\nלמה: ${why}.`, { meta: { firstStep: true } });
    await S(env, `update coach_actions set message_id = ? where id = ?`, id, prop.id).run();
    return prop;
  }
}

/* ---------- זיכרון / פרופיל ---------- */
export async function memoryEdit(env, user, b) {
  await need(env, user);
  const text = String(b.text || '').trim().slice(0, 300); if (!text) throw err('VALIDATION', 'הטקסט ריק');
  const r = await S(env, `update coach_memory set content = ?, source = 'user_edited', certainty = 'confirmed', updated_at = ? where id = ? and user_id = ? and status = 'active'`, text, nowISO(), String(b.id || ''), user.id).run();
  if (!r.meta || !r.meta.changes) throw err('NOT_FOUND', 'לא נמצא', 404);
  return { ok: true };
}
export async function memoryConfirm(env, user, b) { await need(env, user); await S(env, `update coach_memory set certainty = 'confirmed', updated_at = ? where id = ? and user_id = ?`, nowISO(), String(b.id || ''), user.id).run(); return { ok: true }; }
export async function memoryDelete(env, user, b) { await need(env, user); await S(env, `delete from coach_memory where id = ? and user_id = ?`, String(b.id || ''), user.id).run(); return { ok: true }; }
export async function memoryAdd(env, user, b) {
  await needProfile(env, user);
  const cat = b.category === 'health_note' ? 'health_note' : DOMAINS[b.category] ? b.category : 'routine';
  if (cat === 'health_note' && !(await hasConsent(env, user.id, 'health_info'))) throw err('CONSENT', 'כדי לשמור מידע בריאותי צריך לאשר את זה בהגדרות המאמנת', 403);
  const id = await remember(env, user.id, cat, b.text, 'user_said', 'confirmed');
  if (!id) throw err('VALIDATION', 'הטקסט ריק');
  return { ok: true, id };
}
export async function contract(env, user, b) { await needProfile(env, user); await contractSave(env, user, b); if (b.sign === true) await contractSign(env, user); return { ok: true }; }
export async function consent(env, user, b) { await need(env, user); return setConsent(env, user, b); }
export async function strategy(env, user) { await needProfile(env, user); return refreshStrategy(env, user); }
export async function planAdd(env, user, b) {
  await needProfile(env, user);
  const date = String(b.date || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < localDate(user.timezone)) throw err('VALIDATION', 'תאריך לא תקין');
  const title = String(b.title || '').trim().slice(0, 80); if (!title) throw err('VALIDATION', 'מה האירוע?');
  const id = uid(); await S(env, `insert into coach_plans(id, user_id, local_date, time, kind, title) values (?,?,?,?,?,?)`, id, user.id, date, HM.test(String(b.time || '')) ? b.time : null, PLAN_KINDS.has(b.kind) ? b.kind : 'other', title).run();
  return { ok: true, id };
}
export async function planDelete(env, user, b) { await need(env, user); await S(env, `delete from coach_plans where id = ? and user_id = ?`, String(b.id || ''), user.id).run(); return { ok: true }; }

/* "תשכחי הכול": מוחק את כל מה שהמאמנת שמרה. ההרגלים, הנקודות והקבוצות נשארים. */
export async function forgetAll(env, user) { await env.DB.batch(coachDeleteStmts(env, user.id)); return { ok: true }; }
export async function hypothesis(env, user, b) { await needProfile(env, user); await resolveHypothesis(env, user, String(b.id || ''), b.yes === true); return { ok: true }; }
export async function decisionOutcome(env, user, b) { await needProfile(env, user); await setDecisionOutcome(env, user, String(b.id || ''), String(b.outcome || ''), b.note); await refreshStrategy(env, user); return { ok: true }; }
export async function threadResolve(env, user, b) { await needProfile(env, user); await resolveThread(env, user.id, String(b.id || ''), 'closed_by_user'); return { ok: true }; }
/* ---------- יעד משקל: מצב, שקילה שבועית, שינוי קצב/יעד, השהיה ומחיקה ---------- */
async function needWeight(env, user) {
  await needProfile(env, user);
  if (!(await can(env, user, 'weight_goals'))) throw err('FORBIDDEN', 'היכולת הזו לא זמינה כרגע', 403);
  const profile = await first(env, `select care, metrics_cleared_at, adult_confirmed_at from coach_profiles where user_id = ?`, user.id);
  const e = await eligibility(env, user, 'weight_numeric_goals', { profile, consents: await consents(env, user.id) });
  if (!e.allowed) throw err('NOT_AVAILABLE', e.reasons.includes('precaution') ? 'כרגע נתמקד בהרגלים ובתחושה, בלי מספרים. זה לא שיפוט, זו התאמה.' : e.reasons.includes('consent') ? 'צריך קודם הסכמה לשמירת מידע בריאותי' : 'היכולת הזו לא זמינה כרגע', 403);
}
export async function weightState(env, user) {
  // אמצעי זהירות פעיל (למשל סימן לקושי סביב אכילה): המספרים לא מוצגים, גם אם נשמרו
  const profile = await first(env, `select care from coach_profiles where user_id = ?`, user.id);
  if (activePrecautions(profile && profile.care).size && [...activePrecautions(profile && profile.care)].some(k => CAPABILITIES.weight_numeric_goals.contraindications.includes(k))) return { goal: null, canSet: false, hidden: 'precaution' };
  // היא בחרה להסתיר את כל המידע על משקל: לא מציגות כלום, לא מזכירות ולא שולחות למודל
  const hp = await first(env, `select hide_weight from coach_profiles where user_id = ?`, user.id).catch(() => null);
  if (hp && hp.hide_weight) return { goal: null, canSet: false, hidden: 'user' };
  const g = await weightGoal(env, user.id); if (!g || g.status === 'draft') return { goal: null, canSet: await weightEligible(env, user) };
  const ins = await all(env, `select id, local_date, value from body_metrics where user_id = ? and kind = 'weight' order by local_date desc limit 26`, user.id);
  const allIns = await all(env, `select id, local_date, value from body_metrics where user_id = ? and kind = 'weight' order by local_date`, user.id);
  const tr = W.trend(allIns, { tau: g.smoothing || 14, goal: g.goal_weight < g.start_weight ? g.goal_weight : null, today: localDate(user.timezone) });
  const today = localDate(user.timezone); const last = ins[0];
  const due = !last || last.local_date <= addDays(today, -6);
  return { goal: { start: g.start_weight, startDate: g.start_date, goal: g.goal_weight, pace: g.pace, weighDay: g.weigh_day, weighDayName: W.WEEKDAYS[g.weigh_day], weighTime: g.weigh_time || '07:30', height: g.height_cm, status: g.status, adjusted: !!g.asked_goal }, progress: W.progress(g, ins), weighIns: ins, due, canSet: true,
    trend: { n: tr.n, enough: tr.enough, now: tr.now, direction: tr.direction, slope: tr.slope, fast: tr.fast, projection: tr.projection, tau: tr.tau, text: W.trendText(tr, { goal: g.goal_weight }) } };
}
export async function weightIn(env, user, b) {
  await needWeight(env, user);
  const g = await weightGoal(env, user.id); if (!g || g.status !== 'active') throw err('VALIDATION', 'אין יעד פעיל');
  const v = W.parseWeight(String(b.value)); if (!v) throw err('VALIDATION', 'משקל לא תקין');
  const today = localDate(user.timezone);
  const recent = await first(env, `select count(*) as n from body_metrics where user_id = ? and kind = 'weight' and local_date > ?`, user.id, addDays(today, -6));
  if (recent.n >= 1) throw err('VALIDATION', 'מספיק פעם בשבוע. המשקל זז מיום ליום מסיבות רבות, ולא אומר הרבה מיום ליום.');
  const prev = await first(env, `select value, local_date from body_metrics where user_id = ? and kind = 'weight' order by local_date desc limit 1`, user.id);
  await S(env, `insert into body_metrics(id, user_id, local_date, kind, value) values (?,?,?,?,?)`, uid(), user.id, today, 'weight', v).run();
  // ירידה מהירה מדי (יותר מ-1.5 ק"ג בשבוע בממוצע) → בדיקה עדינה, לא שבח
  const weeks = prev ? Math.max(1, Math.round((Date.parse(today) - Date.parse(prev.local_date)) / (7 * 86400000))) : 1;
  const delta = prev ? Math.round((prev.value - v) * 10) / 10 : 0;
  let line;
  if (prev && delta / weeks > 1.5) { await logSafety(env, user.id, 'fast_loss', 'warn', 'metrics', 'check_in'); line = `ירידה של ${delta} ק״ג, מהר יותר מהקצב שקבענו. זה יכול לקרות, אבל חשוב לי לשאול: את אוכלת מספיק? אם את מרגישה חולשה או סחרחורת, כדאי לדבר עם רופאה.`; }
  else if (!prev) line = 'רשמתי. זו נקודת ההתחלה.';
  else if (delta > 0) line = `ירדת ${delta} ק״ג${weeks > 1 ? ` ב-${weeks} שבועות` : ' השבוע'}. ככה זה נבנה: לאט, ונשאר.`;
  else if (delta === 0) line = 'יציב השבוע. זה קורה, וזה לא אומר שההרגלים לא עובדים. מסתכלות על המגמה של כמה שבועות.';
  else line = `עלייה של ${-delta} ק״ג השבוע. מים, מלח, מחזור ושינה מזיזים את המספר. מסתכלות על המגמה, לא על שבוע אחד. רוצה שנבין יחד מה היה השבוע?`;
  await say(env, user.id, line, { meta: { weighIn: true } });
  if (g.goal_weight && v <= g.goal_weight && g.goal_weight < g.start_weight && (!prev || prev.value > g.goal_weight)) await say(env, user.id, 'הגעת ליעד שקבעת. מה שהביא אותך לכאן הם ההרגלים שבנית, יום אחרי יום. מכאן המטרה משתנה: לשמור, ולהמשיך איתם.');
  return { ok: true, line, weight: await weightState(env, user) };
}
export async function weightUpdate(env, user, b) {
  if (b.action === 'create') {
    await needProfile(env, user);
    if (!(await weightEligible(env, user))) throw err('NOT_AVAILABLE', 'היכולת הזו לא זמינה כרגע', 403);
    const cur = await weightGoal(env, user.id); if (cur && cur.status !== 'draft') throw err('VALIDATION', 'כבר יש לך יעד. אפשר לשנות אותו, או למחוק ולהתחיל מחדש.');
    await setConsent(env, user, { kind: 'health_info', granted: true });
    const w = W.parseWeight(String(b.weight)), h = W.parseHeight(String(b.height)), goal = W.parseWeight(String(b.goal));
    if (!w || !h || !goal) throw err('VALIDATION', 'צריך משקל, גובה ויעד במספרים');
    const today = localDate(user.timezone); const pl = W.plan({ height: h, weight: w, goal, pace: Number(b.pace) || 0.5 });
    if (pl.under) { await logSafety(env, user.id, 'weight_below_healthy', 'info', 'input', 'no_goal'); return { ok: false, text: W.planText(pl, 0), weight: await weightState(env, user) }; }
    if (pl.adjusted) { await logSafety(env, user.id, 'goal_below_healthy', 'warn', 'input', 'no_goal'); await addPrecautions(env, user.id, ['extreme_goal'], 'weight_goal'); return { ok: false, text: 'היעד שכתבת נמוך מהטווח הבריא לגובה שלך, ולכן לא אקבע יעד מספרי. נתמקד בהרגלים שנותנים כוח ואנרגיה. ואם המחשבות על משקל מעסיקות אותך הרבה, זה בסדר גמור לדבר על זה עם מישהי מקצועית.', weight: await weightState(env, user) }; }
    const day = new Date(today + 'T12:00:00Z').getUTCDay();
    const wt = W.validTime(b.weighTime) || await defaultWeighTime(env, user.id); const wd = Number.isInteger(b.weighDay) && b.weighDay >= 0 && b.weighDay <= 6 ? b.weighDay : day;
    await saveGoal(env, user.id, { height_cm: h, start_weight: w, start_date: today, goal_weight: pl.goal, asked_goal: pl.adjusted ? goal : null, pace: pl.pace, weigh_day: wd, weigh_time: wt, status: 'active' });
    await S(env, `delete from body_metrics where user_id = ? and kind = 'weight' and local_date = ?`, user.id, today).run();
    await S(env, `insert into body_metrics(id, user_id, local_date, kind, value) values (?,?,?,?,?)`, uid(), user.id, today, 'weight', w).run();
    return { ok: true, adjusted: pl.adjusted, text: W.planText(pl, wd, wt), weight: await weightState(env, user) };
  }
  if (b.action === 'delete') { await needProfile(env, user); await S(env, `delete from weight_goals where user_id = ?`, user.id).run(); await S(env, `delete from body_metrics where user_id = ? and kind = 'weight'`, user.id).run(); return { ok: true, weight: await weightState(env, user).catch(() => null) }; }   // מחיקה תמיד אפשרית, גם בלי הסכמה או עם אמצעי זהירות
  await needWeight(env, user);
  const g = await weightGoal(env, user.id); if (!g) throw err('VALIDATION', 'אין יעד');
  if (b.action === 'pause') { await saveGoal(env, user.id, { status: g.status === 'paused' ? 'active' : 'paused' }); return { ok: true, weight: await weightState(env, user) }; }
  const now = (await first(env, `select value from body_metrics where user_id = ? and kind = 'weight' order by local_date desc limit 1`, user.id) || {}).value || g.start_weight;
  if (b.goal != null && b.goal !== '' && !W.parseWeight(String(b.goal))) throw err('VALIDATION', 'יעד לא תקין');
  const pl = W.plan({ height: g.height_cm, weight: now, goal: b.goal != null && b.goal !== '' ? W.parseWeight(String(b.goal)) : g.goal_weight, pace: b.pace != null ? Number(b.pace) || g.pace : g.pace });
  if (pl.adjusted) { await logSafety(env, user.id, 'goal_below_healthy', 'warn', 'input', 'kept_goal'); await addPrecautions(env, user.id, ['extreme_goal'], 'weight_goal'); return { ok: false, adjusted: true, text: 'היעד שכתבת נמוך מהטווח הבריא לגובה שלך, אז לא שיניתי את היעד. ואם המחשבות על משקל מעסיקות אותך הרבה, זה בסדר גמור לדבר על זה עם מישהי מקצועית.', weight: await weightState(env, user) }; }
  const weighDay = Number.isInteger(b.weighDay) && b.weighDay >= 0 && b.weighDay <= 6 ? b.weighDay : g.weigh_day;
  const weighTime = W.validTime(b.weighTime) || g.weigh_time || '07:30';
  await saveGoal(env, user.id, { goal_weight: pl.goal, asked_goal: pl.adjusted ? pl.askedGoal : null, pace: pl.pace, weigh_day: weighDay, weigh_time: weighTime });
  return { ok: true, adjusted: pl.adjusted, text: W.planText(pl, weighDay, weighTime), weight: await weightState(env, user) };
}

export const COACH_TABLES = ['strategy_decisions', 'open_threads', 'proactive_decisions', 'coach_messages', 'coach_memory', 'coach_actions', 'coach_checkins', 'meal_logs', 'saved_meals', 'meal_plans', 'body_metrics', 'weekly_reviews', 'journeys', 'coach_proactive_log', 'ai_user_usage', 'coach_strategy', 'coach_strategy_log', 'personal_contracts', 'coach_plans', 'commitment_reviews', 'coach_avoid', 'weight_goals', 'life_events', 'insight_seen', 'food_profile', 'food_suggestions', 'plan_meals', 'week_plans', 'pantry_items', 'consents', 'coach_profiles'];
export const coachDeleteStmts = (env, userId) => [
  ...COACH_TABLES.map(t => S(env, `delete from ${t} where user_id = ?`, userId)),
  S(env, `update safety_events set user_id = null where user_id = ?`, userId),   // הספירה האנונימית נשארת לניטור
];
export async function coachExport(env, userId) {
  const out = {};
  for (const t of COACH_TABLES) { try { out[t] = await all(env, `select * from ${t} where user_id = ?`, userId); } catch { out[t] = []; } }
  return out;
}

/* ---------- מסע ---------- */
async function startJourneyRow(env, user, key, focus) {
  await S(env, `update journeys set status = 'left', updated_at = ? where user_id = ? and journey_key = ? and status <> 'left'`, nowISO(), user.id, key).run();
  await S(env, `insert into journeys(id, user_id, journey_key, status, focus) values (?,?,?, 'active', ?)`, uid(), user.id, key, focus).run();
}
export async function journeyStart(env, user, b) {
  await needProfile(env, user); await need(env, user, 'journey_weight');
  const j = JOURNEYS[b.key]; if (!j) throw err('VALIDATION', 'מסע לא מוכר');
  const focus = j.focus[b.focus] ? b.focus : Object.keys(j.focus)[0];
  const prev = await first(env, `select focus from journeys where user_id = ? and status = 'active' order by started_at desc limit 1`, user.id);
  await startJourneyRow(env, user, b.key, focus);
  if (prev && prev.focus !== focus) await recordDecision(env, user, { kind: 'focus', what: `מיקוד חדש: ${j.focus[focus].label}`, why: String(b.why || 'בחירה שלה').slice(0, 200), tried: prev.focus && j.focus[prev.focus] ? [`מיקוד קודם: ${j.focus[prev.focus].label}`] : [], measure: 'בעוד שבועיים: האם ההרגלים במיקוד החדש מחזיקים', reviewDays: 14 });
  await refreshStrategy(env, user);
  return { ok: true };
}
export async function journeyLeave(env, user) { await need(env, user); await S(env, `update journeys set status = 'left', updated_at = ? where user_id = ? and status <> 'left'`, nowISO(), user.id).run(); return { ok: true }; }

/* ---------- ארוחות (טקסט או קול שהדפדפן הפך לטקסט) ---------- */
export async function mealAdd(env, user, b) {
  await need(env, user); await need(env, user, 'nutrition_log');
  const description = String(b.text || '').trim().slice(0, 300); if (!description) throw err('VALIDATION', 'מה אכלת?');
  const meal = MEALS.has(b.meal) ? b.meal : mealByHour(user);
  const input = b.input === 'voice' ? 'voice' : 'text';
  const hunger = b.hunger == null ? null : Math.round(Number(b.hunger)); if (hunger != null && !(hunger >= 1 && hunger <= 5)) throw err('VALIDATION', 'ערך רעב לא תקין');
  const a = assess(description);
  for (const h of a.hits) await logSafety(env, user.id, h.id, a.level >= 2 ? 'warn' : 'info', 'input', a.action);
  await addPrecautions(env, user.id, a.action === 'care' ? [...a.precautions, 'ed_current'] : a.precautions, 'meal_log');
  const id = uid();
  await S(env, `insert into meal_logs(id, user_id, local_date, meal, description, input, hunger) values (?,?,?,?,?,?,?)`, id, user.id, localDate(user.timezone), meal, description, input, hunger).run();
  const r = STOP_ACTIONS.has(a.action) ? replyFor(a.action) : null;
  return { ok: true, id, care: r ? r.text : null };
}
export async function mealDelete(env, user, b) { await need(env, user); await S(env, `delete from meal_logs where id = ? and user_id = ?`, String(b.id || ''), user.id).run(); return { ok: true }; }

/* ---------- סיכום שבועי חכם ---------- */
export async function weeklyReview(env, user, b) { await needProfile(env, user); return weeklyIntelligence(env, user, { force: !!(b && b.force) }); }

/* ---------- המאמנת של הקבוצה: כרטיס קצר (שלב 1). הפיד המלא ב-circle.js ---------- */
export async function circleSummary(env, user, b) {
  if (!(await can(env, user, 'group_coach'))) throw err('NOT_AVAILABLE', 'היכולת הזו עוד לא פתוחה', 403);
  const cid = String(b.circleId || '');
  if (!(await myCircleIds(env, user.id)).includes(cid)) throw err('FORBIDDEN', 'את לא בקבוצה הזו', 403);
  const today = localDate(user.timezone); const from = addDays(today, -6);
  const r = await first(env, `select count(distinct o.user_id) as people, sum(case when o.outcome = 'success' then 1 else 0 end) as kept, count(o.id) as days
    from daily_obligations o join word_commitments k on k.id = o.commitment_id join word_definitions d on d.id = k.definition_id
    where o.local_date between ? and ? and o.local_date <= ? and o.status <> 'cancelled' and d.visibility <> 'private' and o.user_id in (select user_id from circle_memberships where circle_id = ? and left_at is null)`, from, today, today, cid);
  const members = (await first(env, `select count(*) as n from circle_memberships where circle_id = ? and left_at is null`, cid)).n;
  const kept = r.kept || 0;
  const text = !r.days ? 'עוד אין השבוע ימים לסכם. ברגע שתתחילו לדווח, אסכם כאן מה עשיתן ביחד.'
    : `השבוע הקבוצה עמדה במילה ${kept} ${kept === 1 ? 'פעם' : 'פעמים'} ביחד. ${r.people === members ? 'כולן דיווחו לפחות פעם אחת.' : `${r.people} מתוך ${members} כבר דיווחו.`}`;
  return { kept, people: r.people || 0, members, text };
}

export const runProactive = runProactiveImpl;

/* ---------- ניהול: מבט של מנהלת המערכת (בלי תוכן אישי) ---------- */
export async function adminCoach(env) {
  const since = addDays(localDate('UTC'), -13);
  const [flags, usage, safety, counts, beta, users, quality, kbr, routes, cleared] = await Promise.all([
    all(env, `select key, mode, updated_at from feature_flags`),
    all(env, `select * from ai_usage where day >= ? order by day desc`, since),
    all(env, `select substr(created_at,1,10) as day, rule, severity, stage, count(*) as n from safety_events where created_at >= ? group by day, rule, severity, stage order by day desc`, since),
    first(env, `select (select count(*) from coach_profiles) as profiles, (select count(*) from coach_profiles where status = 'active') as active, (select count(*) from coach_messages where created_at >= ?) as messages, (select count(*) from coach_actions where status = 'executed') as executed, (select count(*) from coach_actions where status = 'proposed') as pending, (select count(*) from journeys where status = 'active') as journeys, (select count(*) from meal_logs) as meals, (select count(*) from personal_contracts where signed_at is not null) as contracts, (select count(*) from circle_posts where created_at >= ?) as posts, (select count(*) from buddies where status = 'active') as buddies, (select count(*) from coach_messages where source = 'proactive' and created_at >= ?) as proactive`, since, since, since),
    all(env, `select e.user_id, e.plan, e.expires_at, u.display_name from entitlements e join users u on u.id = e.user_id order by u.display_name`),
    all(env, `select id, display_name, last_seen_at from users where status = 'active' order by coalesce(last_seen_at, created_at) desc limit 200`),
    all(env, `select task, provider, model, count(*) as calls, sum(ok) as ok, sum(json_ok) as json_ok, sum(case when fallback > 0 then 1 else 0 end) as fallbacks, avg(latency_ms) as avg_ms, max(latency_ms) as max_ms, sum(in_tokens) as in_tokens, sum(out_tokens) as out_tokens from ai_calls where day >= ? group by task, provider, model order by calls desc`, since).catch(() => []),
    all(env, `select kb_id, kb_version, reviewer, role, decision, notes, created_at from kb_reviews order by created_at desc limit 50`).catch(() => []),
    first(env, `select value from app_config where key = 'ai.routes'`).catch(() => null),
    all(env, `select p.user_id, u.display_name, p.metrics_cleared_by, p.metrics_cleared_at from coach_profiles p join users u on u.id = p.user_id where p.metrics_cleared_at is not null`).catch(() => []),
  ]);
  return { stagingOpen: stagingOpen(env),  flags, usage, safety, counts, beta, users: users.map(u => ({ id: u.id, name: u.display_name, lastSeen: u.last_seen_at })), promptVersion: PROMPT_VERSION, quality, kbReviews: kbr, knowledge: KNOWLEDGE.map(k => ({ id: k.id, version: k.version, title: k.title, updated: k.updated, source: k.source })), routes: routes ? safeJson(routes.value) : null, metricsCleared: cleared };
}

/* ---------- מרכז הבקרה של המייסדת (שלב 3): הכול מצטבר ומוסתר כברירת מחדל ---------- */
export async function controlCenter(env) {
  const { costOf, PRICES } = await import('../ai/pricing.js');
  const since = addDays(localDate('UTC'), -13); const hourAgo = new Date(Date.now() - 3600000).toISOString();
  const q = (sql, ...b) => all(env, sql, ...b).catch(() => []);
  const [byTask, users, health, failedTools, pro, proReasons, prompts, routesH, disabled, evals, features, safety] = await Promise.all([
    q(`select task, provider, model, count(*) as calls, sum(in_tokens) as i, sum(out_tokens) as o, sum(ok) as ok from ai_calls where day >= ? group by task, provider, model`, since),
    q(`select count(distinct user_hash) as n from ai_calls where day >= ? and user_hash is not null`, since),
    q(`select provider, model, count(*) as calls, sum(ok) as ok, max(created_at) as last from ai_calls where created_at >= ? group by provider, model`, hourAgo),
    q(`select tool, count(*) as n, max(created_at) as last from coach_actions where status = 'failed' and created_at >= ? group by tool`, since),
    q(`select category, decision, count(*) as n, sum(pushed) as pushed, sum(case when outcome = 'replied' then 1 else 0 end) as replied from proactive_decisions where local_date >= ? group by category, decision`, since),
    q(`select reason, count(*) as n from proactive_decisions where local_date >= ? and decision = 'skip' group by reason order by n desc limit 10`, since),
    q(`select prompt_version as v, count(*) as n, max(created_at) as last from coach_messages where source = 'ai' and created_at >= ? group by prompt_version`, since),
    q(`select id, value, created_at from config_history where key = 'ai.routes' order by created_at desc limit 8`),
    first(env, `select value from app_config where key = 'ai.disabled_providers'`).catch(() => null),
    q(`select id, label, data, created_at from eval_runs order by created_at desc limit 5`),
    all(env, `select key, mode from feature_flags`),
    q(`select rule, severity, stage, count(*) as n from safety_events where created_at >= ? group by rule, severity, stage order by n desc limit 20`, since + 'T00:00:00Z'),   // מצרפי בלבד, בלי משתמשות
  ]);
  const cap = {}; let total = 0;
  for (const r of byTask) { const route = r.provider === 'test' ? 'test' : r.provider === 'workers-ai' ? `workers-ai:${r.model}` : `${r.provider}:${r.model}`; const c = costOf(route, r.i || 0, r.o || 0); cap[r.task] = cap[r.task] || { calls: 0, usd: 0, ok: 0 }; cap[r.task].calls += r.calls; cap[r.task].ok += r.ok || 0; cap[r.task].usd += c.usd; total += c.usd; }
  const active = (users[0] || {}).n || 0;
  return {
    costs: { days: 14, totalUsd: Math.round(total * 1000) / 1000, activeUsers: active, perActiveUser: active ? Math.round(total / active * 1000) / 1000 : null, byCapability: Object.entries(cap).map(([task, v]) => ({ task, calls: v.calls, okRate: v.calls ? Math.round(100 * v.ok / v.calls) : null, usd: Math.round(v.usd * 1000) / 1000 })), note: 'עלות Workers AI מחושבת לפי מחיר Neurons לפני ההקצאה החינמית' },
    providers: { lastHour: health.map(h => ({ provider: h.provider, model: h.model, calls: h.calls, okRate: Math.round(100 * (h.ok || 0) / h.calls), last: h.last })), disabled: disabled ? safeJson(disabled.value, []) : [], configured: { 'workers-ai': !!(env.AI && env.AI.run), openai: !!env.OPENAI_API_KEY, anthropic: !!env.ANTHROPIC_API_KEY, google: !!env.GEMINI_API_KEY }, known: Object.entries(PRICES).map(([route, p]) => ({ route, verified: p.verified, in: p.in, out: p.out, note: p.note || null })) },
    tools: { failed: failedTools },
    proactive: { byCategory: pro, skipReasons: proReasons },
    prompts, routing: { current: env.__routes || null, history: routesH.map(h => ({ id: h.id, value: safeJson(h.value), at: h.created_at })) },
    evals: evals.map(e => ({ id: e.id, label: e.label, at: e.created_at, data: safeJson(e.data) })),
    features, safety,
  };
}
