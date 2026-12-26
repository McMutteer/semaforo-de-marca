/**
 * How a brand name SOUNDS when a Mexican Spanish speaker reads it aloud.
 *
 * `transcribe()` turns a name into a string of one-character sound symbols and remembers
 * which letters of the original text produced each sound, so the UI can paint the exact
 * letters that collide.
 *
 * It is a reading model, not a dictionary: Spanish spelling rules, plus a handful of habits
 * that are common in brand names in Mexico (oo → u, ee → i, ph → f, sh, th → t, ck → k).
 *
 * Sound symbols (one char each):
 *   vowels  a e i o u
 *   b (b, v)      k (c+a/o/u, k, qu)   s (s, z, c+e/i, x at the start)
 *   C (ch)        X (sh)               j (j, g+e/i, mexican x in "México")
 *   g (g+a/o/u, gu+e/i)                y (y, ll)
 *   N (ñ)         r (r, rr)            d f l m n p t
 *   digits are read as words: 5 → "sinko"
 */

export interface Sound {
  /** One-character sound symbol. */
  s: string;
  /** Start index (inclusive) in the original text of the letters that produce it. */
  from: number;
  /** End index (exclusive). */
  to: number;
}

export interface Transcription {
  /** The sounds of the whole name, words run together (spaces do not sound). */
  sounds: Sound[];
  /** `sounds` as a plain string: the phonetic key. */
  key: string;
}

const DIGIT_WORDS = ['sero', 'uno', 'dos', 'tres', 'kuatro', 'sinko', 'seis', 'siete', 'oCo', 'nuebe'];

const ACCENTS: Record<string, string> = {
  á: 'a', à: 'a', ä: 'a', â: 'a', ã: 'a', å: 'a',
  é: 'e', è: 'e', ë: 'e', ê: 'e',
  í: 'i', ì: 'i', ï: 'i', î: 'i',
  ó: 'o', ò: 'o', ö: 'o', ô: 'o', õ: 'o',
  ú: 'u', ù: 'u', û: 'u',
  ç: 's', ß: 's',
};

/** Lowercase letter without accent; 'ñ' and 'ü' are kept because they change the sound. */
export function baseLetter(ch: string): string {
  const c = ch.toLowerCase();
  return ACCENTS[c] ?? c;
}

interface Letter {
  c: string; // base letter, digit, or ' ' for a word break
  i: number; // index in the original text
}

/** The letters that matter, each with its position in the original text. */
export function letters(text: string): Letter[] {
  const out: Letter[] = [];
  const chars = Array.from(text);
  let pos = 0;
  for (const raw of chars) {
    const c = baseLetter(raw);
    if ((c >= 'a' && c <= 'z') || c === 'ñ' || c === 'ü' || (c >= '0' && c <= '9')) {
      out.push({ c, i: pos });
    } else if (c === '&') {
      // "&" is read "y" in Spanish
      out.push({ c: ' ', i: pos }, { c: 'y', i: pos }, { c: ' ', i: pos });
    } else if (out.length && out[out.length - 1].c !== ' ') {
      out.push({ c: ' ', i: pos });
    }
    pos += raw.length;
  }
  while (out.length && out[out.length - 1].c === ' ') out.pop();
  return out;
}

const isVowel = (c: string | undefined) => c === 'a' || c === 'e' || c === 'i' || c === 'o' || c === 'u' || c === 'ü';
const isFront = (c: string | undefined) => c === 'e' || c === 'i';

