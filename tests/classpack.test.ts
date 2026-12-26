import { describe, expect, it } from 'vitest';
import { buildClass, judgeClass, prepareQuery, searchClass, weakWords } from '../src/lib/classpack';

// A toy "restaurants" class where TACOS and CAFÉ are everywhere.
const names = [
  'TACOS', 'TACOS PARA LLEVAR', 'UNA DE TACOS', 'TACOS DE PERRO', 'TACOS EL GÜERO FIGUEROA', 'EL GÜERO', 'TACOS LUPE', 'TACOS DON CHUY',
  'CAFÉ LUPE', 'CAFÉ CENTRAL', 'CAFÉ', 'CAFÉ DEL PUERTO', 'TACOSLUPE', 'LA ESPERANZA', 'KAFFA', 'TACOS CAFÉ',
];
const cp = buildClass(names, 4); // a word carried by 4 names or more is common
const at = (name: string) => names.indexOf(name);
const verdict = (mine: string, mark: string) => judgeClass(prepareQuery(mine, cp), cp, at(mark));

describe('common words of a class', () => {
  it('finds them by counting, not from a list', () => {
    expect(weakWords('Tacos el Güero', cp).map((w) => w.word)).toEqual(['tacos']);
    expect(weakWords('Café Lupe', cp)).toEqual([{ word: 'cafe', count: 5 }]);
    expect(weakWords('Zurcir', cp)).toEqual([]);
    expect(buildClass(names).weak.size).toBe(0); // with the real threshold nothing is common in 16 names
  });

  it('sharing only a common word is not a collision', () => {
    for (const mark of ['TACOS', 'TACOS PARA LLEVAR', 'UNA DE TACOS', 'TACOS DON CHUY']) {
      const v = verdict('Takos el Güero', mark);
      expect(v === null || v.level === 'low', mark).toBe(true);
    }
  });

  it('what is left after the common word is what gets compared', () => {
    expect(verdict('Takos el Güero', 'EL GÜERO')!.level).toBe('high'); // güero = güero
    expect(verdict('Takos el Güero', 'TACOS EL GÜERO FIGUEROA')!.level).toBe('high');
    const far = verdict('Takos el Güero', 'TACOS DE PERRO'); // without "tacos", güero and perro are not alike
    expect(far === null || far.level === 'low').toBe(true);
    expect(verdict('Tacos Lupe', 'CAFÉ LUPE')!.level).toBe('high'); // both are "Lupe" plus a common word
    expect(verdict('Tacos Lupe', 'CAFÉ LUPE')!.core).toBe(true);
  });

  it('the same name is still the same name', () => {
    const v = verdict('Takos', 'TACOS')!;
    expect(v.level).toBe('high');
    expect(v.core).toBe(false);
    expect(verdict('Tacos Kafé', 'TACOS CAFÉ')!.level).toBe('high');
  });

  it('a name written as one word is compared whole', () => {
    expect(verdict('Tacos Lupe', 'TACOSLUPE')!.level).toBe('high');
    expect(verdict('Tacos Lupe', 'TACOSLUPE')!.core).toBe(false);
  });

  it('a common word against a mark that shares none is judged as usual', () => {
    expect(verdict('Kafe', 'KAFFA')!.level).toBe('medium');
    expect(verdict('Guero', 'TACOS')).toBeNull();
  });

  it('a house mark is never set aside, however often its owner repeats it', () => {
    // JUMEX is in many names (a portfolio), and it is also registered alone, seven times
    const juices = ['JUMEX', 'JUMEX FRESH', 'JUMEX UNICO', 'JUMEX SPORT', 'JUGOS DEL VALLE', 'JUGOS LA HUERTA', 'JUGOS SOL', 'JUGOS MIA'];
    const filings = [7, 0, 0, 0, 0, 0, 0, 0];
    const withRule = buildClass(juices, 4, filings);
    const without = buildClass(juices, 4);
    expect(weakWords('Jumex Zafiro', without).map((w) => w.word)).toEqual(['jumex']);
    expect(weakWords('Jumex Zafiro', withRule)).toEqual([]);
    expect(weakWords('Jugos Zafiro', withRule).map((w) => w.word)).toEqual(['jugos']); // a common word stays common
    expect(judgeClass(prepareQuery('Jumex Zafiro', withRule), withRule, 0)!.level).toBe('high'); // your name carries JUMEX
  });

  it('search puts the real collisions first', () => {
    const r = searchClass(prepareQuery('Takos el Güero', cp), cp);
    const high = r.filter((m) => m.level === 'high').map((m) => names[m.index]).sort();
    expect(high).toEqual(['EL GÜERO', 'TACOS EL GÜERO FIGUEROA']);
  });
});
