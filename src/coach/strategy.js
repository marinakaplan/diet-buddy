/* אסטרטגיית ליווי אישית, עובדות ודפוסים, המלצות עם "למה עכשיו", ובחינה מחדש אחרי פספוסים חוזרים.
   הכול מחושב מנתונים אמיתיים (דיווחים, בדיקות יומיות, ארוחות, פרופיל). כל עובדה מקבלת מזהה, כדי שתובנות (גם של מודל)
   יוכלו להפנות אליה ושהשרת יוכל לבדוק שהן נשענות על משהו אמיתי. */
import '../../public/js/library.js';
import { uid, nowISO, localDate, addDays } from '../util.js';
import { JOURNEYS, LIB_META, DOMAINS } from './content.js';
import { profileView, contractOf, contractLine } from './profile.js';

const MilaLibrary = globalThis.MilaLibrary;
const S = (env, sql, ...b) => env.DB.prepare(sql).bind(...b);
const first = (env, sql, ...b) => S(env, sql, ...b).first();
const all = async (env, sql, ...b) => (await S(env, sql, ...b).all()).results || [];
const DOW = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const dowOf = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
const short = (s, n = 60) => { const t = String(s || '').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const HARD_EVENING = /(ערב|אחרי העבודה|בלילה|עייפה|אין לי כוח)/;
const HARD_MORNING = /(בוקר|קמה מאוחר|ממהרת בבוקר)/;

/* ---------- עובדות ודפוסים ---------- */
export async function facts(env, user, { days = 7 } = {}) {
  const today = localDate(user.timezone); const from = addDays(today, -days), to = addDays(today, -1);
  const from14 = addDays(today, -14);
  const [words, obs14, checkins, meals, sos, reviews, proactive, prof] = await Promise.all([
    all(env, `select k.id as kid, k.status, k.start_date, k.end_date, d.title, d.library_id,
        sum(case when o.outcome = 'success' then 1 else 0 end) as kept, sum(case when (o.outcome = 'miss' and coalesce(o.resolve_reason,'') <> 'auto_unreported') then 1 else 0 end) as missed, sum(case when o.resolve_reason = 'auto_unreported' then 1 else 0 end) as unreported,
        sum(case when o.outcome = 'excused' then 1 else 0 end) as excused, sum(case when o.outcome is null and o.status <> 'cancelled' then 1 else 0 end) as open, count(o.id) as days
      from word_commitments k join word_definitions d on d.id = k.definition_id join daily_obligations o on o.commitment_id = k.id
      where k.user_id = ? and o.local_date between ? and ? and o.status <> 'cancelled' group by k.id`, user.id, from, to),
    all(env, `select local_date, outcome from daily_obligations where user_id = ? and local_date between ? and ? and (outcome = 'success' or (outcome = 'miss' and coalesce(resolve_reason,'') <> 'auto_unreported'))`, user.id, from14, to),
    all(env, `select local_date, mood, energy from coach_checkins where user_id = ? and local_date between ? and ?`, user.id, from, to),
    all(env, `select local_date, meal, hunger, created_at from meal_logs where user_id = ? and local_date between ? and ?`, user.id, from, to).catch(() => []),
    all(env, `select rule, created_at from safety_events where user_id = ? and stage = 'sos' and created_at > ?`, user.id, new Date(Date.now() - days * 86400000).toISOString()),
    all(env, `select r.reason, r.decision, d.title from commitment_reviews r join word_commitments k on k.id = r.commitment_id join word_definitions d on d.id = k.definition_id where r.user_id = ? and r.created_at > ?`, user.id, new Date(Date.now() - 30 * 86400000).toISOString()),
    all(env, `select kind, responded from coach_proactive_log where user_id = ? and local_date between ? and ?`, user.id, from, today),
    profileView(env, user.id),
  ]);
  const out = [];
  const add = (id, text, data = {}) => out.push({ id, text, ...data });
  let kept = 0, total = 0;
  for (const w of words) {
    const n = (w.kept || 0) + (w.missed || 0); kept += w.kept || 0; total += n;
    if (n) add(`c:${w.kid}`, `"${w.title}": עמדה ${w.kept} מתוך ${n} ימים${w.excused ? `, ${w.excused} ימים חריגים` : ''}${(w.open || 0) + (w.unreported || 0) ? `, ${(w.open || 0) + (w.unreported || 0)} בלי דיווח (לא ידוע — לא כישלון)` : ''}.`, { kind: 'commitment', kid: w.kid, title: w.title, libraryId: w.library_id, kept: w.kept || 0, n, rate: n ? (w.kept || 0) / n : null });
  }
  add('total', total ? `בסך הכול עמדה במילה ב-${kept} מתוך ${total} ימים שדווחו.` : 'אין עדיין ימים שדווחו בתקופה הזו.', { kind: 'total', kept, n: total });
  // יום בשבוע (14 יום): רק כשיש מספיק נתונים
  if (obs14.length >= 8) {
    const per = Array.from({ length: 7 }, () => ({ k: 0, m: 0 }));
    for (const o of obs14) per[dowOf(o.local_date)][o.outcome === 'success' ? 'k' : 'm']++;
    const worst = per.map((x, i) => ({ i, ...x, n: x.k + x.m })).filter(x => x.n >= 2 && x.m >= 2).sort((a, b) => b.m / b.n - a.m / a.n)[0];
    if (worst && worst.m / worst.n >= 0.6) add(`dow:${worst.i}`, `ביום ${DOW[worst.i]} פספסה ${worst.m} מתוך ${worst.n} בשבועיים האחרונים.`, { kind: 'dow', day: worst.i });
  }
  // מצב רוח מול עמידה
  if (checkins.length >= 3) {
    const byDay = Object.fromEntries(obs14.reduce((m, o) => { const c = m.get(o.local_date) || { k: 0, m: 0 }; c[o.outcome === 'success' ? 'k' : 'm']++; return m.set(o.local_date, c); }, new Map()));
    const low = checkins.filter(c => c.mood && c.mood <= 2), high = checkins.filter(c => c.mood && c.mood >= 4);
    const rate = (arr) => { let k = 0, n = 0; for (const c of arr) { const d = byDay[c.local_date]; if (d) { k += d.k; n += d.k + d.m; } } return n ? k / n : null; };
    const rl = rate(low), rh = rate(high);
    add('checkins', `עשתה ${checkins.length} בדיקות יומיות. מצב רוח ממוצע ${(checkins.reduce((s, c) => s + (c.mood || 0), 0) / checkins.length).toFixed(1)} מתוך 5.`, { kind: 'checkins', n: checkins.length });
    if (rl != null && rh != null && low.length >= 2 && rh - rl >= 0.3) add('mood_link', `בימים עם מצב רוח נמוך עמדה ב-${Math.round(rl * 100)}% מהאתגרים, ובימים טובים ב-${Math.round(rh * 100)}%.`, { kind: 'mood_link' });
  }
  // ארוחות: רק דפוסים של זמן ורעב. בלי כמויות ובלי שיפוט
  if (meals.length >= 3) {
    const late = meals.filter(m => { const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: user.timezone, hourCycle: 'h23', hour: 'numeric' }).format(new Date(m.created_at))) % 24; return h >= 21 || h < 4; }).length;
    const daysWithBreakfast = new Set(meals.filter(m => m.meal === 'breakfast').map(m => m.local_date)).size;
    const daysLogged = new Set(meals.map(m => m.local_date)).size;
    const hungry = meals.filter(m => m.hunger && m.hunger >= 4).length;
    add('meals', `רשמה ${meals.length} ארוחות ב-${daysLogged} ימים.`, { kind: 'meals', n: meals.length });
    if (late >= 2) add('meals_late', `${late} מהארוחות שנרשמו היו אחרי 21:00.`, { kind: 'meals_late' });
    if (daysLogged >= 3 && daysWithBreakfast <= daysLogged / 3) add('meals_breakfast', `ארוחת בוקר נרשמה רק ב-${daysWithBreakfast} מתוך ${daysLogged} הימים שבהם רשמה אוכל.`, { kind: 'meals_breakfast' });
    if (hungry >= 2) add('meals_hungry', `ב-${hungry} ארוחות סימנה שהגיעה רעבה מאוד.`, { kind: 'meals_hungry' });
  }
  if (sos.length) add('sos', `ביקשה עזרה מיידית ${sos.length} ${sos.length === 1 ? 'פעם' : 'פעמים'} השבוע.`, { kind: 'sos' });
  for (const r of reviews) if (r.reason) add(`review:${r.title}`, `על "${r.title}" אמרה שזה לא עבד כי: ${r.reason}.`, { kind: 'review' });
  if (proactive.length >= 3) { const resp = proactive.filter(p => p.responded).length; add('proactive', `ענתה ל-${resp} מתוך ${proactive.length} פניות יזומות.`, { kind: 'proactive' }); }
  // סתירה: אמרה שערב קשה, ויש לה אתגר של ערב שלא עובד
  const hardText = prof.domains.filter(d => ['challenge', 'routine', 'work'].includes(d.key)).flatMap(d => d.items.map(i => i.text)).join(' ');
  for (const f of out.filter(f => f.kind === 'commitment' && f.n >= 3 && f.rate < 0.5)) {
    const time = (LIB_META[f.libraryId] || {}).time;
    if (time === 'evening' && HARD_EVENING.test(hardText)) add(`contra:${f.kid}`, `אמרה שהערבים קשים לה, ו"${f.title}" הוא אתגר של ערב. עמדה בו ${f.kept} מתוך ${f.n}.`, { kind: 'contradiction', kid: f.kid });
    if (time === 'morning' && HARD_MORNING.test(hardText)) add(`contra:${f.kid}`, `אמרה שהבקרים קשים לה, ו"${f.title}" הוא אתגר של בוקר. עמדה בו ${f.kept} מתוך ${f.n}.`, { kind: 'contradiction', kid: f.kid });
  }
  return { facts: out, enough: total >= 4 || checkins.length >= 3, today, from, to };
}

