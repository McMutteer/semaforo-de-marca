/**
 * The search engine: the same reading model as phonetic.ts and the same distances as
 * similarity.ts, rewritten over bytes so a class of a quarter of a million marks is prepared
 * and searched in a fraction of a second inside a Web Worker.
 *
 * phonetic.ts and similarity.ts stay as the readable reference; tests/engine.test.ts checks,
 * over thousands of real and random names, that both give the same keys and distances.
 */
import { FILLER_WORDS } from './filler';

// ---- alphabets -----------------------------------------------------------------------------

/** Sound symbols, in the order of their byte code (code = index + 1). */
export const SOUNDS = 'aeioubkdfgjlmnNprstyCX';
const S: Record<string, number> = {};
for (let i = 0; i < SOUNDS.length; i++) S[SOUNDS[i]] = i + 1;
const [sA, sE, sI, sO, sU] = [S.a, S.e, S.i, S.o, S.u];
const NS = SOUNDS.length + 1;

// Letter codes: 1..26 = a..z, 27 = ñ, 28 = ü, 29 = "&", 30..39 = digits, 0 = word break.
const L_N = 27, L_UU = 28, L_AMP = 29, L_0 = 30;
const LETTER = new Uint8Array(0x250);
for (let c = 0; c < 26; c++) { LETTER[97 + c] = c + 1; LETTER[65 + c] = c + 1; }
for (let d = 0; d < 10; d++) LETTER[48 + d] = L_0 + d;
LETTER[38] = L_AMP;
const accent = (chars: string, base: string) => { for (const ch of chars) { LETTER[ch.charCodeAt(0)] = base.charCodeAt(0) - 96; LETTER[ch.toUpperCase().charCodeAt(0)] = base.charCodeAt(0) - 96; } };
accent('áàäâãå', 'a'); accent('éèëê', 'e'); accent('íìïî', 'i'); accent('óòöôõ', 'o'); accent('úùû', 'u'); accent('ç', 's');
LETTER['ß'.charCodeAt(0)] = 19;
LETTER['ñ'.charCodeAt(0)] = L_N; LETTER['Ñ'.charCodeAt(0)] = L_N;
LETTER['ü'.charCodeAt(0)] = L_UU; LETTER['Ü'.charCodeAt(0)] = L_UU;

