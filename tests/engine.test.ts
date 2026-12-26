/**
 * The byte engine must agree with the readable reference (phonetic.ts, similarity.ts).
 * Checked on a fixed list, on random strings, and, when the index has been built, on
 * thousands of real mark names.
 */
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { lookDist, pack, rawKeys, ready, soundDist, soundText } from '../src/lib/engine';
import { letterKey, phoneticKey } from '../src/lib/phonetic';
import { letterDistance, soundDistance } from '../src/lib/similarity';

// A tiny deterministic random generator, so a failure can be reproduced.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
const ALPHA = 'aaeeiioouubcdfghjklmnñpqrstvwxyzü  0123456789&-\'.áéíóúÁÑ';
function randomName(r: () => number): string {
  const len = 1 + Math.floor(r() * 24);
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHA[Math.floor(r() * ALPHA.length)];
  return s;
}

const fixed = ['ZURCIR', 'Koka Kola', 'Whisky', 'Acción', 'Xochitl', 'Taxi', 'Pingüino', 'M&M', 'Puerta 5', 'Thalía', 'Quetzal',
  'Psicología', 'inhnato', 'Exsudado', 'Rey', 'y', 'Hh', 'LL', 'Guerra Güera', 'CC', 'acce', 'show', 'Cool Green', '2s', 'ñandú'];

describe('engine keys agree with the reference', () => {
  it('on the fixed list', () => {
    for (const name of fixed) {
      const k = rawKeys(name);
      expect(k.sound, name).toBe(phoneticKey(name));
      expect(k.look, name).toBe(letterKey(name));
    }
  });
  it('on 20,000 random strings', () => {
    const r = rng(20261226);
    for (let i = 0; i < 20000; i++) {
      const name = randomName(r);
      const k = rawKeys(name);
      if (k.sound !== phoneticKey(name) || k.look !== letterKey(name)) {
        expect({ name, ...k }).toEqual({ name, sound: phoneticKey(name), look: letterKey(name) });
      }
    }
  });
  const sample = 'public/data/c25.bin';
  it.skipIf(!existsSync(sample))('on every real mark name of class 25', () => {
    const names = gunzipSync(readFileSync(sample)).toString('utf8').split('\n').map((l) => l.split('\t')[0]).filter(Boolean);
    expect(names.length).toBeGreaterThan(1000);
    let bad = 0;
    for (const name of names) {
      const k = rawKeys(name);
      if (k.sound !== phoneticKey(name.slice(0, 160)) || k.look !== letterKey(name.slice(0, 160))) {
        if (bad++ < 3) expect({ name, ...k }).toEqual({ name, sound: phoneticKey(name), look: letterKey(name) });
      }
    }
    expect(bad).toBe(0);
  });
});

describe('engine distances agree with the reference', () => {
  it('on 20,000 random pairs, with and without a limit', () => {
    const r = rng(7);
    for (let i = 0; i < 20000; i++) {
      const a = ready(randomName(r));
      const b = ready(randomName(r));
      const sa = soundText(a.key), sb = soundText(b.key);
      const want = soundDistance(sa, sb);
      const got = soundDist(a.key, 0, a.key.length, b.key, 0, b.key.length, 1e9);
      expect(got, `${sa} / ${sb}`).toBeCloseTo(want, 4);
      const limit = r() * 4;
      const bounded = soundDist(a.key, 0, a.key.length, b.key, 0, b.key.length, limit);
      if (want <= limit) expect(bounded, `${sa} / ${sb} limit ${limit}`).toBeCloseTo(want, 4);
      else expect(bounded).toBeGreaterThan(limit);

      const la = String.fromCharCode(...a.look), lb = String.fromCharCode(...b.look);
      const wantL = letterDistance(la, lb);
      expect(lookDist(a.look, 0, a.look.length, b.look, 0, b.look.length, 1e9)).toBe(wantL);
      const lim = Math.floor(r() * 5);
      const bl = lookDist(a.look, 0, a.look.length, b.look, 0, b.look.length, lim);
      if (wantL <= lim) expect(bl).toBe(wantL); else expect(bl).toBeGreaterThan(lim);
    }
  });
});

describe('pack', () => {
  it('prepares a list exactly like ready() prepares one name', () => {
    const names = ['La Gracia de Sotero', 'ZURCIR DENIM', 'de la', 'h', '', 'Tacos & Más 24'];
    const p = pack(names);
    expect(p.n).toBe(names.length);
    names.forEach((name, i) => {
      const one = ready(name);
      expect(Array.from(p.key.subarray(p.keyOff[i], p.keyOff[i + 1]))).toEqual(Array.from(one.key));
      expect(Array.from(p.look.subarray(p.lookOff[i], p.lookOff[i + 1]))).toEqual(Array.from(one.look));
      expect(Array.from(p.ends.subarray(p.endsOff[i], p.endsOff[i + 1]))).toEqual(Array.from(one.ends));
    });
  });
  it('drops filler words, unless the name is only filler', () => {
    expect(soundText(ready('La Gracia de Sotero').key)).toBe('grasiasotero');
    expect(soundText(ready('de la').key)).toBe('dela');
  });
});
