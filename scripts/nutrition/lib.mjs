/* כלים משותפים לסקריפטי הייבוא של מאגר המזון.
   כתיבה דרך wrangler d1 execute בלבד (טוקן Cloudflare מהסביבה, אף פעם לא בקוד).
   ייבוא חוזר: משווים src_hash לשורות שכבר במסד, וכותבים רק שורות חדשות או שהשתנו. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORE } from '../../src/foods/map.js';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, '..', '..');
export const OUT = join(HERE, '.out');
const DB = 'mila-foods';

export function opts(argv = process.argv.slice(2)) {
  const o = { remote: argv.includes('--remote'), dry: argv.includes('--dry-run'), limit: 0, args: argv };
  const i = argv.indexOf('--limit'); if (i >= 0) o.limit = parseInt(argv[i + 1], 10) || 0;
  if (argv.includes('--production')) { console.error('אין ייבוא לייצור. המאגר קיים רק בסביבת הבדיקות.'); process.exit(2); }
  o.where = o.remote ? 'staging (remote)' : 'local';
  return o;
}

function wrangler(o, extra) {
  const args = ['wrangler', 'd1', 'execute', DB, o.remote ? '--remote' : '--local', '--yes', ...extra];
  return execFileSync('npx', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}
export function query(o, sql) {
  const out = wrangler(o, ['--json', '--command', sql]);
  const j = JSON.parse(out.slice(out.indexOf('[')));
  return (j[0] && j[0].results) || [];
}
export function runFile(o, file) { return wrangler(o, ['--file', file]); }

export const lit = (v) => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? (Number.isFinite(v) ? String(v) : 'NULL') : `'${String(v).replace(/\u0000/g, '').replace(/'/g, "''")}'`;
const COLS = ['source', 'source_id', 'source_rank', 'name_he', 'name_en', 'brand', 'name_norm', 'barcode', 'per', ...CORE, 'extra_nutrients', 'src_hash'];

export function upsertSql({ row, units }, now) {
  const upd = COLS.filter(c => c !== 'source' && c !== 'source_id').map(c => `${c} = excluded.${c}`).join(', ');
  const sel = `(select id from foods where source = ${lit(row.source)} and source_id = ${lit(row.source_id)})`;
  return [
    `insert into foods(${COLS.join(', ')}, updated_at) values (${COLS.map(c => lit(row[c])).join(', ')}, ${lit(now)}) on conflict(source, source_id) do update set ${upd}, updated_at = excluded.updated_at where foods.src_hash is not excluded.src_hash;`,
    `delete from food_units where food_id = ${sel};`,
    ...units.map(u => `insert into food_units(food_id, unit_name, grams) select id, ${lit(u.unit_name)}, ${u.grams} from foods where source = ${lit(row.source)} and source_id = ${lit(row.source_id)};`),
  ];
}

/* מקבל את כל השורות הממופות של מקור, כותב רק מה שהשתנה, ומדווח */
export function sync(o, source, release, mapped, skipped) {
  const started = new Date().toISOString();
  const have = new Map(query(o, `select source_id, src_hash from foods where source = '${source}'`).map(r => [r.source_id, r.src_hash]));
  const seen = new Set(); let inserted = 0, updated = 0, unchanged = 0, units = 0; const todo = [];
  for (const m of mapped) {
    if (seen.has(m.row.source_id)) { skipped.push({ id: m.row.source_id, reason: 'מזהה כפול במקור' }); continue; }
    seen.add(m.row.source_id);
    const h = have.get(m.row.source_id);
    if (h === m.row.src_hash) { unchanged++; continue; }
    h === undefined ? inserted++ : updated++; units += m.units.length; todo.push(m);
  }
  const gone = [...have.keys()].filter(id => !seen.has(id)).length;
  const skippedFoods = skipped.filter(s => !s.unitOnly).length;
  const report = { source, release, target: o.where, sourceRows: mapped.length + skippedFoods, inserted, updated, unchanged, skipped: skippedFoods, skippedUnits: skipped.length - skippedFoods, units, notInSourceAnymore: gone };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `${source}-skipped.json`), JSON.stringify(skipped, null, 1));
  if (o.dry) { console.log('בדיקה בלבד (--dry-run), לא נכתב דבר:', report); return report; }
  const now = new Date().toISOString(); const CH = 1500;
  for (let i = 0; i < todo.length; i += CH) {
    const f = join(OUT, `${source}-${i / CH}.sql`);
    writeFileSync(f, todo.slice(i, i + CH).flatMap(m => upsertSql(m, now)).join('\n') + '\n');
    runFile(o, f); rmSync(f);
    console.log(`  ${Math.min(i + CH, todo.length)}/${todo.length}`);
  }
  const sample = JSON.stringify(skipped.slice(0, 20));
  query(o, `insert into food_import_runs(source, release, started_at, finished_at, inserted, updated, unchanged, skipped, units, skipped_sample) values (${[source, release, started, new Date().toISOString(), inserted, updated, unchanged, skippedFoods, units, sample].map(lit).join(', ')})`);
  console.log('סיכום:', report, `\nשורות שדולגו: ${join(OUT, source + '-skipped.json')}`);
  return report;
}