const l = (ch: string) => ch.charCodeAt(0) - 96;
const [la, lb, lc, le, lg, lh, li, lj, lk, ll_, lo, lp, lq, lr, ls, lt, lu, lv, lw, lx, ly, lz] =
  ['a', 'b', 'c', 'e', 'g', 'h', 'i', 'j', 'k', 'l', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z'].map(l);

const DIGIT_SOUNDS = ['sero', 'uno', 'dos', 'tres', 'kuatro', 'sinko', 'seis', 'siete', 'oCo', 'nuebe'].map((w) => Array.from(w, (ch) => S[ch]));
/** Sound code of the letters that are simply themselves: d f m n p t l r j k b ... */
const PLAIN = new Uint8Array(40);
for (const ch of 'dfmnptlrjkb') PLAIN[l(ch)] = S[ch];

const isVowelL = (c: number) => c === la || c === le || c === li || c === lo || c === lu || c === L_UU;
const isFrontL = (c: number) => c === le || c === li;

// ---- costs ---------------------------------------------------------------------------------

/** cost[a * NS + b]: price of hearing sound b where a was said. */
export const SWAP = new Float32Array(NS * NS).fill(1);
for (let i = 0; i < NS; i++) SWAP[i * NS + i] = 0;
function near(group: string, cost: number) {
  for (const a of group) for (const b of group) if (a !== b) { const k = S[a] * NS + S[b]; if (cost < SWAP[k]) SWAP[k] = cost; }
}
near('bp', 0.5); near('dt', 0.5); near('gk', 0.5); near('mnN', 0.5); near('lr', 0.6); near('sCX', 0.6); near('CX', 0.3);
near('jg', 0.6); near('yi', 0.4); near('ei', 0.6); near('ou', 0.6); near('fb', 0.8); near('sj', 0.9);
export const GAP = new Float32Array(NS).fill(1);
for (const v of [sA, sE, sI, sO, sU]) GAP[v] = 0.9;

// ---- reading a name ------------------------------------------------------------------------

/** Filler words, encoded as base-40 numbers of their letter codes. */
const FILLER = new Set<number>();
const fillerCode = (w: string) => { let h = 0; for (const ch of w) h = h * 40 + LETTER[ch.charCodeAt(0)]; return h; };
for (const w of FILLER_WORDS) FILLER.add(fillerCode(w));

// Scratch buffers for one name (names are capped at 100 chars in the index; queries at 120 here).
const MAXN = 160;
const W = new Uint8Array(MAXN + 2); // letter codes of the word being read
const KS = new Uint8Array(MAXN * 6); // sounds of the name, all words
const KL = new Uint8Array(MAXN + 2); // letters of the name, all words
const WE = new Uint16Array(MAXN + 2); // end of each word inside KS
const WL = new Uint16Array(MAXN + 2); // end of each word inside KL
const WF = new Uint8Array(MAXN + 2); // 1 when the word is a filler

/** Read one word (letter codes in W[0..n)) and append its sounds to KS. */
// State of the word being read (module-level on purpose: no closure is allocated per word).
let o = 0; // end of KS
let wordStart = 0;
let lastEnd = -1; // letter index right after the letters of the last sound

/** Append a sound made by letters a..b; a consonant heard twice in a row is heard once. */
function put(s: number, a: number, b: number): void {
  if (a > 0 && o > wordStart && KS[o - 1] === s && lastEnd === a && s > sU) { lastEnd = b + 1; return; }
  KS[o++] = s;
  lastEnd = b + 1;
}

function readWord(n: number): void {
  wordStart = o;
  lastEnd = -1;
  let k = 0;
  while (k < n) {
    const c = W[k];
    const n1 = k + 1 < n ? W[k + 1] : 0;
    const n2 = k + 2 < n ? W[k + 2] : 0;
    if (c >= L_0) {
      for (const s of DIGIT_SOUNDS[c - L_0]) KS[o++] = s;
      lastEnd = k + 1;
      k += 1;
      continue;
    }
    switch (c) {
      case la: put(sA, k, k); k += 1; break;
      case li: put(sI, k, k); k += 1; break;
      case lu: case L_UU: put(sU, k, k); k += 1; break;
      case le: if (n1 === le) { put(sI, k, k + 1); k += 2; } else { put(sE, k, k); k += 1; } break;
      case lo: if (n1 === lo) { put(sU, k, k + 1); k += 2; } else { put(sO, k, k); k += 1; } break;
      case lb: case lv: put(S.b, k, k); k += 1; break;
      case lw: if (n1 === lh) { put(sU, k, k + 1); k += 2; } else { put(sU, k, k); k += 1; } break;
      case lc:
        if (n1 === lh) { put(S.C, k, k + 1); k += 2; }
        else if (n1 === lk) { put(S.k, k, k + 1); k += 2; }
        else if (n1 === lc && isFrontL(n2)) { put(S.k, k, k); put(S.s, k + 1, k + 1); k += 2; }
        else if (isFrontL(n1)) { put(S.s, k, k); k += 1; }
        else { put(S.k, k, k); k += 1; }
        break;
      case lq:
        if (n1 === lu && isFrontL(n2)) { put(S.k, k, k + 1); k += 2; }
        else { put(S.k, k, k); k += 1; }
        break;
      case lg:
        if (n1 === lu && isFrontL(n2)) { put(S.g, k, k + 1); k += 2; }
        else if (n1 === L_UU) { put(S.g, k, k); k += 1; }
        else if (isFrontL(n1)) { put(S.j, k, k); k += 1; }
        else { put(S.g, k, k); k += 1; }
        break;
      case lh: k += 1; break;
      case ll_: if (n1 === ll_) { put(S.y, k, k + 1); k += 2; } else { put(S.l, k, k); k += 1; } break;
      case L_N: put(S.N, k, k); k += 1; break;
      case lp:
        if (n1 === lh) { put(S.f, k, k + 1); k += 2; }
        else if (k === 0 && n1 === ls) { put(S.s, k, k + 1); k += 2; }
        else { put(S.p, k, k); k += 1; }
        break;
      case lr: if (n1 === lr) { put(S.r, k, k + 1); k += 2; } else { put(S.r, k, k); k += 1; } break;
      case ls:
        if (n1 === lh) { put(S.X, k, k + 1); k += 2; }
        else if (n1 === lc && isFrontL(n2)) { put(S.s, k, k + 1); k += 2; }
        else { put(S.s, k, k); k += 1; }
        break;
      case lt:
        if (n1 === lh) { put(S.t, k, k + 1); k += 2; }
        else if (n1 === lz) { put(S.s, k, k + 1); k += 2; }
        else { put(S.t, k, k); k += 1; }
        break;
      case lx:
        if (k === 0) { put(S.s, k, k); k += 1; }
        else { put(S.k, k, k); KS[o++] = S.s; lastEnd = k + 1; k += 1; }
        break;
      case ly:
        if (n === 1 || k === n - 1 || !isVowelL(n1)) put(sI, k, k); else put(S.y, k, k);
        k += 1;
        break;
      case lz: put(S.s, k, k); k += 1; break;
      default: put(PLAIN[c] || 0, k, k); k += 1; // d f m n p t j k (and nothing else reaches here)
    }
  }
}

/** Read a whole name into the scratch buffers. Returns the number of words. */
let p = 0; // end of KL
let words = 0; // words read so far

/** Close the current word of n letters. */
function flush(n: number): void {
  if (!n) return;
  let h = n <= 4 ? 0 : -1;
  for (let i = 0; i < n; i++) { KL[p++] = W[i] === L_UU ? lu : W[i]; if (h >= 0) h = h * 40 + W[i]; }
  readWord(n);
  WE[words] = o; WL[words] = p; WF[words] = h >= 0 && FILLER.has(h) ? 1 : 0;
  words++;
}

function readName(name: string): number {
  o = 0; p = 0; words = 0;
  let n = 0; // letters in the current word
  const len = Math.min(name.length, MAXN);
  for (let i = 0; i <= len; i++) {
    const code = i < len ? name.charCodeAt(i) : 0;
    const c = code < 0x250 ? LETTER[code] : 0;
    if (c === 0) { flush(n); n = 0; }
    else if (c === L_AMP) { flush(n); W[0] = ly; flush(1); n = 0; } // "&" is read "y"
    else W[n++] = c;
  }
  return words;
}

/** A name ready to compare: the sounds and letters of the words that carry it. */
export interface Ready {
  key: Uint8Array; // sounds
  look: Uint8Array; // letters
  ends: Uint16Array; // end of each word inside key
  lends: Uint16Array; // end of each word inside look
}

function collect(): { key: number[]; look: number[]; ends: number[]; lends: number[] } {
  let anyReal = false;
  for (let w = 0; w < words; w++) if (!WF[w] && WE[w] > (w ? WE[w - 1] : 0)) { anyReal = true; break; }
  const key: number[] = [];
  const look: number[] = [];
  const ends: number[] = [];
  const lends: number[] = [];
  for (let w = 0; w < words; w++) {
    const a = w ? WE[w - 1] : 0;
    if (WE[w] === a) continue; // a word with no sound ("h")
    if (anyReal && WF[w]) continue;
    for (let i = a; i < WE[w]; i++) key.push(KS[i]);
    for (let i = w ? WL[w - 1] : 0; i < WL[w]; i++) look.push(KL[i]);
    ends.push(key.length);
    lends.push(look.length);
  }
  return { key, look, ends, lends };
}

export function ready(name: string): Ready {
  readName(name);
  const { key, look, ends, lends } = collect();
  return { key: Uint8Array.from(key), look: Uint8Array.from(look), ends: Uint16Array.from(ends), lends: Uint16Array.from(lends) };
}

const DECODE_L = '?abcdefghijklmnopqrstuvwxyzñu&0123456789';
export const soundText = (key: Uint8Array) => Array.from(key, (s) => SOUNDS[s - 1]).join('');
export const lookText = (look: Uint8Array) => Array.from(look, (c) => DECODE_L[c]).join('');

/** Sound key and letter key of the whole name, filler words included (to cross-check phonetic.ts). */
export function rawKeys(name: string): { sound: string; look: string } {
  readName(name);
  return { sound: soundText(KS.subarray(0, o)), look: lookText(KL.subarray(0, p)) };
}

// ---- a whole class, packed -----------------------------------------------------------------

export interface Pack {
  n: number;
  key: Uint8Array; keyOff: Uint32Array;
  look: Uint8Array; lookOff: Uint32Array;
  /** End of each word inside the mark's key (`ends`) and inside its letters (`lends`); both indexed by endsOff. */
  ends: Uint16Array; lends: Uint16Array; endsOff: Uint32Array;
}

/** Prepare every name of a class. ~1 µs per letter. */
export function pack(names: string[]): Pack {
  const n = names.length;
  let cap = 0;
  for (let i = 0; i < n; i++) cap += Math.min(names[i].length, MAXN);
  const key = new Uint8Array(cap * 2 + 64);
  const look = new Uint8Array(cap + 64);
  const ends = new Uint16Array(cap + 64);
  const lends = new Uint16Array(cap + 64);
  const keyOff = new Uint32Array(n + 1);
  const lookOff = new Uint32Array(n + 1);
  const endsOff = new Uint32Array(n + 1);
  let ko = 0, lo2 = 0, eo = 0;
  for (let i = 0; i < n; i++) {
    readName(names[i]);
    let anyReal = false;
    for (let w = 0; w < words; w++) if (!WF[w] && WE[w] > (w ? WE[w - 1] : 0)) { anyReal = true; break; }
    const k0 = ko;
    const l0 = lo2;
    for (let w = 0; w < words; w++) {
      const a = w ? WE[w - 1] : 0;
      if (WE[w] === a || (anyReal && WF[w])) continue;
      for (let j = a; j < WE[w]; j++) key[ko++] = KS[j];
      for (let j = w ? WL[w - 1] : 0; j < WL[w]; j++) look[lo2++] = KL[j];
      ends[eo] = ko - k0;
      lends[eo++] = lo2 - l0;
    }
    keyOff[i + 1] = ko; lookOff[i + 1] = lo2; endsOff[i + 1] = eo;
  }
  return { n, key: key.subarray(0, ko), keyOff, look: look.subarray(0, lo2), lookOff, ends: ends.subarray(0, eo), lends: lends.subarray(0, eo), endsOff };
}

// ---- distances -----------------------------------------------------------------------------

let r0 = new Float32Array(256);
let r1 = new Float32Array(256);

/** Weighted edit distance between a[a0..a1) and b[b0..b1); gives up (returns limit + 1) past `limit`. */
export function soundDist(a: Uint8Array, a0: number, a1: number, b: Uint8Array, b0: number, b1: number, limit: number): number {
  const n = a1 - a0;
  const m = b1 - b0;
  if ((n > m ? n - m : m - n) * 0.9 > limit) return limit + 1;
  if (n === 0) { let s = 0; for (let j = b0; j < b1; j++) s += GAP[b[j]]; return s; }
  if (m === 0) { let s = 0; for (let i = a0; i < a1; i++) s += GAP[a[i]]; return s; }
  if (m + 1 > r0.length) { r0 = new Float32Array(m + 64); r1 = new Float32Array(m + 64); }
  let prev = r0;
  let cur = r1;
  prev[0] = 0;
  for (let j = 1; j <= m; j++) prev[j] = prev[j - 1] + GAP[b[b0 + j - 1]];
  for (let i = 1; i <= n; i++) {
    const ca = a[a0 + i - 1];
    const ga = GAP[ca];
    const row = ca * NS;
    let left = prev[0] + ga;
    cur[0] = left;
    let best = left;
    for (let j = 1; j <= m; j++) {
      const cb = b[b0 + j - 1];
      let v = prev[j - 1] + SWAP[row + cb];
      const del = prev[j] + ga;
      if (del < v) v = del;
      const ins = left + GAP[cb];
      if (ins < v) v = ins;
      cur[j] = v;
      left = v;
      if (v < best) best = v;
    }
    if (best > limit) return limit + 1;
    const t = prev; prev = cur; cur = t;
  }
  return prev[m];
}

let q0 = new Int16Array(256);
let q1 = new Int16Array(256);
let q2 = new Int16Array(256);

/** Letter edit distance where swapping two neighbours is one slip; gives up past `limit`. */
export function lookDist(a: Uint8Array, a0: number, a1: number, b: Uint8Array, b0: number, b1: number, limit: number): number {
  const n = a1 - a0;
  const m = b1 - b0;
  if ((n > m ? n - m : m - n) > limit) return limit + 1;
  if (n === 0) return m;
  if (m === 0) return n;
  if (m + 1 > q0.length) { q0 = new Int16Array(m + 64); q1 = new Int16Array(m + 64); q2 = new Int16Array(m + 64); }
  let pp = q0, prev = q1, cur = q2;
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    const ca = a[a0 + i - 1];
    cur[0] = i;
    let best = i;
    for (let j = 1; j <= m; j++) {
      const cb = b[b0 + j - 1];
      let v = prev[j - 1] + (ca === cb ? 0 : 1);
      if (prev[j] + 1 < v) v = prev[j] + 1;
      if (cur[j - 1] + 1 < v) v = cur[j - 1] + 1;
      if (i > 1 && j > 1 && ca === b[b0 + j - 2] && a[a0 + i - 2] === cb && pp[j - 2] + 1 < v) v = pp[j - 2] + 1;
      cur[j] = v;
      if (v < best) best = v;
    }
    if (best > limit) return limit + 1;
    const t = pp; pp = prev; prev = cur; cur = t;
  }
  return prev[m];
}

