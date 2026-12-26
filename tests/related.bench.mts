import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { NICE_CLASSES } from '../src/data/classes';
import { buildClass, prepareQuery, searchClass } from '../src/lib/classpack';
import { parseNames } from '../src/lib/match';
const own = 42;
const rel = NICE_CLASSES[own - 1].related;
console.log('related of 42:', rel);
const packs = new Map<number, { names: string[]; cp: ReturnType<typeof buildClass> }>();
for (const c of [own, ...rel]) { const { names, filings } = parseNames(gunzipSync(readFileSync(`public/data/c${String(c).padStart(2, '0')}.bin`)).toString('utf8')); packs.set(c, { names, cp: buildClass(names, undefined, filings) }); }
for (const q of process.argv.slice(2)) {
  const out: string[] = [];
  for (const [c, { names, cp }] of packs) {
    const r = searchClass(prepareQuery(q, cp), cp, 1000).filter((m) => c === own ? true : m.level === 'high');
    if (r.length) out.push(`${c}: ` + r.slice(0, 4).map((m) => `${names[m.index]}[${m.level}]`).join(', '));
  }
  console.log(`"${q}" →`, out.length ? out.join(' | ') : 'NADA (verde limpio)');
}
