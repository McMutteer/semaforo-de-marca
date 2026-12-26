/// <reference lib="webworker" />
/**
 * The search runs here, off the main thread, and entirely on the visitor's device.
 * It downloads the index of the classes it is asked about (static files), prepares them
 * once, and answers every search from memory. The only requests it makes are for those files:
 * the name typed is never part of any request.
 */
import { buildClass, prepareQuery, searchClass, weakWords, type ClassPack, type WeakWord } from '../lib/classpack';
import { light, type Level, type Light, type Reason } from '../lib/engine';
import { parseDetail, parseNames, type Detail } from '../lib/match';

export interface Hit {
  cls: number;
  index: number;
  name: string;
  level: Level;
  reason: Reason;
  score: number;
  sound: number;
  look: number;
  /** Common words of the class that were set aside before comparing (empty when none were). */
  weak: WeakWord[];
  detail: Detail | null;
}

export type ToWorker =
  | { t: 'warm'; cls: number }
  | { t: 'search'; id: number; name: string; own: number[]; related: number[] };

export type FromWorker =
  | { t: 'progress'; id: number; cls: number; done: number; total: number }
  | { t: 'result'; id: number; name: string; light: Light; own: Hit[]; high: number; medium: number; compared: number; ms: number; pending: boolean }
  | { t: 'details'; id: number; hits: { cls: number; index: number; detail: Detail | null }[] }
  | { t: 'related'; id: number; light: Light; hits: Hit[]; compared: number; failed: number[] }
  | { t: 'error'; id: number; message: string };

interface Loaded { names: string[]; pack: ClassPack }

const base = new URL('/data/', self.location.origin).href; // static files at the site root
const file = (kind: 'c' | 'd', cls: number) => `${base}${kind}${String(cls).padStart(2, '0')}.bin`;

const classes = new Map<number, Promise<Loaded>>();
const details = new Map<number, Promise<string[]>>();

/** Download a file and return its text. The index files are gzip; a CDN may already have unpacked them. */
async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }
  return new TextDecoder().decode(buf);
}

function loadClass(cls: number): Promise<Loaded> {
  let p = classes.get(cls);
  if (!p) {
    p = fetchText(file('c', cls)).then((text) => {
      const { names, filings } = parseNames(text);
      return { names, pack: buildClass(names, undefined, filings) };
    });
    p.catch(() => classes.delete(cls)); // a failed download can be retried
    classes.set(cls, p);
  }
  return p;
}

function loadDetails(cls: number): Promise<string[]> {
  let p = details.get(cls);
  if (!p) {
    p = fetchText(file('d', cls)).then((text) => text.split('\n'));
    p.catch(() => details.delete(cls));
    details.set(cls, p);
  }
  return p;
}

/** The common words of both names, each once. */
function set(a: WeakWord[], b: WeakWord[]): WeakWord[] {
  const seen = new Map<string, WeakWord>();
  for (const w of [...a, ...b]) seen.set(w.word, w);
  return Array.from(seen.values());
}

const send = (m: FromWorker) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);
const RANK: Record<Level, number> = { high: 3, medium: 2, low: 1 };
const byCloseness = (a: Hit, b: Hit) => RANK[b.level] - RANK[a.level] || b.score - a.score || a.name.localeCompare(b.name);

let latest = 0;
/** At most this many related classes are checked: each one is another download. */
const MAX_RELATED = 4;

async function run(id: number, name: string, own: number[], related: number[]): Promise<void> {
  latest = id;
  const hits: Hit[] = [];
  let compared = 0;
  let done = 0;
  let spent = 0;
  let high = 0;
  let medium = 0;
  for (const cls of own) {
    const loaded = await loadClass(cls);
    if (latest !== id) return;
    const t0 = performance.now();
    const q = prepareQuery(name, loaded.pack);
    const all = searchClass(q, loaded.pack, 100000); // every resemblance is counted; only the closest are shown
    spent += performance.now() - t0;
    compared += loaded.names.length;
    for (const m of all) { if (m.level === 'high') high++; else if (m.level === 'medium') medium++; }
    for (const m of all.slice(0, 40)) hits.push({ cls, index: m.index, name: loaded.names[m.index], level: m.level, reason: m.reason, score: m.score, sound: m.sound, look: m.look, weak: m.core ? set(q.weak, weakWords(loaded.names[m.index], loaded.pack)) : [], detail: null });
    send({ t: 'progress', id, cls, done: ++done, total: own.length });
  }
  hits.sort(byCloseness);
  const shown = hits.slice(0, 60);
  const ownLight = light(hits);
  // A red light cannot get any redder: related classes are only read when they could change the answer.
  const toCheck = ownLight === 'red' ? [] : related.slice(0, MAX_RELATED);
  send({ t: 'result', id, name, light: ownLight, own: shown, high, medium, compared, ms: spent, pending: toCheck.length > 0 });

  // What the registry holds under each name found. Only downloaded for classes that produced a hit.
  const described: { cls: number; index: number; detail: Detail | null }[] = [];
  for (const cls of own) {
    if (!shown.some((h) => h.cls === cls)) continue;
    try {
      const lines = await loadDetails(cls);
      for (const h of shown) if (h.cls === cls) described.push({ cls, index: h.index, detail: parseDetail(lines[h.index]) });
    } catch { /* the hits stay without details */ }
  }
  if (latest !== id) return;
  if (described.length) send({ t: 'details', id, hits: described });
  if (!toCheck.length) return;

  // Related classes can only turn a green light amber, so only the very close marks matter.
  const strong: Hit[] = [];
  const failed: number[] = [];
  let comparedRelated = 0;
  for (const cls of toCheck) {
    try {
      const loaded = await loadClass(cls);
      if (latest !== id) return;
      comparedRelated += loaded.names.length;
      const q = prepareQuery(name, loaded.pack);
      const found = searchClass(q, loaded.pack, 40).filter((m) => m.level === 'high');
      if (!found.length) continue;
      const lines = await loadDetails(cls).catch(() => [] as string[]);
      for (const m of found) {
        strong.push({ cls, index: m.index, name: loaded.names[m.index], level: m.level, reason: m.reason, score: m.score, sound: m.sound, look: m.look, weak: m.core ? set(q.weak, weakWords(loaded.names[m.index], loaded.pack)) : [], detail: parseDetail(lines[m.index]) });
      }
    } catch { failed.push(cls); }
  }
  if (latest !== id) return;
  strong.sort(byCloseness);
  send({ t: 'related', id, light: light(hits, strong), hits: strong.slice(0, 12), compared: comparedRelated, failed });
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.t === 'warm') {
    loadClass(m.cls).catch(() => undefined);
  } else if (m.t === 'search') {
    run(m.id, m.name, m.own, m.related).catch((err) => send({ t: 'error', id: m.id, message: String(err?.message ?? err) }));
  }
};