// ---- the verdict on one pair ---------------------------------------------------------------

export type Reason = 'same' | 'sound' | 'look' | 'contains' | 'inside';
export type Level = 'high' | 'medium' | 'low';
const RANK: Record<Level, number> = { high: 3, medium: 2, low: 1 };

/**
 * How many slips are tolerated, by the length of the longer name.
 * Short names: one changed sound already makes a different name. Long names: a slip or two
 * does not stop two names from being confused.
 */
export const slipsHigh = (len: number) => (len <= 4 ? 0.5 : Math.max(1, 0.11 * len));
export const slipsMedium = (len: number) => (len <= 4 ? 1 : Math.max(1.5, 0.2 * len));
export const slipsLow = (len: number) => slipsMedium(len) * 1.25;

export interface Verdict {
  level: Level;
  reason: Reason;
  /** 0..1, for ordering and for the bars: 1 − slips / length. */
  score: number;
  sound: number;
  look: number;
}

function wordsEqual(a: Uint8Array, a0: number, a1: number, b: Uint8Array, b0: number, b1: number): boolean {
  if (a1 - a0 !== b1 - b0) return false;
  for (let i = 0; i < a1 - a0; i++) if (a[a0 + i] !== b[b0 + i]) return false;
  return true;
}

/**
 * Do the words of `small` appear, whole and in order, inside the words of `big`?
 * 1 = yes, sound for sound; 0.5 = yes, with one near-identical long word; 0 = no.
 */
