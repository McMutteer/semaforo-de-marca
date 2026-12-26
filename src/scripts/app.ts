/**
 * The page: the form, the class picker, the traffic light and the list of results.
 * It talks to worker.ts, which holds the index and does the comparing.
 */
import { NICE_CLASSES } from '../data/classes';
import { strings, type Lang } from '../i18n';
import { baseLetter, letterKey } from '../lib/phonetic';
import { esc, formatNumber, renderBlind, renderHits, renderRelated, renderStatus, verdictText, type HitView } from '../lib/render';
import type { FromWorker, Hit, ToWorker } from './worker';
import type { Light } from '../lib/engine';

const lang: Lang = document.documentElement.lang.startsWith('en') ? 'en' : 'es';
const t = strings[lang];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const form = $<HTMLFormElement>('buscador');
const nameInput = $<HTMLInputElement>('nombre');
const bizInput = $<HTMLInputElement>('giro');
const chips = $<HTMLUListElement>('elegidas');
const suggest = $<HTMLUListElement>('sugerencias');
const notice = $<HTMLParagraphElement>('aviso');
const signal = $<HTMLDivElement>('semaforo');
const say = $<HTMLDivElement>('veredicto');
const result = $<HTMLElement>('resultado');

const MAX_CLASSES = 3;
let chosen: number[] = [];
let searchId = 0;
let current: { id: number; name: string; own: Hit[]; related: Hit[]; light: Light; high: number; medium: number; pending: boolean; failed: number[] } | null = null;

// ---- the worker ------------------------------------------------------------------------------

let worker: Worker | null = null;
function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<FromWorker>) => onWorker(e.data);
    worker.onerror = () => fail();
  }
  return worker;
}
const post = (m: ToWorker) => getWorker().postMessage(m);

// ---- the class picker --------------------------------------------------------------------------

const plain = (s: string) => Array.from(s.toLowerCase(), baseLetter).join('').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const CATALOGUE = NICE_CLASSES.map((c) => ({
  n: c.n,
  label: c[lang],
  words: [...(lang === 'es' ? c.esKeywords : c.enKeywords), ...(lang === 'es' ? c.enKeywords : c.esKeywords), c[lang]].map(plain),
}));

/** Classes whose keywords match what the person typed, best first. */
function matchClasses(text: string): number[] {
  const q = plain(text);
  if (!q) return [];
  if (/^\d{1,2}$/.test(q) && Number(q) >= 1 && Number(q) <= 45) return [Number(q)];
  const scored: [number, number][] = [];
  for (const c of CATALOGUE) {
    let best = 0;
    for (const w of c.words) {
      let s = 0;
      if (w === q) s = 100;
      else if (w.startsWith(q)) s = 80 - Math.min(20, w.length - q.length);
      else if (q.length >= 3 && (` ${w}`).includes(` ${q}`)) s = 60;
      else if (q.length >= 4 && w.includes(q)) s = 40;
      else if (q.length >= 5 && w.length >= 4 && q.includes(w)) s = 30;
      if (s > best) best = s;
    }
    if (best) scored.push([best, c.n]);
  }
  return scored.sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, 6).map((x) => x[1]);
}

let active = -1;
function showSuggestions(list: number[], typed: string): void {
  active = -1;
  if (!typed.trim()) { suggest.hidden = true; bizInput.setAttribute('aria-expanded', 'false'); return; }
  suggest.innerHTML = list.length
    ? list.map((n, i) => `<li role="option" id="op-${i}" data-cls="${n}" aria-selected="false"><span class="num">${n}</span>${esc(NICE_CLASSES[n - 1][lang])}</li>`).join('')
    : `<li class="suggest__none" role="option" aria-disabled="true">${esc(t.bizNone)}</li>`;
  suggest.hidden = false;
  bizInput.setAttribute('aria-expanded', 'true');
}
function highlight(i: number): void {
  const items = Array.from(suggest.querySelectorAll<HTMLLIElement>('li[data-cls]'));
  if (!items.length) return;
  active = (i + items.length) % items.length;
  items.forEach((el, k) => el.setAttribute('aria-selected', String(k === active)));
  bizInput.setAttribute('aria-activedescendant', items[active].id);
  items[active].scrollIntoView({ block: 'nearest' });
}

