import { describe, expect, it } from 'vitest';
import { letterKey, phoneticKey, transcribe } from '../src/lib/phonetic';

describe('phoneticKey: how a name sounds in Mexican Spanish', () => {
  const same: [string, string][] = [
    ['ZURCIR', 'SURSIR'],
    ['Koka Kola', 'cocacola'],
    ['Vaca', 'baca'],
    ['Hola', 'ola'],
    ['Queso', 'keso'],
    ['Guitarra', 'gitarra'.replace('gi', 'gui')],
    ['Jirafa', 'girafa'],
    ['Lluvia', 'yubia'],
    ['Pharma', 'farma'],
    ['Cool', 'kul'],
    ['Green', 'grin'],
    ['Whisky', 'uiski'],
    ['Zapato', 'sapato'],
    ['Cereza', 'seresa'],
    ['Acción', 'aksion'],
    ['Xochitl', 'sochitl'],
    ['Taxi', 'taksi'],
    ['Perro', 'pero'],
    ['Año', 'aÑo'],
    ['Puerta 5', 'puerta cinco'],
    ['Rock', 'rok'],
    ['Thalía', 'talia'],
    ['Pingüino', 'pinguino'.replace('gu', 'gü')],
    ['M&M', 'm y m'],
  ];
  for (const [a, b] of same) {
    it(`${a} sounds like ${b}`, () => expect(phoneticKey(a)).toBe(phoneticKey(b)));
  }

  it('keeps apart what sounds different', () => {
    expect(phoneticKey('gato')).not.toBe(phoneticKey('jato'));
    expect(phoneticKey('caña')).not.toBe(phoneticKey('cana'));
    expect(phoneticKey('guerra')).toBe('gera');
    expect(phoneticKey('gente')).toBe('jente');
    expect(phoneticKey('chico')).toBe('Ciko');
    expect(phoneticKey('show')).toBe('Xou');
  });

  it('ignores spaces, accents, case and punctuation', () => {
    expect(phoneticKey('  LA   Gracia, de Sotero! ')).toBe(phoneticKey('lagraciadesotero'));
    expect(phoneticKey('')).toBe('');
    expect(phoneticKey('!!!')).toBe('');
  });

  it('remembers which letters made each sound', () => {
    const t = transcribe('Queso');
    expect(t.key).toBe('keso');
    expect(t.sounds[0]).toEqual({ s: 'k', from: 0, to: 2 }); // "Qu"
    const z = transcribe('Chía');
    expect(z.sounds[0]).toEqual({ s: 'C', from: 0, to: 2 });
    expect(z.sounds[1]).toEqual({ s: 'i', from: 2, to: 3 });
  });
});

describe('letterKey: how a name looks', () => {
  it('drops accents, spaces and symbols', () => {
    expect(letterKey('Café Olé')).toBe('cafeole');
    expect(letterKey('NQUAL5')).toBe('nqual5');
  });
});