function carried(sk: Uint8Array, s0: number, se: Uint16Array, se0: number, sn: number,
                 bk: Uint8Array, b0: number, be: Uint16Array, be0: number, bn: number): number {
  if (sn === 0 || sn >= bn) return 0;
  let bestQ = 0;
  for (let at = 0; at + sn <= bn; at++) {
    let q = 1;
    for (let w = 0; w < sn && q > 0; w++) {
      const x0 = s0 + (w ? se[se0 + w - 1] : 0), x1 = s0 + se[se0 + w];
      const y0 = b0 + (at + w ? be[be0 + at + w - 1] : 0), y1 = b0 + be[be0 + at + w];
      if (wordsEqual(sk, x0, x1, bk, y0, y1)) continue;
      const len = Math.max(x1 - x0, y1 - y0);
      // a long word that differs by one near sound still reads as the same word, but weaker
      if (len >= 6 && soundDist(sk, x0, x1, bk, y0, y1, 0.6) <= 0.6) q = 0.5; else q = 0;
    }
    if (q > bestQ) bestQ = q;
    if (bestQ === 1) break;
  }
  return bestQ;
}

/** A number said alone ("5", "cinco", "diez") tells one brand from another about as little as "the". */
const NUMBER_WORDS = ['sero', 'uno', 'dos', 'tres', 'kuatro', 'sinko', 'seis', 'siete', 'oCo', 'nuebe', 'dies', 'sien', 'mil']
  .map((w) => Uint8Array.from(w, (ch) => S[ch]));