function drawChips(): void {
  chips.innerHTML = chosen.map((n) => `<li><span class="num">${n}</span>${esc(NICE_CLASSES[n - 1][lang])}<button type="button" data-remove="${n}" aria-label="${esc(t.remove)} ${t.classWord} ${n}">×</button></li>`).join('');
  document.querySelectorAll<HTMLButtonElement>('[data-cls].quick__btn, [data-cls].all__btn').forEach((b) => b.setAttribute('aria-pressed', String(chosen.includes(Number(b.dataset.cls)))));
}

function addClass(n: number): void {
  if (chosen.includes(n)) return;
  if (chosen.length >= MAX_CLASSES) { warn(t.bizMax); return; }
  chosen.push(n);
  post({ t: 'warm', cls: n }); // start downloading while the person is still typing
  drawChips();
  warn('');
  bizInput.value = '';
  showSuggestions([], '');
  if (nameInput.value.trim().length >= 2) runSearch();
}
function removeClass(n: number): void {
  chosen = chosen.filter((x) => x !== n);
  drawChips();
  // the light on screen answered a different question: ask again, or switch it off
  if (chosen.length && readable(nameInput.value)) runSearch(); else reset();
}
function toggleClass(n: number): void {
  if (chosen.includes(n)) removeClass(n); else addClass(n);
}

bizInput.addEventListener('input', () => showSuggestions(matchClasses(bizInput.value), bizInput.value));
bizInput.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); highlight(active + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); highlight(active - 1); }
  else if (e.key === 'Escape') { showSuggestions([], ''); }
  else if (e.key === 'Enter') {
    const items = Array.from(suggest.querySelectorAll<HTMLLIElement>('li[data-cls]'));
    if (!suggest.hidden && items.length) {
      e.preventDefault();
      addClass(Number(items[Math.max(0, active)].dataset.cls));
    }
  } else if (e.key === 'Backspace' && !bizInput.value && chosen.length) {
    removeClass(chosen[chosen.length - 1]);
  }
});
suggest.addEventListener('mousedown', (e) => {
  const li = (e.target as HTMLElement).closest<HTMLLIElement>('li[data-cls]');
  if (li) { e.preventDefault(); addClass(Number(li.dataset.cls)); bizInput.focus(); }
});
bizInput.addEventListener('blur', () => setTimeout(() => showSuggestions([], ''), 120));
chips.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-remove]');
  if (b) removeClass(Number(b.dataset.remove));
});
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.quick__btn, .all__btn');
  if (b) toggleClass(Number(b.dataset.cls));
});

// ---- searching ---------------------------------------------------------------------------------

function warn(text: string): void {
  notice.textContent = text;
  notice.hidden = !text;
}

function setLight(state: Light | 'off' | 'wait', word: string, title: string, text = ''): void {
  signal.dataset.light = state;
  say.innerHTML = `<p class="signal__word">${esc(word)}</p><p class="signal__title">${esc(title)}</p>${text ? `<p class="signal__text">${esc(text)}</p>` : ''}`;
}

function relatedOf(own: number[]): number[] {
  const out = new Set<number>();
  for (const n of own) for (const r of NICE_CLASSES[n - 1].related) if (!own.includes(r)) out.add(r);
  return Array.from(out).slice(0, 6);
}

/** A name can be compared only if it has at least two letters or digits to read. */
const readable = (name: string) => letterKey(name).length >= 2;

/** Switch the light off and forget the last answer. */
function reset(): void {
  searchId++; // any answer still on its way is for a question nobody is asking any more
  current = null;
  setLight('off', t.idleTitle, t.idleText);
  result.hidden = true;
  result.innerHTML = '';
  history.replaceState(null, '', location.pathname);
}

function runSearch(): void {
  const name = nameInput.value.trim();
  if (!readable(name)) { warn(t.needName); nameInput.focus(); return; }
  if (!chosen.length) { warn(t.needClass); bizInput.focus(); return; }
  warn('');
  const id = ++searchId;
  current = null;
  setLight('wait', '…', `${t.loading} ${chosen[0]}`);
  post({ t: 'search', id, name, own: chosen.slice(), related: relatedOf(chosen) });
  // The search can be shared as a link, but it travels after the "#": browsers never send that part to a server.
  history.replaceState(null, '', `${location.pathname}#n=${encodeURIComponent(name)}&c=${chosen.join(',')}`);
}

const view = (h: Hit): HitView => h;