/* ---------- מה לא להציע שוב ---------- */
export async function avoidSet(env, userId) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const rows = await all(env, `select item from coach_avoid where user_id = ? and (reason <> 'rejected' or created_at > ?)`, userId, since);
  return new Set(rows.map(r => r.item));
}
export const itemKey = (a) => a.libraryId || ('t:' + String(a.title || '').trim().replace(/\s+/g, ' ').toLowerCase());
export async function avoid(env, userId, item, reason) { await S(env, `insert into coach_avoid(user_id, item, reason) values (?,?,?) on conflict(user_id, item) do update set reason = excluded.reason, created_at = excluded.created_at`, userId, item, reason).run(); }

/* ---------- המלצות עם נימוק ---------- */
export async function recommend(env, user, { limit = 3 } = {}) {
  const [j, active, avoidS, prof, f] = await Promise.all([
    first(env, `select focus from journeys where user_id = ? and status = 'active' order by started_at desc limit 1`, user.id),
    all(env, `select d.library_id, d.title from word_commitments k join word_definitions d on d.id = k.definition_id where k.user_id = ? and k.status = 'active'`, user.id),
    avoidSet(env, user.id), profileView(env, user.id), facts(env, user),
  ]);
  if (active.length >= 3) return { full: true, items: [] };
  const focusKey = j && j.focus; const focus = JOURNEYS.healthy_weight.focus[focusKey];
  const have = new Set(active.map(a => a.library_id).filter(Boolean));
  const hardFacts = prof.domains.filter(d => ['challenge', 'routine', 'work', 'sleep'].includes(d.key)).flatMap(d => d.items);
  const hardText = hardFacts.map(i => i.text).join(' ');
  const total = f.facts.find(x => x.id === 'total');
  const struggling = total && total.n >= 4 && total.kept / total.n < 0.5;
  const cands = MilaLibrary.CHALLENGES.filter(c => ['food', 'move'].includes(c.cat) && !c.retired && !have.has(c.id) && !avoidS.has(c.id));
  const scored = cands.map(c => {
    const meta = LIB_META[c.id] || { time: 'any', effort: 2 }; let score = 0; const why = [];
    if (focus && focus.picks.includes(c.id)) { score += 3; why.push(`זה בדיוק במיקוד שבחרת: ${focus.label}`); }
    if (meta.time === 'evening' && HARD_EVENING.test(hardText)) { score -= 4; }
    else if (meta.time !== 'evening' && HARD_EVENING.test(hardText)) { score += 1; const fact = hardFacts.find(i => HARD_EVENING.test(i.text)); if (fact) why.push(`ולא בערב, כי סיפרת: "${short(fact.text)}"`); }
    if (meta.time === 'morning' && HARD_MORNING.test(hardText)) score -= 4;
    if (struggling) { if (meta.effort <= 1) { score += 2; why.push('ובחרתי קטן, כי בימים האחרונים קשה לעמוד בדברים גדולים'); } else score -= 1; }
    else if (meta.effort === 2) score += 1;
    return { libraryId: c.id, title: c.title, rule: c.rule, score, reason: why.join('. ') || 'זה צעד קטן שמתאים למה שסיפרת לי עד עכשיו' };
  }).sort((a, b) => b.score - a.score);
  return { full: false, items: scored.slice(0, limit) };
}

