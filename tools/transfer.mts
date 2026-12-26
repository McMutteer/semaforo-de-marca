// How many megabytes a first search downloads, class by class, from the real file sizes.
// Run: npx tsx tools/transfer.mts
import meta from '../src/data/meta.json';
import { NICE_CLASSES } from '../src/data/classes';
const MAX_RELATED = 4; // same limit as src/scripts/worker.ts
const c = meta.classes as Record<string, { bytes: number; detailBytes: number; names: number }>;
const mb = (b: number) => (b / 1e6).toFixed(2);
const rows = NICE_CLASSES.map((k) => {
  const own = c[k.n];
  const related = k.related.slice(0, MAX_RELATED).reduce((s, r) => s + c[r].bytes, 0);
  return { n: k.n, red: own.bytes + own.detailBytes, notRed: own.bytes + own.detailBytes + related, greenNoHit: own.bytes + related };
});
const sorted = (f: (r: (typeof rows)[0]) => number) => rows.map(f).sort((a, b) => a - b);
const median = (xs: number[]) => xs[Math.floor(xs.length / 2)];
const red = sorted((r) => r.red), notRed = sorted((r) => r.notRed);
console.log(`red light (own class + its details):        median ${mb(median(red))} MB, largest ${mb(red[red.length - 1])} MB (class ${rows.find((r) => r.red === red[red.length - 1])!.n})`);
console.log(`amber or green (plus up to ${MAX_RELATED} related classes): median ${mb(median(notRed))} MB, largest ${mb(notRed[notRed.length - 1])} MB (class ${rows.find((r) => r.notRed === notRed[notRed.length - 1])!.n})`);
const GB100 = 100e9;
console.log(`100 GB a month = ${Math.floor(GB100 / notRed[notRed.length - 1]).toLocaleString('en-US')} first searches at the largest size, ${Math.floor(GB100 / median(notRed)).toLocaleString('en-US')} at the median one`);
console.log(`whole index: ${mb(meta.bytes)} MB in ${Object.keys(c).length * 2} files`);
