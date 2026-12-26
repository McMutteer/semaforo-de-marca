import { describe, expect, it } from 'vitest';
import { explain, type Chunk } from '../src/lib/explain';

const show = (chunks: Chunk[]) => chunks.map((c) => (c.gap ? ' ' : '') + c.pieces.map((p) => `${p.text}:${p.state}`).join(',')).join('|');

describe('explain: which letters collide', () => {
  it('same sound, different letters: everything matches', () => {
    const e = explain('Sursir', 'ZURCIR');
    expect(show(e.mine)).toBe('Sur:same|sir:same');
    expect(show(e.theirs)).toBe('ZUR:same|CIR:same');
    expect([e.same, e.near, e.different]).toEqual([6, 0, 0]);
  });
  it('marks the one sound that changes', () => {
    const e = explain('Adibas', 'Adidas');
    expect(show(e.mine)).toBe('A:same|di:same|b:diff,as:same');
    expect(e.different).toBe(1);
  });
  it('marks near sounds apart from different ones', () => {
    const e = explain('Pata', 'Bata');
    expect(show(e.mine)).toBe('P:near,a:same|ta:same');
    expect(e.near).toBe(1);
  });
  it('the part only one name has is extra', () => {
    const e = explain('Zurcir', 'Zurcir Denim');
    expect(show(e.theirs)).toBe('Zur:same|cir:same| De:extra|nim:extra');
    expect(show(e.mine)).toBe('Zur:same|cir:same');
  });
  it('filler words are set aside, and silent letters follow their neighbours', () => {
    const e = explain('Gracia Sotero', 'La Gracia de Sotero');
    expect(show(e.theirs)).toBe('La:filler| Gra:same|cia:same| de:filler| So:same|te:same|ro:same');
    expect(show(explain('Hola', 'Ola').mine)).toBe('Ho:same|la:same');
    expect(show(explain('Queso', 'Keso').mine)).toBe('Que:same|so:same');
  });
  it('copes with empty and odd input', () => {
    expect(explain('', 'Zurcir').mine).toEqual([]);
    expect(explain('!!!', '???').same).toBe(0);
    expect(show(explain('de la', 'de la').mine)).toBe('de:same| la:same');
  });
});
