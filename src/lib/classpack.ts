/**
 * A whole class, ready to search, with one thing the plain engine cannot know: which words
 * are so common in THIS class that sharing them means nothing.
 *
 * "TACOS" is in more than a thousand restaurant marks (class 43). If your taco shop is called
 * "Tacos el Güero", the marks to worry about are the ones that share "Güero", not the ones
 * that share "Tacos". So each class counts its own words, and a word repeated in many names
 * of the class is set aside, the same way "de" and "la" are, before two names are compared.
 * What is common is measured from the registry itself, class by class: "tacos" is weak among
 * restaurants and strong among, say, software.
 *
 * One exception keeps house marks out of that list. A company with a big portfolio repeats
 * its own name in hundreds of marks ("BIMBO", "JUMEX"), which looks just like a common word.
 * The difference shows in the registry: a house mark is also registered ALONE, several times.
 * A word that is, by itself, the whole name of three or more filings is never set aside.
 */
import { judge, lookText, pack, ready, type Level, type Pack, type Ready, type Verdict } from './engine';

/** A word is "common in the class" when at least this share of its names carry it... */
export const WEAK_SHARE = 0.0015;
/** ...and never fewer than this many names. */
export const WEAK_MIN = 40;
/** A word that is by itself the name of this many filings is a mark, not a common word. */
export const OWN_NAME_FILINGS = 3;

export interface ClassPack {
  n: number;
  /** Every mark as it is (filler words aside). */
  full: Pack;
  /** Every mark without its common words, when something is left. */
  core: Pack;
  /** Per mark: 0 = no common word, 1 = some were set aside, 2 = it is made only of common words. */
  kind: Uint8Array;
  /** Common words of the class (hash of their sounds) and how many names carry each. */
  weak: Map<number, number>;
  threshold: number;
}

export interface WeakWord { word: string; count: number }

export interface Query {
  full: Ready;
  core: Ready;
  kind: 0 | 1 | 2;
  /** The common words found in the name typed, as letters, with how many names of the class carry each. */
  weak: WeakWord[];
}

/** FNV-1a over the sounds of one word. */
function hashWord(k: Uint8Array, a: number, b: number): number {
  let h = 0x811c9dc5;
  for (let i = a; i < b; i++) { h ^= k[i]; h = Math.imul(h, 0x01000193); }
  return (h >>> 0) || 1; // never 0: the counting table uses it as "empty"
}

export function buildClass(names: string[], weakAt?: number, filings?: ArrayLike<number>): ClassPack {
  const full = pack(names);
  const n = full.n;
  const threshold = weakAt ?? Math.max(WEAK_MIN, Math.ceil(WEAK_SHARE * n));

  // 1. how many names carry each word: an open-addressing table over typed arrays
  //    (a Map with half a million words is several times slower)
  const totalWords = full.ends.length;
  let size = 1024;
  while (size < totalWords * 2) size *= 2;
  const mask = size - 1;
  const slotHash = new Uint32Array(size);
  const slotCount = new Uint32Array(size);
  const wordHash = new Uint32Array(totalWords); // hash of every word, kept for step 2
  for (let i = 0; i < n; i++) {
    const k0 = full.keyOff[i];
    const e0 = full.endsOff[i], e1 = full.endsOff[i + 1];
    for (let w = e0; w < e1; w++) {
      const h = hashWord(full.key, k0 + (w > e0 ? full.ends[w - 1] : 0), k0 + full.ends[w]);
      wordHash[w] = h;
      let s = h & mask;
      while (slotCount[s] !== 0 && slotHash[s] !== h) s = (s + 1) & mask;
      slotHash[s] = h;
      slotCount[s]++;
    }
  }
  const weak = new Map<number, number>();
  for (let s = 0; s < size; s++) if (slotCount[s] >= threshold) weak.set(slotHash[s], slotCount[s]);
  // a word that is registered alone, several times, is somebody's mark: it stays in the comparison
  if (filings && weak.size) {
    for (let i = 0; i < n; i++) {
      if (filings[i] >= OWN_NAME_FILINGS && full.endsOff[i + 1] - full.endsOff[i] === 1) weak.delete(wordHash[full.endsOff[i]]);
    }
  }

  // 2. the same marks without their common words
  const key = new Uint8Array(full.key.length);
  const look = new Uint8Array(full.look.length);
  const ends = new Uint16Array(full.ends.length);
  const lends = new Uint16Array(full.lends.length);
  const keyOff = new Uint32Array(n + 1);
  const lookOff = new Uint32Array(n + 1);
  const endsOff = new Uint32Array(n + 1);
  const kind = new Uint8Array(n);
  let ko = 0, lo = 0, eo = 0;
  for (let i = 0; i < n; i++) {
    const k0 = full.keyOff[i], l0 = full.lookOff[i];
    const e0 = full.endsOff[i], e1 = full.endsOff[i + 1];
    let some = false, all = e1 > e0;
    if (weak.size) {
      for (let w = e0; w < e1; w++) { if (weak.has(wordHash[w])) some = true; else all = false; }
    } else all = false;
    kind[i] = !some ? 0 : all ? 2 : 1;
    const startK = ko, startL = lo;
    for (let w = e0; w < e1; w++) {
      const a = k0 + (w > e0 ? full.ends[w - 1] : 0), b = k0 + full.ends[w];
      if (kind[i] === 1 && weak.has(wordHash[w])) continue;
      for (let j = a; j < b; j++) key[ko++] = full.key[j];
      for (let j = l0 + (w > e0 ? full.lends[w - 1] : 0); j < l0 + full.lends[w]; j++) look[lo++] = full.look[j];
      ends[eo] = ko - startK;
      lends[eo++] = lo - startL;
    }
    keyOff[i + 1] = ko; lookOff[i + 1] = lo; endsOff[i + 1] = eo;
  }
  const core: Pack = { n, key: key.subarray(0, ko), keyOff, look: look.subarray(0, lo), lookOff, ends: ends.subarray(0, eo), lends: lends.subarray(0, eo), endsOff };
  return { n, full, core, kind, weak, threshold };
}