/* ---------- האסטרטגיה ---------- */
export async function buildStrategy(env, user) {
  const today = localDate(user.timezone);
  const [contract, prof, f, rec, j, active, ended, plans, weekly] = await Promise.all([
    contractOf(env, user.id), profileView(env, user.id), facts(env, user), recommend(env, user),
    first(env, `select focus, started_at from journeys where user_id = ? and status = 'active' order by started_at desc limit 1`, user.id),
    all(env, `select k.id, d.title, k.start_date, k.end_date from word_commitments k join word_definitions d on d.id = k.definition_id where k.user_id = ? and k.status = 'active'`, user.id),
    all(env, `select d.title, k.status, (select count(*) from daily_obligations o where o.commitment_id = k.id and o.outcome = 'success') as kept, (select count(*) from daily_obligations o where o.commitment_id = k.id and (o.outcome = 'success' or (o.outcome = 'miss' and coalesce(o.resolve_reason,'') <> 'auto_unreported'))) as n from word_commitments k join word_definitions d on d.id = k.definition_id where k.user_id = ? and k.status in ('completed','ended_early') order by k.end_date desc limit 6`, user.id),
    all(env, `select id, local_date, time, kind, title from coach_plans where user_id = ? and local_date between ? and ? order by local_date`, user.id, today, addDays(today, 7)),
    first(env, `select data from weekly_reviews where user_id = ? order by week_start desc limit 1`, user.id),
  ]);
  const D = Object.fromEntries(prof.domains.map(d => [d.key, d.items]));
  const focus = j && JOURNEYS.healthy_weight.focus[j.focus];
  let w = {}; try { const d = weekly ? JSON.parse(weekly.data) : {}; w = d.sections || d; } catch { w = {}; }
  const byKid = Object.fromEntries(f.facts.filter(x => x.kind === 'commitment').map(x => [x.kid, x]));
  // צעד אחד בכל פעם: אתגר שהתחיל בשבוע האחרון עוד מתבסס — לא מציעות לצדו צעד נוסף
  const settling = active.filter(k => k.start_date && k.start_date > addDays(today, -7)).sort((a, b) => (b.start_date || '').localeCompare(a.start_date || ''))[0] || null;
  const nextActions = settling ? [] : rec.items.map(r => ({ libraryId: r.libraryId, title: r.title, why: r.reason }));
  return {
    goal: (contract && contract.why) || (D.why[0] || {}).text || (focus ? focus.label : null),
    matters: contract && contract.matters, focus: focus ? { key: j.focus, label: focus.label } : null,
    starting: { since: j ? j.started_at.slice(0, 10) : null, notes: ['activity', 'sleep', 'routine', 'work'].flatMap(k => (D[k] || []).slice(0, 1).map(i => `${DOMAINS[k].label}: ${i.text}`)) },
    habits: active.map(k => ({ title: k.title, until: k.end_date, week: byKid[k.id] ? `${byKid[k.id].kept}/${byKid[k.id].n}` : null })),
    barriers: [...(D.challenge || []).map(i => i.text), ...f.facts.filter(x => x.kind === 'review' || x.kind === 'contradiction').map(x => x.text)].slice(0, 5),
    priorities: [focus && focus.label, ...((w.focus && w.focus.text) ? [w.focus.text] : [])].filter(Boolean).slice(0, 2),   // לא יותר משתי עדיפויות בבת אחת
    actions: nextActions, settling: settling ? { title: settling.title, since: settling.start_date } : null,
    attempts: [...(D.history || []).map(i => i.text), ...ended.map(e => `"${e.title}": ${e.kept} מתוך ${e.n}${e.status === 'ended_early' ? ' (הופסק)' : ''}`)].slice(0, 6),
    insights: [...(w.learned || []), ...(w.patterns || [])].map(x => x.text).filter(Boolean).slice(0, 4),
    week: { plans: plans.map(p => ({ id: p.id, date: p.local_date, time: p.time, kind: p.kind, title: p.title })), focus: (w.focus && w.focus.text) || (settling ? `לבסס את "${settling.title}". צעד נוסף רק אחרי שהוא יושב.` : rec.items[0] ? `להתחיל את "${rec.items[0].title}"` : null) },
    enough: f.enough,
    // אסטרטגיה לאורך זמן: העדפות שאמרה, דפוסים מאושרים מול השערות, אירועים קרובים והזדמנויות לתמיכה חברתית
    preferences: ['food', 'communication', 'allergies', 'cooking'].flatMap(k => (D[k] || []).filter(i => i.certainty === 'confirmed').slice(0, 2).map(i => i.text)).slice(0, 5),
    patterns: { confirmed: (D.challenge || []).filter(i => i.certainty === 'confirmed').map(i => i.text).slice(0, 3), hypotheses: [...(D.challenge || []).filter(i => i.certainty !== 'confirmed').map(i => i.text), ...f.facts.filter(x => ['dow', 'mood_link', 'meals_late'].includes(x.kind)).map(x => x.text)].slice(0, 4) },
    upcoming: plans.map(p => `${p.local_date}: ${p.title}`),
    social: await all(env, `select (select count(*) from circle_memberships where user_id = ? and left_at is null) as circles, (select count(*) from buddies where (a_id = ? or b_id = ?) and status = 'active') as buddies`, user.id, user.id, user.id).then(r => r[0] || {}).catch(() => ({})),
    decisions: await decisions(env, user.id, 8),
    openQuestions: [...(await all(env, `select text from open_threads where user_id = ? and resolved_at is null order by created_at limit 4`, user.id).catch(() => [])).map(t => t.text), ...prof.domains.filter(d => !d.items.length && ['why', 'challenge', 'routine', 'work', 'sleep'].includes(d.key)).slice(0, 2).map(d => `עוד לא ידוע: ${d.label}`)].slice(0, 5),
    adjustments: [...f.facts.filter(x => x.kind === 'contradiction').map(x => ({ text: 'להתאים את השעה של האתגר למה שסיפרה', why: x.text })), ...f.facts.filter(x => x.kind === 'commitment' && x.n >= 4 && x.rate < 0.4).map(x => ({ text: `להקטין או להחליף את "${x.title}"`, why: x.text }))].slice(0, 3),
  };
}
/* שומרות גרסה חדשה רק כשמשהו מהותי השתנה, ומתעדות מה */
export async function refreshStrategy(env, user) {
  const s = await buildStrategy(env, user);
  const cur = await first(env, `select version, data from coach_strategy where user_id = ?`, user.id);
  const key = (x) => JSON.stringify({ g: x.goal, f: x.focus && x.focus.key, b: x.barriers, a: (x.actions || []).map(a => a.libraryId), h: (x.habits || []).map(h => h.title) });
  let prev = null; try { prev = cur ? JSON.parse(cur.data) : null; } catch { prev = null; }
  if (cur && prev && key(prev) === key(s)) return { ...s, version: cur.version };
  const version = cur ? cur.version + 1 : 1;
  const change = !prev ? 'נבנתה אסטרטגיה ראשונה' : [
    prev.goal !== s.goal ? 'המטרה עודכנה' : null,
    (prev.focus || {}).key !== (s.focus || {}).key ? `המיקוד עכשיו: ${(s.focus || {}).label || '—'}` : null,
    s.barriers.filter(b => !(prev.barriers || []).includes(b)).map(b => `חסם חדש: ${short(b, 50)}`)[0] || null,
    s.actions.filter(a => !(prev.actions || []).some(p => p.libraryId === a.libraryId)).map(a => `הומלץ: ${a.title}`)[0] || null,
    JSON.stringify(s.habits.map(h => h.title)) !== JSON.stringify((prev.habits || []).map(h => h.title)) ? 'האתגרים הפעילים השתנו' : null,
  ].filter(Boolean).join(' · ') || 'עדכון';
  await env.DB.batch([
    S(env, `insert into coach_strategy(user_id, version, data, source, updated_at) values (?,?,?, 'rules', ?) on conflict(user_id) do update set version = excluded.version, data = excluded.data, updated_at = excluded.updated_at`, user.id, version, JSON.stringify(s), nowISO()),
    S(env, `insert into coach_strategy_log(id, user_id, version, change) values (?,?,?,?)`, uid(), user.id, version, change),
  ]);
  return { ...s, version };
}

