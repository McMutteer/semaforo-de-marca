/**
 * Show WHY two names collide: both names cut into syllables, every letter painted by what
 * happens to its sound when the two are said one after the other.
 *
 *   same    the sound is in both names, in the same place
 *   near    the sounds are different but easy to confuse (b/p, m/n, e/i ...)
 *   diff    a different sound takes that place
 *   extra   the sound exists only in this name
 *   filler  a word that does not count (de, la, the ...)
 *   common  a word carried by so many marks of the class that sharing it means nothing
 */
import { FILLER_WORDS } from './filler';
import { baseLetter, letters, splitWords, transcribe, type Sound } from './phonetic';
import { alignSounds } from './similarity';
import { syllables } from './syllables';

export type State = 'same' | 'near' | 'diff' | 'extra' | 'filler' | 'common';

export interface Piece { text: string; state: State }
/** A syllable as a list of painted pieces. `gap` is true when a space comes before it. */
export interface Chunk { pieces: Piece[]; gap: boolean }

const FILLER = new Set(FILLER_WORDS);

/** The sounds of the words that count, plus the letter ranges of the filler words. */
function meaningful(text: string, weak: Set<string>): { sounds: Sound[]; filler: [number, number][]; common: [number, number][] } {
  const words = splitWords(letters(text));
  const ranges = words.map((w) => [w[0].i, w[w.length - 1].i + 1] as [number, number]);
  const plain = words.map((w) => w.map((x) => (x.c === 'ü' ? 'u' : x.c)).join(''));
  const isFiller = plain.map((w) => FILLER.has(w));
  const all = transcribe(text).sounds;
  const within = (s: Sound, r: [number, number]) => s.from >= r[0] && s.from < r[1];
  const sounding = ranges.map((r) => all.some((s) => within(s, r)));
  // if every word is filler, they all count (same rule as the engine)
  const anyReal = ranges.some((_, i) => !isFiller[i] && sounding[i]);
  const filler = anyReal ? ranges.filter((_, i) => isFiller[i]) : [];
  // common words of the class are set aside too, as long as something is left
  const counts = (i: number) => sounding[i] && !(anyReal && isFiller[i]);
  const isCommon = plain.map((w, i) => counts(i) && weak.has(w));
  const anyLeft = ranges.some((_, i) => counts(i) && !isCommon[i]);
  const common = anyLeft ? ranges.filter((_, i) => isCommon[i]) : [];
  const sounds = all.filter((s) => !filler.some((r) => within(s, r)) && !common.some((r) => within(s, r)));
  return { sounds, filler, common };
}

const WORSE: Record<State, number> = { same: 0, near: 1, diff: 2, extra: 2, filler: -1, common: -1 };

function paint(text: string, sounds: Sound[], states: State[], filler: [number, number][], common: [number, number][]): Chunk[] {
  // state of every letter position of the text
  const at = new Array<State | undefined>(text.length);
  sounds.forEach((s, k) => {
    for (let i = s.from; i < s.to; i++) if (at[i] === undefined || WORSE[states[k]] > WORSE[at[i]!]) at[i] = states[k];
  });
  for (const [a, b] of filler) for (let i = a; i < b; i++) at[i] = 'filler';
  for (const [a, b] of common) for (let i = a; i < b; i++) at[i] = 'common';
  // silent letters (h, the u of "que") take the state of the letter before them, else the one after
  for (let i = 0; i < text.length; i++) {
    if (at[i] !== undefined || !/[a-zñü0-9]/.test(baseLetter(text[i]))) continue;
    let j = i - 1;
    while (j >= 0 && at[j] === undefined && /\S/.test(text[j])) j--;
    let k = i + 1;
    while (k < text.length && at[k] === undefined && /\S/.test(text[k])) k++;
    at[i] = (j >= 0 && at[j] !== undefined ? at[j] : k < text.length ? at[k] : undefined) ?? 'same';
  }

  const out: Chunk[] = [];
  let prevEnd = 0;
  for (const syl of syllables(text)) {
    const pieces: Piece[] = [];
    for (let i = syl.from; i < syl.to; i++) {
      const st = at[i] ?? 'same';
      const last = pieces[pieces.length - 1];
      if (last && last.state === st) last.text += text[i];
      else pieces.push({ text: text[i], state: st });
    }
    out.push({ pieces, gap: out.length > 0 && /\s/.test(text.slice(prevEnd, syl.from)) });
    prevEnd = syl.to;
  }
  return out;
}

export interface Explanation {
  mine: Chunk[];
  theirs: Chunk[];
  /** How many sounds are shared, near, or different (filler words aside). */
  same: number;
  near: number;
  different: number;
}

/**
 * Paint `mine` (what the person typed) against `theirs` (the mark on file).
 * `weak` holds the words (plain letters) that are common in the class and were set aside.
 */
export function explain(mine: string, theirs: string, weak: Iterable<string> = []): Explanation {
  const set = new Set(weak);
  const a = meaningful(mine, set);
  const b = meaningful(theirs, set);
  const ka = a.sounds.map((s) => s.s).join('');
  const kb = b.sounds.map((s) => s.s).join('');
  const sa = new Array<State>(ka.length).fill('extra');
  const sb = new Array<State>(kb.length).fill('extra');
  let same = 0, near = 0, different = 0;
  for (const step of alignSounds(ka, kb)) {
    if (step.op === 'same') { sa[step.i] = 'same'; sb[step.j] = 'same'; same++; }
    else if (step.op === 'near') { sa[step.i] = 'near'; sb[step.j] = 'near'; near++; }
    else if (step.op === 'diff') { sa[step.i] = 'diff'; sb[step.j] = 'diff'; different++; }
    else different++;
  }
  return { mine: paint(mine, a.sounds, sa, a.filler, a.common), theirs: paint(theirs, b.sounds, sb, b.filler, b.common), same, near, different };
}
