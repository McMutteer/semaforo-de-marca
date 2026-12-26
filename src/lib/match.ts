/**
 * The class index as the browser receives it. Two files per class, same line order:
 *   cNN.bin  one mark name per line (enough to decide the color of the light)
 *   dNN.bin  what the registry holds under that name (shown next to each result)
 * The comparison itself lives in engine.ts.
 */

/** What the registry holds under one name in one class. */
export interface Detail {
  /** Live registrations with exactly this name in this class. */
  reg: number;
  /** Applications on file (published for opposition, no registration number yet). */
  app: number;
  /** File number of the most recent one. */
  exp: string;
  /** Registration number of the most recent registration, or ''. */
  regNo: string;
  /** Date of the most recent one: registration date (YYYY-MM-DD), else publication month (YYYY-MM). */
  date: string;
}

export interface ClassNames {
  names: string[];
  /** Per name: how many filings carry exactly it, when three or more do; otherwise 0. */
  filings: Uint16Array;
}

/** The names of a class, one per line; a name with three or more filings carries a tab and that number. */
export function parseNames(text: string): ClassNames {
  const names = text.split('\n');
  while (names.length && names[names.length - 1] === '') names.pop();
  const filings = new Uint16Array(names.length);
  for (let i = 0; i < names.length; i++) {
    const tab = names[i].indexOf('\t');
    if (tab !== -1) {
      filings[i] = Math.min(65535, Number(names[i].slice(tab + 1)) || 0);
      names[i] = names[i].slice(0, tab);
    }
  }
  return { names, filings };
}

/** One line of the details file. */
export function parseDetail(line: string | undefined): Detail | null {
  if (!line) return null;
  const f = line.split('\t');
  return { reg: Number(f[0]) || 0, app: Number(f[1]) || 0, exp: f[2] ?? '', regNo: f[3] ?? '', date: f[4] ?? '' };
}