function isNumberWord(k: Uint8Array, a0: number, a1: number): boolean {
  for (const w of NUMBER_WORDS) if (wordsEqual(k, a0, a1, w, 0, w.length)) return true;
  return false;
}

/** Compare a query with mark `i` of a pack. Returns null when they are not alike. */
export function judge(q: Ready, p: Pack, i: number): Verdict | null {
  const k0 = p.keyOff[i], k1 = p.keyOff[i + 1];
  const qn = q.key.length, cn = k1 - k0;
  if (qn === 0 || cn === 0) return null;
  const L = qn > cn ? qn : cn;
  const limit = slipsLow(L);

  const ds = soundDist(q.key, 0, qn, p.key, k0, k1, limit);
  const l0 = p.lookOff[i], l1 = p.lookOff[i + 1];
  const ql = q.look.length, cl = l1 - l0;
  const LL = ql > cl ? ql : cl;
  const limitL = Math.floor(slipsLow(LL));
  const dl = lookDist(q.look, 0, ql, p.look, l0, l1, limitL);

  let level: Level | null = null;
  let reason: Reason = 'sound';
  let score = 0;
  const sound = ds <= limit ? 1 - ds / L : 0;
  const look = dl <= limitL ? 1 - dl / LL : 0;

  if (ds <= limit) {
    level = ds <= slipsHigh(L) ? 'high' : ds <= slipsMedium(L) ? 'medium' : 'low';
    score = sound;
    reason = ds === 0 ? (dl === 0 ? 'same' : 'sound') : 'sound';
  }
  if (dl <= limitL) {
    const lv: Level = dl <= slipsHigh(LL) ? 'high' : dl <= slipsMedium(LL) ? 'medium' : 'low';
    if (!level || RANK[lv] > RANK[level] || (RANK[lv] === RANK[level] && look > score)) {
      if (reason !== 'same') reason = 'look';
      level = lv;
      score = Math.max(score, look);
    }
  }

  if (level !== 'high') {
    const qw = q.ends.length;
    const e0 = p.endsOff[i], cw = p.endsOff[i + 1] - e0;
    if (qw > 1 || cw > 1) {
      // the mark carries your whole name inside it
      let got = carried(q.key, 0, q.ends, 0, qw, p.key, k0, p.ends, e0, cw);
      // `shared` is counted in letters: a lone digit or a two-letter word is a weak thing to share
      let shared = ql, share = qn / cn, why: Reason = 'contains';
      if (!got) {
        // your name carries the whole mark inside it
        got = carried(p.key, k0, p.ends, e0, cw, q.key, 0, q.ends, 0, qw);
        shared = cl; share = cn / qn; why = 'inside';
      }
      if (got) {
        // a whole registered mark inside your name weighs more than your name inside a longer mark
        let lv: Level = shared >= 5 && share >= (why === 'inside' ? 0.25 : 0.4) ? 'high' : shared >= 4 ? 'medium' : 'low';
        if (got < 1) lv = lv === 'high' ? 'medium' : 'low';
        if (why === 'contains' ? qw === 1 && isNumberWord(q.key, 0, qn) : cw === 1 && isNumberWord(p.key, k0, k1)) lv = 'low';
        const sc = Math.min(0.97, (shared >= 5 ? 0.74 : shared === 4 ? 0.68 : 0.58) + 0.24 * share) - (got < 1 ? 0.1 : 0);
        if (!level || RANK[lv] > RANK[level]) { level = lv; reason = why; score = sc; }
      }
    }
  }
  if (!level) return null;
  return { level, reason, score, sound, look };
}

export interface Match extends Verdict { index: number }

/** Every mark of the class that resembles the query: the closest first. */
export function search(q: Ready, p: Pack, max = 60): Match[] {
  const out: Match[] = [];
  for (let i = 0; i < p.n; i++) {
    const v = judge(q, p, i);
    if (v) out.push({ index: i, ...v });
  }
  out.sort((a, b) => RANK[b.level] - RANK[a.level] || b.score - a.score || a.index - b.index);
  return out.length > max ? out.slice(0, max) : out;
}

export type Light = 'red' | 'amber' | 'green';

/**
 * The color of the light.
 *   red    a mark in your own class is very close
 *   amber  a mark in your class is somewhat close, or a very close one sits in a related class
 *   green  nothing close in what the index covers (never "the name is free")
 */
export function light(own: { level: Level }[], related: { level: Level }[] = []): Light {
  if (own.some((m) => m.level === 'high')) return 'red';
  if (own.some((m) => m.level === 'medium') || related.some((m) => m.level === 'high')) return 'amber';
  return 'green';
}