function draw(compared: number, ms: number): void {
  if (!current) return;
  const v = { light: current.light, own: current.own.map(view), related: current.related.map(view), high: current.high, medium: current.medium };
  const text = verdictText(t, v);
  // green is only said once the related classes have been read
  if (current.pending && current.light === 'green') setLight('wait', '…', t.checkingRelated);
  else setLight(current.light, text.word, text.title, text.text);
  result.hidden = false;
  result.dataset.light = current.light;
  result.innerHTML =
    `<p class="result__meta">${esc(t.compared(formatNumber(compared, lang), ms < 10 ? ms.toFixed(1) : ms.toFixed(0)))}</p>` +
    (current.failed.length ? `<p class="result__error">${esc(t.relatedFailed(current.failed.join(', ')))}</p>` : '') +
    renderHits(t, lang, current.name, v) +
    renderBlind(t);
}

let lastCompared = 0;
let lastMs = 0;

function onWorker(m: FromWorker): void {
  if (m.id !== searchId) return; // an answer to a search the person already replaced
  if (m.t === 'progress') {
    if (m.done < m.total) setLight('wait', '…', `${t.loading} ${chosen[m.done] ?? ''} (${m.done + 1} ${t.loadingOf} ${m.total})`);
  } else if (m.t === 'result') {
    current = { id: m.id, name: m.name, own: m.own, related: [], light: m.light, high: m.high, medium: m.medium, pending: m.pending, failed: [] };
    lastCompared = m.compared;
    lastMs = m.ms;
    draw(lastCompared, lastMs);
    if (matchMedia('(max-width: 899px)').matches) signal.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  } else if (m.t === 'details') {
    if (!current) return;
    for (const d of m.hits) {
      const hit = current.own.find((h) => h.cls === d.cls && h.index === d.index);
      if (hit) hit.detail = d.detail;
    }
    // fill in the status of the rows already on screen, without redrawing them
    const rows = Array.from(result.querySelectorAll<HTMLLIElement>(':scope > .hits > .hit, :scope > .more > .hits > .hit'));
    const shown = [...current.own.filter((h) => h.level !== 'low'), ...current.own.filter((h) => h.level === 'low').slice(0, 12)];
    rows.forEach((row, i) => {
      const slot = row.querySelector('[data-status]');
      if (slot && shown[i]) slot.outerHTML = renderStatus(t, shown[i].detail);
    });
  } else if (m.t === 'related') {
    if (!current) return;
    current.related = m.hits;
    current.failed = m.failed;
    lastCompared += m.compared;
    if (m.light !== current.light || current.pending || m.failed.length) {
      current.light = m.light;
      current.pending = false;
      draw(lastCompared, lastMs);
    } else {
      const slot = result.querySelector('[data-related]');
      if (slot) slot.innerHTML = renderRelated(t, lang, current.name, m.hits.map(view), !current.own.some((h) => h.level !== 'low'));
    }
  } else if (m.t === 'error') {
    fail();
  }
}

function fail(): void {
  setLight('off', t.idleTitle, t.failed);
  result.hidden = false;
  result.innerHTML = `<p class="result__error">${esc(t.failed)} <button type="button" class="link" id="reintentar">${esc(t.retry)}</button></p>`;
  document.getElementById('reintentar')?.addEventListener('click', () => { worker?.terminate(); worker = null; runSearch(); });
}

form.addEventListener('submit', (e) => { e.preventDefault(); runSearch(); });

let typing = 0;
nameInput.addEventListener('input', () => {
  clearTimeout(typing);
  if (!readable(nameInput.value)) { if (current || signal.dataset.light !== 'off') reset(); return; }
  if (!chosen.length) return;
  typing = window.setTimeout(runSearch, 350); // answer as the person types, once a class is chosen
});

// ---- a link can carry a search: /#n=Nkual%205&c=42 -------------------------------------------------

function fromUrl(): void {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  const n = (p.get('n') ?? '').slice(0, 100);
  const cs = (p.get('c') ?? '').split(',').map(Number).filter((x) => Number.isInteger(x) && x >= 1 && x <= 45).slice(0, MAX_CLASSES);
  if (cs.length) { chosen = Array.from(new Set(cs)); for (const c of chosen) post({ t: 'warm', cls: c }); }
  drawChips();
  if (n) nameInput.value = n;
  if (readable(n) && chosen.length) runSearch();
}
fromUrl();
addEventListener('hashchange', () => {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (p.get('n') && p.get('n') !== nameInput.value.trim()) { fromUrl(); form.scrollIntoView({ block: 'start' }); }
});
