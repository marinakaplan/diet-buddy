/* סביבת סימולציה: מריצה את ה-Worker האמיתי (src/index.js) בתוך Node, על SQLite בזיכרון שמחקה את D1,
   עם שעון שאפשר להזיז (30 יום בכמה דקות), cron אמיתי, ולכידת התראות (בלי לשלוח החוצה).
   AI: ספק בדיקה ('test'), בלי AI ('rules'), Workers AI דרך נקודת המדידה של סביבת הבדיקות ('workers-ai-remote'),
   או ספק חיצוני ישיר (רק כשיש מפתח ואישור). */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

/* ---------- שעון ---------- */
const RealDate = Date; let T = RealDate.now();
class SimDate extends RealDate { constructor(...a) { if (a.length === 0) super(T++); else super(...a); } static now() { return T++; } }   // מתקדם במילישנייה בכל קריאה: סדר הודעות יציב
SimDate.UTC = RealDate.UTC; SimDate.parse = RealDate.parse;
globalThis.Date = SimDate;
export const clock = { set(t) { T = typeof t === 'number' ? t : RealDate.parse(t); }, add(ms) { T += ms; }, get now() { return T; }, iso() { return new RealDate(T).toISOString(); } };

/* ---------- D1 על SQLite ---------- */
export function makeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  // strftime('...','now') בברירות המחדל של הטבלאות ובשאילתות — לפי השעון המדומה, לא השעון האמיתי
  const helper = new DatabaseSync(':memory:');
  db.function('strftime', { varargs: true, deterministic: false }, (fmt, ...a) => {
    const args = a.map(v => (v === 'now' ? new RealDate(T++).toISOString().replace('T', ' ').replace('Z', '') : v));
    return helper.prepare(`select strftime(${['?'].concat(args.map(() => '?')).join(',')}) as v`).get(fmt, ...args).v;
  });
  const dir = new URL('../../migrations/', import.meta.url).pathname;
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(dir + f, 'utf8'));
  const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
  const isRead = (sql) => /^\s*(select|with|pragma)/i.test(sql);
  class Bound {
    constructor(sql, args) { this.sql = sql; this.args = args.map(norm); }
    _all() { const rows = db.prepare(this.sql).all(...this.args).map(r => ({ ...r })); return { results: rows, success: true, meta: { rows_read: rows.length, rows_written: 0 } }; }
    _run() { const i = db.prepare(this.sql).run(...this.args); return { results: [], success: true, meta: { changes: Number(i.changes), rows_written: Number(i.changes), rows_read: 0, last_row_id: Number(i.lastInsertRowid) } }; }
    _exec() { return isRead(this.sql) ? this._all() : this._run(); }
    async all() { return this._all(); }
    async run() { return isRead(this.sql) ? this._all() : this._run(); }
    async first(col) { const r = db.prepare(this.sql).get(...this.args); if (!r) return null; return col ? r[col] : { ...r }; }
    async raw() { return this._all().results.map(r => Object.values(r)); }
  }
  return {
    _db: db,
    prepare(sql) { const b = new Bound(sql, []); return { bind: (...a) => new Bound(sql, a), all: () => b.all(), first: (c) => b.first(c), run: () => b.run(), _st: b }; },
    async batch(stmts) {
      db.exec('BEGIN');
      try { const out = stmts.map(s => (s._st && !(s instanceof Bound) ? s._st : s)._exec()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    async exec(sql) { db.exec(sql); return { count: 1 }; },
    q(sql, ...a) { return db.prepare(sql).all(...a.map(norm)).map(r => ({ ...r })); },
  };
}

/* ---------- לכידת התראות: שום דבר לא יוצא החוצה ---------- */
export const pushes = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url;
  if (/fcm\.googleapis\.com\/fcm\/send\/sim-/.test(url)) { pushes.push({ at: clock.iso(), endpoint: url.split('/').pop(), ttl: init && init.headers && (init.headers.TTL || init.headers.ttl) }); return new Response(null, { status: 201 }); }
  return realFetch(input, init);
};

/* ---------- סביבת האפליקציה ---------- */
export async function makeApp({ mode = 'test', route = null, stagingBase = 'https://mila-staging.mila-app.workers.dev', cookie = '' } = {}) {
  const DB = makeD1();
  const env = { DB, APP_ENV: 'staging', ALLOW_TEST_LOGIN: 'true', PUBLIC_URL: 'http://sim.local', AI_DAILY_NEURONS: '100000000', AI_DAILY_USD: '50' };
  if (mode === 'test') env.AI_PROVIDER = 'test';
  if (mode === 'workers-ai-remote') {
    env.AI_PROVIDER = 'workers-ai';
    env.AI = { run: async (model, input) => {
      const msgs = input.messages || []; const system = (msgs[0] && msgs[0].role === 'system') ? msgs[0].content : '';
      const r = await realFetch(stagingBase + '/api/admin/ai-run', { method: 'POST', headers: { 'content-type': 'application/json', cookie, origin: stagingBase }, body: JSON.stringify({ route: 'workers-ai:' + model, system, messages: msgs.filter(m => m.role !== 'system'), maxTokens: input.max_tokens, json: !!input.response_format }) });
      const d = await r.json().catch(() => ({}));
      if (!d.ok) { const e = new Error('remote ' + (d.reason || d.error || r.status)); e.code = d.reason === 'bench_cap' || d.reason === 'system_cap' ? 'budget' : 'remote'; throw e; }
      return { response: d.text, usage: { prompt_tokens: (d.usage || {}).in || 0, completion_tokens: (d.usage || {}).out || 0 } };
    } };
  }
  // ספק חיצוני דרך סביבת הבדיקות (המפתח לא יוצא מ-Cloudflare; צריך BENCH_EXTERNAL=true שם ואישור)
  if (mode === 'workers-ai-remote') env.__remoteCall = async (route, a) => {
    const t0 = performance.now();
    const r = await realFetch(stagingBase + '/api/admin/ai-run', { method: 'POST', headers: { 'content-type': 'application/json', cookie, origin: stagingBase }, body: JSON.stringify({ route, system: a.system, messages: a.messages, maxTokens: a.maxTokens, json: a.json, schema: a.schema }) });
    const d = await r.json().catch(() => ({}));
    if (!d.ok) { const e = new Error('remote ' + (d.reason || d.error || r.status)); e.code = 'remote'; throw e; }
    return { text: d.text, usage: { in: (d.usage || {}).in || 0, out: (d.usage || {}).out || 0 }, latency: Math.round(performance.now() - t0), refusal: false };
  };
  if (mode === 'external') { env.AI_PROVIDER = 'workers-ai'; env.OPENAI_API_KEY = process.env.OPENAI_API_KEY; env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY; env.GEMINI_API_KEY = process.env.GEMINI_API_KEY; }
  const worker = (await import('../../src/index.js')).default;
  const call = async (path, { method = 'GET', body, cookie: ck = '' } = {}) => {
    const waits = []; const ctx = { waitUntil: (p) => waits.push(p) };
    const res = await worker.fetch(new Request('http://sim.local' + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: ck, origin: 'http://sim.local' }, body: body ? JSON.stringify(body) : undefined }), { ...env }, ctx);
    await Promise.allSettled(waits);
    let data = null; try { data = await res.json(); } catch { data = null; }
    return { status: res.status, data, setCookie: res.headers.get('set-cookie') };
  };
  const cron = async () => { const waits = []; await worker.scheduled({ scheduledTime: clock.now }, env, { waitUntil: (p) => waits.push(p) }); await Promise.allSettled(waits); };
  if (route) DB.q(`insert into app_config(key, value) values ('ai.routes', ?)`, JSON.stringify({ chat: [route], weekly: [route], group: [route], extract: [route] }));
  return { env, DB, call, cron };
}
