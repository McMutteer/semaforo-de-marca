/**
 * Spanish syllable splitting, good enough to show a brand name in the chunks a person
 * would say out loud: "zurcir" → zur·cir, "chocolate" → cho·co·la·te.
 *
 * Rules (the school ones):
 *  - a consonant between vowels goes with the vowel that follows: ca·sa
 *  - two consonants split, unless they form a group that starts a syllable
 *    (pr br tr dr cr gr fr pl bl cl gl fl, and ch ll rr, which are one sound): ha·blar, can·to
 *  - three or more: the last one (or the last group) goes with the next vowel: ins·tan·te
 *  - two strong vowels (a e o) split: ca·os; a weak one (i u) glues to its neighbour: cie·lo
 */
import { letters, splitWords, transcribe } from './phonetic';

export interface Syllable {
  /** The letters as written in the original text. */
  text: string;
  /** Position in the original text. */
  from: number;
  to: number;
  /** How this chunk sounds (phonetic key of the chunk alone). */
  key: string;
}

const STRONG = new Set(['a', 'e', 'o']);
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u', 'ü']);
const ONSET_PAIRS = new Set(['pr', 'br', 'tr', 'dr', 'cr', 'gr', 'fr', 'kr', 'pl', 'bl', 'cl', 'gl', 'fl', 'kl', 'tl', 'ch', 'll', 'rr', 'sh', 'ph', 'th', 'qu', 'gu']);

interface Unit {
  v: boolean; // is a vowel nucleus piece
  c: string; // letters of this unit, base form
  a: number; // first letter index in the word
  b: number; // last letter index in the word
}

function splitWord(w: { c: string; i: number }[]): [number, number][] {
  const n = w.length;
  // 1. Units: vowels one by one; consonants one by one, except the digraphs that are one sound.
  const units: Unit[] = [];
  for (let k = 0; k < n; k++) {
    const c = w[k].c;
    const next = k + 1 < n ? w[k + 1].c : '';
    const next2 = k + 2 < n ? w[k + 2].c : '';
    if (VOWELS.has(c) || (c === 'y' && (k === n - 1 || !VOWELS.has(next)) && n > 1) || (c >= '0' && c <= '9')) {
      units.push({ v: true, c, a: k, b: k });
    } else if ((c === 'c' && next === 'h') || (c === 'l' && next === 'l') || (c === 'r' && next === 'r') ||
               (c === 's' && next === 'h') || (c === 'p' && next === 'h') || (c === 't' && next === 'h')) {
      units.push({ v: false, c: c + next, a: k, b: k + 1 });
      k++;
    } else if ((c === 'q' || c === 'g') && next === 'u' && (next2 === 'e' || next2 === 'i')) {
      units.push({ v: false, c: c + 'u', a: k, b: k + 1 }); // the u is silent: it belongs to the consonant
      k++;
    } else {
      units.push({ v: false, c, a: k, b: k });
    }
  }
  if (!units.some((u) => u.v)) return [[0, n - 1]];

  // 2. Nuclei: runs of vowels, split between two strong vowels.
  const breaks: number[] = []; // unit index where a new syllable starts
  let lastNucleusEnd = -1;
  let k = 0;
  while (k < units.length) {
    if (!units[k].v) { k++; continue; }
    let e = k;
    while (e + 1 < units.length && units[e + 1].v &&
           !(STRONG.has(units[e].c) && STRONG.has(units[e + 1].c)) &&
           !(units[e].c >= '0' && units[e].c <= '9') && !(units[e + 1].c >= '0' && units[e + 1].c <= '9')) e++;
    // consonants between the previous nucleus and this one
    if (lastNucleusEnd >= 0) {
      const firstCons = lastNucleusEnd + 1;
      const count = k - firstCons;
      let start: number;
      if (count === 0) start = k;
      else if (count === 1) start = firstCons;
      else {
        const pair = units[k - 2].c.slice(-1) + units[k - 1].c.charAt(0);
        const lastIsDigraph = units[k - 1].c.length > 1;
        start = !lastIsDigraph && units[k - 2].c.length === 1 && ONSET_PAIRS.has(pair) ? k - 2 : k - 1;
      }
      breaks.push(start);
    }
    lastNucleusEnd = e;
    k = e + 1;
  }

  const spans: [number, number][] = [];
  let from = 0;
  for (const b of breaks) {
    spans.push([units[from].a, units[b - 1].b]);
    from = b;
  }
  spans.push([units[from].a, units[units.length - 1].b]);
  return spans;
}

/** The syllables of a whole name, word by word. */
export function syllables(text: string): Syllable[] {
  const out: Syllable[] = [];
  // Sounds come from the whole name, so a letter keeps the sound it has in context ("ta·xi" → ta·ksi).
  const { sounds } = transcribe(text);
  let s = 0;
  for (const whole of splitWords(letters(text))) {
    // digits are said as words of their own: "NQUAL5" is nqual + 5
    const runs: (typeof whole)[] = [];
    for (const l of whole) {
      const digit = l.c >= '0' && l.c <= '9';
      const last = runs[runs.length - 1];
      if (last && (last[0].c >= '0' && last[0].c <= '9') === digit) last.push(l); else runs.push([l]);
    }
    for (const word of runs) for (const [a, b] of (word[0].c >= '0' && word[0].c <= '9' ? [[0, word.length - 1] as [number, number]] : splitWord(word))) {
      const from = word[a].i;
      const to = word[b].i + 1;
      let key = '';
      while (s < sounds.length && sounds[s].from < to) {
        if (sounds[s].from >= from) key += sounds[s].s;
        s++;
      }
      out.push({ text: text.slice(from, to), from, to, key });
    }
  }
  return out;
}