/* ---------- בחינה מחדש: 3 פספוסים בשבוע באותו אתגר ---------- */
export const MISS_REASONS = { time: 'אין לי זמן לזה', energy: 'אין לי כוח בשעה הזו', big: 'זה גדול מדי כרגע', forgot: 'אני שוכחת', irrelevant: 'זה כבר לא מתאים לי' };
export async function dueReview(env, user) {
  const today = localDate(user.timezone);
  const rows = await all(env, `select k.id, d.title, d.library_id, count(o.id) as misses from word_commitments k join word_definitions d on d.id = k.definition_id join daily_obligations o on o.commitment_id = k.id
    where k.user_id = ? and k.status = 'active' and o.outcome = 'miss' and coalesce(o.resolve_reason,'') <> 'auto_unreported' and o.local_date between ? and ? and not exists (select 1 from commitment_reviews r where r.commitment_id = k.id)
    group by k.id having count(o.id) >= 3 order by misses desc limit 1`, user.id, addDays(today, -7), today);
  return rows[0] || null;
}
export async function openReview(env, user, k) {
  const id = uid();
  const ins = await S(env, `insert or ignore into commitment_reviews(id, user_id, commitment_id, misses) values (?,?,?,?)`, id, user.id, k.id, k.misses).run();
  if (!ins.meta || !ins.meta.changes) return null;
  return { id, title: k.title, misses: k.misses, quick: Object.entries(MISS_REASONS).map(([r, l]) => ({ label: l, value: `why:${id}:${r}` })) };
}
/* מה עושות עם התשובה: מוסיפות לרשימת "לא להציע שוב", ומציעות שינוי אמיתי (לא את אותו דבר) */
export async function reviewOptions(env, user, reviewId, reason) {
  const r = await first(env, `select r.*, d.title, d.rule, d.library_id, d.icon from commitment_reviews r join word_commitments k on k.id = r.commitment_id join word_definitions d on d.id = k.definition_id where r.id = ? and r.user_id = ?`, reviewId, user.id);
  if (!r || !MISS_REASONS[reason]) return null;
  await S(env, `update commitment_reviews set reason = ? where id = ?`, MISS_REASONS[reason], reviewId).run();
  await avoid(env, user.id, r.library_id || itemKey({ title: r.title }), 'failed_3');
  const meta = LIB_META[r.library_id] || {};
  const easier = meta.easier || { title: `גרסה קטנה: ${short(r.title, 40)}`, rule: `רק ההתחלה של "${short(r.title, 40)}": חמש דקות, או פעם אחת ביום.`, icon: r.icon || 'leaf' };
  return { review: r, easier, reason, end: reason === 'irrelevant' };
}
export { contractLine };

