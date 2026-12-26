import { describe, expect, it } from 'vitest';
import { syllables } from '../src/lib/syllables';

const split = (s: string) => syllables(s).map((x) => x.text).join('·');

describe('syllables', () => {
  const cases: [string, string][] = [
    ['zurcir', 'zur·cir'],
    ['chocolate', 'cho·co·la·te'],
    ['hablar', 'ha·blar'],
    ['canto', 'can·to'],
    ['instante', 'ins·tan·te'],
    ['cielo', 'cie·lo'],
    ['caos', 'ca·os'],
    ['perro', 'pe·rro'],
    ['calle', 'ca·lle'],
    ['queso', 'que·so'],
    ['guitarra', 'gui·ta·rra'],
    ['transporte', 'trans·por·te'],
    ['México', 'Mé·xi·co'],
    ['abstracto', 'abs·trac·to'],
    ['aire', 'ai·re'],
    ['rey', 'rey'],
    ['brr', 'brr'],
    ['NQUAL5', 'NQUAL·5'],
    ['Puerta24', 'Puer·ta·24'],
  ];
  for (const [word, want] of cases) it(`${word} → ${want}`, () => expect(split(word)).toBe(want));

  it('splits each word of a name and keeps positions', () => {
    const s = syllables('La Gracia');
    expect(s.map((x) => x.text)).toEqual(['La', 'Gra', 'cia']);
    expect(s[1].from).toBe(3);
    expect(s[2].key).toBe('sia');
  });

  it('gives each chunk the sound it has inside the word', () => {
    expect(syllables('taxi').map((x) => x.key)).toEqual(['ta', 'ksi']);
  });
});
