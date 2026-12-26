// Not a test: a quick timing of the engine on a real class. Run: npx tsx tests/bench.bench.mts 35 "Some name"
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildClass, prepareQuery, searchClass } from '../src/lib/classpack';
import { parseNames } from '../src/lib/match';
const cls = process.argv[2] ?? '35';
const t0 = performance.now();
const text = gunzipSync(readFileSync(`public/data/c${cls}.bin`)).toString('utf8');
const t1 = performance.now();
const parsed = parseNames(text);
const entries = parsed.names.map((name) => ({ name }));
const t2 = performance.now();
const p = buildClass(parsed.names, undefined, parsed.filings);
const t3 = performance.now();
console.log(`class ${cls}: ${entries.length} names, ${p.weak.size} common words (in ${p.threshold}+ names); gunzip ${(t1 - t0).toFixed(0)} ms, parse ${(t2 - t1).toFixed(0)} ms, pack ${(t3 - t2).toFixed(0)} ms`);
for (const q of process.argv.slice(3)) {
  const rq = prepareQuery(q, p);
  let r = searchClass(rq, p);
  const a = performance.now();
  r = searchClass(rq, p);
  const b = performance.now();
  console.log(`  "${q}" → ${r.length} in ${(b - a).toFixed(0)} ms: ${r.slice(0, 7).map((m) => `${entries[m.index].name} [${m.level} ${m.reason} ${m.score.toFixed(2)}${m.core ? ' core' : ''}]`).join(' | ')}`);
}