/** The common words of this class found in a name, as letters. */
export function weakWords(name: string, cp: ClassPack): WeakWord[] {
  if (!cp.weak.size) return [];
  const r = ready(name);
  const out: WeakWord[] = [];
  for (let w = 0; w < r.ends.length; w++) {
    const count = cp.weak.get(hashWord(r.key, w ? r.ends[w - 1] : 0, r.ends[w]));
    if (count) out.push({ word: lookText(r.look.subarray(w ? r.lends[w - 1] : 0, r.lends[w])), count });
  }
  return out;
}

export function prepareQuery(name: string, cp: ClassPack): Query {
  const full = ready(name);
  const words = full.ends.length;
  const isWeak: boolean[] = [];
  const weak: WeakWord[] = [];
  for (let w = 0; w < words; w++) {
    const count = cp.weak.get(hashWord(full.key, w ? full.ends[w - 1] : 0, full.ends[w]));
    isWeak.push(!!count);
    if (count) weak.push({ word: lookText(full.look.subarray(w ? full.lends[w - 1] : 0, full.lends[w])), count });
  }
  const kind: 0 | 1 | 2 = weak.length === 0 ? 0 : weak.length === words ? 2 : 1;
  if (kind !== 1) return { full, core: full, kind, weak };
  const key: number[] = [], look: number[] = [], ends: number[] = [], lends: number[] = [];
  for (let w = 0; w < words; w++) {
    if (isWeak[w]) continue;
    for (let j = w ? full.ends[w - 1] : 0; j < full.ends[w]; j++) key.push(full.key[j]);
    for (let j = w ? full.lends[w - 1] : 0; j < full.lends[w]; j++) look.push(full.look[j]);
    ends.push(key.length);
    lends.push(look.length);
  }
  return { full, core: { key: Uint8Array.from(key), look: Uint8Array.from(look), ends: Uint16Array.from(ends), lends: Uint16Array.from(lends) }, kind, weak };
}

export interface ClassVerdict extends Verdict {
  /** True when the verdict comes from comparing the names WITHOUT the common words of the class. */
  core: boolean;
}

const RANK: Record<Level, number> = { high: 3, medium: 2, low: 1 };

/** Compare the query with mark `i`, knowing which words are common in this class. */
export function judgeClass(q: Query, cp: ClassPack, i: number): ClassVerdict | null {
  const kc = cp.kind[i];
  const full = judge(q.full, cp.full, i);
  if (q.kind === 0 && kc === 0) return full ? { ...full, core: false } : null;
  // the very same name is the same name, common words or not
  if (full && full.sound === 1 && (full.reason === 'same' || full.reason === 'sound')) return { ...full, core: false };
  // both made only of common words: there is nothing else to compare
  if (q.kind === 2 && kc === 2) return full ? { ...full, core: false } : null;
  // one of the two is nothing but common words ("TACOS"): sharing them is not a collision
  if (q.kind === 2 || kc === 2) {
    if (q.kind === 0 || kc === 0) return full ? { ...full, core: false } : null; // the other shares no common word
    return full ? { ...full, level: 'low', core: true } : null;
  }
  const core = judge(q.core, cp.core, i);
  // both carry common words: only what is left counts
  if (q.kind === 1 && kc === 1) return core ? { ...core, core: true } : null;
  // only one carries common words: with them ("Tacos Lupe" / "TACOSLUPE") or without ("Güero" / "TACOS EL GÜERO")
  if (core && (!full || RANK[core.level] > RANK[full.level] || (RANK[core.level] === RANK[full.level] && core.score > full.score))) return { ...core, core: true };
  return full ? { ...full, core: false } : null;
}

export interface ClassMatch extends ClassVerdict { index: number }

/** Every mark of the class that resembles the query: the closest first. */
export function searchClass(q: Query, cp: ClassPack, max = 60): ClassMatch[] {
  const out: ClassMatch[] = [];
  for (let i = 0; i < cp.n; i++) {
    const v = judgeClass(q, cp, i);
    if (v) out.push({ index: i, ...v });
  }
  out.sort((a, b) => RANK[b.level] - RANK[a.level] || b.score - a.score || a.index - b.index);
  return out.length > max ? out.slice(0, max) : out;
}
