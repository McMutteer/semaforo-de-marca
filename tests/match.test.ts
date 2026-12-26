import { describe, expect, it } from 'vitest';
import { judge, light, pack, ready, search, slipsHigh, slipsMedium } from '../src/lib/engine';
import { parseDetail, parseNames } from '../src/lib/match';

const c = (mine: string, mark: string) => judge(ready(mine), pack([mark]), 0);

describe('judge: why two names collide', () => {
  it('same name', () => {
    const m = c('La Gracia de Sotero', 'LA GRACIA DE SOTERO')!;
    expect(m.reason).toBe('same');
    expect(m.score).toBe(1);
    expect(m.level).toBe('high');
  });
  it('same sound, different spelling', () => {
    const m = c('Sursir', 'ZURCIR')!;
    expect(m.reason).toBe('sound');
    expect(m.sound).toBe(1);
    expect(m.level).toBe('high');
  });
  it('filler words do not hide a collision', () => {
    expect(c('Gracia Sotero', 'La Gracia de Sotero')!.score).toBe(1);
  });
  it('one changed sound in a name of five or more is still very close', () => {
    expect(c('Adibas', 'Adidas')!.level).toBe('high');
    expect(c('Bimba', 'Bimbo')!.level).toBe('high');
  });
  it('one changed sound in a very short name is only somewhat close', () => {
    expect(c('Mike', 'Nike')!.level).toBe('high'); // m/n are near sounds
    expect(c('Rike', 'Nike')!.level).toBe('medium');
  });
  it('looks alike', () => {
    const m = c('Nqaul5', 'Nqual5')!;
    expect(m.level).toBe('high');
    expect(m.reason).toBe('look');
  });
  it('the mark carries your name', () => {
    const m = c('Zurcir', 'Zurcir Denim')!;
    expect(m.reason).toBe('contains');
    expect(m.level).toBe('high');
  });
  it('your name carries the mark', () => {
    const m = c('Tacos Zurcir', 'Zurcir')!;
    expect(m.reason).toBe('inside');
    expect(m.level).toBe('high');
  });
  it('a short shared word is weak', () => {
    const m = c('Sol', 'Sol de Oriente Restaurante Bar');
    expect(m === null || m.level === 'low').toBe(true);
  });
  it('sharing only a digit or a tiny word is not a collision', () => {
    for (const mark of ['5', 'H5', 'LA DE 5', 'A CINCO']) {
      const m = c('Nkual 5', mark);
      expect(m === null || m.level === 'low', mark).toBe(true);
    }
  });
  it('a merely similar word inside a longer name is not a collision', () => {
    const a = c('La Gracia de Sotero', 'Glassia');
    expect(a === null || a.level === 'low').toBe(true);
    const b = c('Cuida tu marca', 'La Maruca');
    expect(b === null || b.level === 'low').toBe(true);
  });
  it('unrelated names do not match', () => {
    expect(c('Zurcir', 'Panadería La Esperanza')).toBeNull();
    expect(c('Mesa', 'Silla')).toBeNull();
    const far = c('Tacos el Güero', 'Con-tacto Seguro');
    expect(far === null || far.level === 'low').toBe(true);
    expect(c('', 'Zurcir')).toBeNull();
    expect(c('Zurcir', '')).toBeNull();
  });
  it('tolerates more slips in longer names', () => {
    expect(slipsHigh(4)).toBe(0.5);
    expect(slipsHigh(6)).toBe(1);
    expect(slipsHigh(20)).toBeCloseTo(2.2);
    expect(slipsMedium(6)).toBe(1.5);
    expect(slipsMedium(20)).toBe(4);
  });
});

describe('search and light', () => {
  const names = ['ZURCIR', 'SURCO', 'ZURICH SEGUROS', 'LA ZURCIDORA', 'PAN BUENO', 'SUR SIR'];
  const marks = pack(names);
  it('lists the closest first and leaves the unrelated out', () => {
    const r = search(ready('Sursir'), marks);
    expect(['ZURCIR', 'SUR SIR']).toContain(names[r[0].index]);
    expect(r[0].level).toBe('high');
    expect(r.some((m) => names[m.index] === 'PAN BUENO')).toBe(false);
  });
  it('red, amber, green', () => {
    expect(light(search(ready('Sursir'), marks))).toBe('red');
    expect(light(search(ready('Xilófono Azul'), marks))).toBe('green');
    expect(light([], search(ready('Sursir'), marks))).toBe('amber');
    expect(light(search(ready('Zurko'), marks))).toBe('red'); // sounds exactly like SURCO
    expect(light(search(ready('Pan Buemi'), marks))).toBe('amber');
  });
});

describe('index files', () => {
  it('reads names and details line by line', () => {
    const parsed = parseNames('ZURCIR\nJUMEX\t7\nSIN NADA\n');
    expect(parsed.names).toEqual(['ZURCIR', 'JUMEX', 'SIN NADA']);
    expect(Array.from(parsed.filings)).toEqual([0, 7, 0]);
    expect(parseNames('').names).toEqual([]);
    expect(parseDetail('1\t0\t123\t456\t2026-01-02')).toEqual({ reg: 1, app: 0, exp: '123', regNo: '456', date: '2026-01-02' });
    expect(parseDetail('0\t2\t9\t\t2026-11')!.app).toBe(2);
    expect(parseDetail(undefined)).toBeNull();
  });
});
