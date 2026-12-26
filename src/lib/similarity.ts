/**
 * How alike two names are, from 0 (nothing in common) to 1 (the same).
 *
 * Two independent readings:
 *   - by ear:  weighted edit distance over the sound keys of phonetic.ts. Swapping two sounds
 *              that people confuse (p/b, t/d, m/n, e/i ...) costs less than swapping two
 *              unrelated ones.
 *   - by eye:  edit distance over the plain letters, where a swap of neighbours ("ia"/"ai")
 *              counts as one slip, not two.
 *
 * Both distances stop early once they pass `limit`, which is what lets the worker compare a
 * name against a few hundred thousand marks in tens of milliseconds.
 */

/** Pairs of sounds that are easy to confuse by ear, with the cost of swapping them (default 1). */
const NEAR: Record<string, number> = {};
function near(group: string, cost: number) {
  for (const a of group) for (const b of group) if (a !== b) NEAR[a + b] = Math.min(NEAR[a + b] ?? 1, cost);
}
near('bp', 0.5);
near('dt', 0.5);
near('gk', 0.5);
near('mnN', 0.5);
near('lr', 0.6);
near('sCX', 0.6);
near('CX', 0.3);
near('jg', 0.6);
near('yi', 0.4);
near('ei', 0.6);
near('ou', 0.6);
near('fb', 0.8);
near('sj', 0.9);

const VOWEL = new Set(['a', 'e', 'i', 'o', 'u']);

/** Cost of adding or dropping one sound: a vowel is heard a little less than a consonant. */
const gapCost = (s: string) => (VOWEL.has(s) ? 0.9 : 1);
const swapCost = (a: string, b: string) => (a === b ? 0 : NEAR[a + b] ?? 1);

// Reused rows: the worker calls these functions hundreds of thousands of times per search.
let rowA = new Float32Array(64);
let rowB = new Float32Array(64);

/**
 * Weighted edit distance between two sound keys.
 * Returns a number above `limit` (not necessarily the exact distance) as soon as it is certain
 * the distance exceeds `limit`.
 */
export function soundDistance(a: string, b: string, limit = Infinity): number {
  const n = a.length;
  const m = b.length;
  if (Math.abs(n - m) * 0.9 > limit) return limit + 1;
  if (n === 0 || m === 0) {
    let sum = 0;
    for (const s of n === 0 ? b : a) sum += gapCost(s);
    return sum;
  }
  if (m + 1 > rowA.length) {
    rowA = new Float32Array(m + 16);
    rowB = new Float32Array(m + 16);
  }
  let prev = rowA;
  let cur = rowB;
  prev[0] = 0;
  for (let j = 1; j <= m; j++) prev[j] = prev[j - 1] + gapCost(b[j - 1]);
  for (let i = 1; i <= n; i++) {
    const ca = a[i - 1];
    const ga = gapCost(ca);
    cur[0] = prev[0] + ga;
    let best = cur[0];
    for (let j = 1; j <= m; j++) {
      const cb = b[j - 1];
      let v = prev[j - 1] + (ca === cb ? 0 : NEAR[ca + cb] ?? 1);
      const del = prev[j] + ga;
      if (del < v) v = del;
      const ins = cur[j - 1] + gapCost(cb);
      if (ins < v) v = ins;
      cur[j] = v;
      if (v < best) best = v;
    }
    if (best > limit) return limit + 1;
    const t = prev;
    prev = cur;
    cur = t;
  }
  return prev[m];
}

let lrow0 = new Int16Array(64);
let lrow1 = new Int16Array(64);
let lrow2 = new Int16Array(64);

/** Edit distance over letters where swapping two neighbours is one slip (optimal string alignment). */
export function letterDistance(a: string, b: string, limit = Infinity): number {
  const n = a.length;
  const m = b.length;
  if (Math.abs(n - m) > limit) return limit + 1;
  if (n === 0) return m;
  if (m === 0) return n;
  if (m + 1 > lrow0.length) {
    lrow0 = new Int16Array(m + 16);
    lrow1 = new Int16Array(m + 16);
    lrow2 = new Int16Array(m + 16);
  }
  let pp = lrow0;
  let prev = lrow1;
  let cur = lrow2;
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    cur[0] = i;
    let best = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= m; j++) {
      const cb = b.charCodeAt(j - 1);
      let v = prev[j - 1] + (ca === cb ? 0 : 1);
      if (prev[j] + 1 < v) v = prev[j] + 1;
      if (cur[j - 1] + 1 < v) v = cur[j - 1] + 1;
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb && pp[j - 2] + 1 < v) v = pp[j - 2] + 1;
      cur[j] = v;
      if (v < best) best = v;
    }
    if (best > limit) return limit + 1;
    const t = pp;
    pp = prev;
    prev = cur;
    cur = t;
  }
  return prev[m];
}

/** 1 = same, 0 = nothing alike. `floor` lets the caller skip work for pairs that cannot reach it. */
export function soundSimilarity(a: string, b: string, floor = 0): number {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 0;
  const limit = (1 - floor) * longest;
  const d = soundDistance(a, b, limit);
  return d > limit ? 0 : 1 - d / longest;
}

export function letterSimilarity(a: string, b: string, floor = 0): number {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 0;
  const limit = Math.floor((1 - floor) * longest);
  const d = letterDistance(a, b, limit);
  return d > limit ? 0 : 1 - d / longest;
}

export type Step =
  | { op: 'same'; i: number; j: number }
  | { op: 'near'; i: number; j: number }
  | { op: 'diff'; i: number; j: number }
  | { op: 'onlyA'; i: number }
  | { op: 'onlyB'; j: number };

/**
 * The cheapest way to turn sound key `a` into `b`, step by step. Used only for the handful
 * of results on screen, to show which sounds match, which are near and which differ.
 */
export function alignSounds(a: string, b: string): Step[] {
  const n = a.length;
  const m = b.length;
  const d: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++) d[i][0] = d[i - 1][0] + gapCost(a[i - 1]);
  for (let j = 1; j <= m; j++) d[0][j] = d[0][j - 1] + gapCost(b[j - 1]);
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      d[i][j] = Math.min(
        d[i - 1][j - 1] + swapCost(a[i - 1], b[j - 1]),
        d[i - 1][j] + gapCost(a[i - 1]),
        d[i][j - 1] + gapCost(b[j - 1]),
      );
    }
  }
  const steps: Step[] = [];
  let i = n;
  let j = m;
  const eq = (x: number, y: number) => Math.abs(x - y) < 1e-6;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && eq(d[i][j], d[i - 1][j - 1] + swapCost(a[i - 1], b[j - 1]))) {
      const c = swapCost(a[i - 1], b[j - 1]);
      steps.push({ op: c === 0 ? 'same' : c < 1 ? 'near' : 'diff', i: i - 1, j: j - 1 });
      i--;
      j--;
    } else if (i > 0 && eq(d[i][j], d[i - 1][j] + gapCost(a[i - 1]))) {
      steps.push({ op: 'onlyA', i: i - 1 });
      i--;
    } else {
      steps.push({ op: 'onlyB', j: j - 1 });
      j--;
    }
  }
  return steps.reverse();
}