/** Transcribe one word (no spaces) given as letters with positions. */
function transcribeWord(w: Letter[], out: Sound[]): void {
  const n = w.length;
  const at = (k: number) => (k >= 0 && k < n ? w[k].c : undefined);
  const push = (s: string, a: number, b: number) => {
    // a doubled sound inside a word is heard once ("ll", "rr", "ss", "nn", "oo" are handled before reaching here)
    const last = out[out.length - 1];
    if (last && last.s === s && last.to === w[a].i && a > 0 && !isVowel(s)) {
      last.to = w[b].i + 1;
      return;
    }
    out.push({ s, from: w[a].i, to: w[b].i + 1 });
  };

  let k = 0;
  while (k < n) {
    const c = w[k].c;
    const next = at(k + 1);
    const next2 = at(k + 2);

    if (c >= '0' && c <= '9') {
      for (const s of DIGIT_WORDS[Number(c)]) out.push({ s, from: w[k].i, to: w[k].i + 1 });
      k += 1;
      continue;
    }

    switch (c) {
      case 'a':
      case 'i':
      case 'u':
        push(c, k, k);
        k += 1;
        break;
      case 'e':
        if (next === 'e') { push('i', k, k + 1); k += 2; } // "green" → grin
        else { push('e', k, k); k += 1; }
        break;
      case 'o':
        if (next === 'o') { push('u', k, k + 1); k += 2; } // "cool" → kul
        else { push('o', k, k); k += 1; }
        break;
      case 'ü':
        push('u', k, k);
        k += 1;
        break;
      case 'b':
      case 'v':
        push('b', k, k);
        k += 1;
        break;
      case 'w':
        // "w" reads as u ("whisky" → uiski); between vowels or before a consonant it is still u
        if (next === 'h') { push('u', k, k + 1); k += 2; }
        else { push('u', k, k); k += 1; }
        break;
      case 'c':
        if (next === 'h') { push('C', k, k + 1); k += 2; }
        else if (next === 'k') { push('k', k, k + 1); k += 2; }
        else if (next === 'c' && isFront(next2)) { push('k', k, k); push('s', k + 1, k + 1); k += 2; } // "acción"
        else if (isFront(next)) { push('s', k, k); k += 1; }
        else { push('k', k, k); k += 1; }
        break;
      case 'k':
        push('k', k, k);
        k += 1;
        break;
      case 'q':
        if (next === 'u' && isFront(next2)) { push('k', k, k + 1); k += 2; }
        else if (next === 'u') { push('k', k, k); k += 1; } // "quo" → kuo
        else { push('k', k, k); k += 1; }
        break;
      case 'g':
        if (next === 'u' && isFront(next2)) { push('g', k, k + 1); k += 2; } // "guitarra"
        else if (next === 'ü') { push('g', k, k); k += 1; } // "pingüino" → g + u
        else if (isFront(next)) { push('j', k, k); k += 1; }
        else { push('g', k, k); k += 1; }
        break;
      case 'j':
        push('j', k, k);
        k += 1;
        break;
      case 'h':
        k += 1; // silent
        break;
      case 'l':
        if (next === 'l') { push('y', k, k + 1); k += 2; }
        else { push('l', k, k); k += 1; }
        break;
      case 'ñ':
        push('N', k, k);
        k += 1;
        break;
      case 'p':
        if (next === 'h') { push('f', k, k + 1); k += 2; }
        else if (k === 0 && next === 's') { push('s', k, k + 1); k += 2; } // "psico" → siko
        else { push('p', k, k); k += 1; }
        break;
      case 'r':
        if (next === 'r') { push('r', k, k + 1); k += 2; }
        else { push('r', k, k); k += 1; }
        break;
      case 's':
        if (next === 'h') { push('X', k, k + 1); k += 2; }
        else if (next === 'c' && isFront(next2)) { push('s', k, k + 1); k += 2; } // "piscina"
        else { push('s', k, k); k += 1; }
        break;
      case 't':
        if (next === 'h') { push('t', k, k + 1); k += 2; }
        else if (next === 'z') { push('s', k, k + 1); k += 2; } // "quetzal" is heard ketsal ≈ kesal
        else { push('t', k, k); k += 1; }
        break;
      case 'x':
        if (k === 0) { push('s', k, k); k += 1; } // "Xochimilco"
        else { push('k', k, k); out.push({ s: 's', from: w[k].i, to: w[k].i + 1 }); k += 1; }
        break;
      case 'y':
        // alone ("y"), or at the end after a vowel ("rey"), it is the vowel i
        if (n === 1 || (k === n - 1) || !isVowel(next)) { push('i', k, k); }
        else { push('y', k, k); }
        k += 1;
        break;
      case 'z':
        push('s', k, k);
        k += 1;
        break;
      default:
        // d f m n p t and anything else: one letter, one sound
        push(c, k, k);
        k += 1;
    }
  }
}

/** Split letters into words at the breaks. */
export function splitWords<T extends { c: string }>(ls: T[]): T[][] {
  const words: T[][] = [];
  let cur: T[] = [];
  for (const l of ls) {
    if (l.c === ' ') {
      if (cur.length) words.push(cur);
      cur = [];
    } else cur.push(l);
  }
  if (cur.length) words.push(cur);
  return words;
}

export function transcribe(text: string): Transcription {
  const sounds: Sound[] = [];
  for (const word of splitWords(letters(text))) transcribeWord(word, sounds);
  let key = '';
  for (const s of sounds) key += s.s;
  return { sounds, key };
}

/** Just the key; the hot path of the search worker. */
export function phoneticKey(text: string): string {
  return transcribe(text).key;
}

/** The name as plain letters, no accents, no spaces: how it LOOKS. */
export function letterKey(text: string): string {
  let out = '';
  for (const l of letters(text)) if (l.c !== ' ') out += l.c === 'ü' ? 'u' : l.c;
  return out;
}

/** Per word: how it sounds and how it looks. One pass; used to prepare every mark of the index. */
export function wordKeys(text: string): { sound: string[]; look: string[] } {
  const sound: string[] = [];
  const look: string[] = [];
  for (const word of splitWords(letters(text))) {
    const out: Sound[] = [];
    transcribeWord(word, out);
    let k = '';
    for (const s of out) k += s.s;
    let l = '';
    for (const x of word) l += x.c === 'ü' ? 'u' : x.c;
    sound.push(k);
    look.push(l);
  }
  return { sound, look };
}