/* ---------- אסטרטגיה V2: החלטות מנומקות ובדיקה אם עזרו ---------- */
export const DECISION_KIND = { focus: 'שינוי מיקוד', add: 'צעד חדש', end: 'סיום אתגר', ease: 'הקטנה', shift_time: 'שינוי שעה', new_approach: 'גישה חדשה', keep: 'ממשיכות' };
export async function recordDecision(env, user, d) {
  const id = uid(); const today = localDate(user.timezone);
  await S(env, `insert into strategy_decisions(id, user_id, kind, what, why, evidence, tried, measure, ref, baseline, review_on) values (?,?,?,?,?,?,?,?,?,?,?)`,
    id, user.id, DECISION_KIND[d.kind] ? d.kind : 'new_approach', String(d.what || '').slice(0, 200), String(d.why || 'בחירה שלה').slice(0, 300), JSON.stringify((d.evidence || []).slice(0, 5)), JSON.stringify((d.tried || []).slice(0, 5)),
    String(d.measure || 'לבדוק בעוד שבוע אם זה עוזר').slice(0, 200), d.ref || null, d.baseline ? JSON.stringify(d.baseline) : null, addDays(today, d.reviewDays || 7)).run();
  await S(env, `insert into coach_strategy_log(id, user_id, version, change) values (?,?, coalesce((select version from coach_strategy where user_id = ?), 0), ?)`, uid(), user.id, user.id, `${DECISION_KIND[d.kind] || 'החלטה'}: ${String(d.what || '').slice(0, 80)} — למה: ${String(d.why || '').slice(0, 80)}`).run();
  return id;
}
/* מה הנתונים אומרים על החלטה (בלי לקבוע במקומה — היא מאשרת בשיחה) */
export async function decisionEvidence(env, user, dec) {
  if (!dec.ref) return { n: 0, kept: 0, text: 'אין מדד אוטומטי להחלטה הזו' };
  const r = await first(env, `select sum(case when outcome = 'success' then 1 else 0 end) as kept, sum(case when outcome = 'success' or (outcome = 'miss' and coalesce(resolve_reason,'') <> 'auto_unreported') then 1 else 0 end) as n from daily_obligations where commitment_id = ? and local_date >= ?`, dec.ref, dec.created_at.slice(0, 10));
  const n = r.n || 0, kept = r.kept || 0;
  // האם זה עוזר — לא רק האם עמדה: מצב רוח ואנרגיה בבדיקה היומית, שבוע לפני ההחלטה מול מאז
  const start = dec.created_at.slice(0, 10); const wb = async (from, to) => first(env, `select avg(mood) as m, avg(energy) as e, count(*) as c from coach_checkins where user_id = ? and local_date >= ? and local_date < ?`, user.id, from, to);
  const [before, after] = await Promise.all([wb(addDays(start, -7), start), wb(start, addDays(localDate(user.timezone), 1))]).catch(() => [null, null]);
  const delta = before && after && before.c >= 2 && after.c >= 2 ? Math.round(((after.m || 0) - (before.m || 0)) * 10) / 10 : null;
  const feel = delta == null ? '' : delta >= 0.5 ? '; מצב הרוח בבדיקה היומית השתפר' : delta <= -0.5 ? '; מצב הרוח בבדיקה היומית ירד' : '; מצב הרוח בערך אותו דבר';
  return { n, kept, rate: n ? kept / n : null, moodDelta: delta, text: (n ? `מאז ההחלטה: ${kept} מתוך ${n} ימים שדווחו` : 'עוד לא היו ימים מדווחים לבדוק') + feel };
}
export async function setDecisionOutcome(env, user, id, outcome, note) {
  if (!['helped', 'not_helped', 'unclear', 'cancelled'].includes(outcome)) return;
  await S(env, `update strategy_decisions set outcome = ?, outcome_note = ?, reviewed_at = ? where id = ? and user_id = ?`, outcome, note ? String(note).slice(0, 200) : null, nowISO(), id, user.id).run();
}
export async function decisions(env, userId, limit = 10) {
  const rows = await all(env, `select * from strategy_decisions where user_id = ? order by created_at desc limit ?`, userId, limit).catch(() => []);
  const safe = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
  return rows.map(r => ({ id: r.id, kind: r.kind, kindLabel: DECISION_KIND[r.kind], what: r.what, why: r.why, evidence: safe(r.evidence, []), tried: safe(r.tried, []), measure: r.measure, reviewOn: r.review_on, outcome: r.outcome, outcomeNote: r.outcome_note, at: r.created_at }));
}
