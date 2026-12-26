/**
 * The HTML of a result. Pure functions that return strings, so the same code draws the
 * live result in the browser and the example that is prerendered into the page at build time.
 * Everything that comes from the visitor or from the registry is escaped.
 */
import { NICE_CLASSES } from '../data/classes';
import type { Lang, Strings } from '../i18n';
import type { Level, Light, Reason } from './engine';
import { explain, type Chunk } from './explain';
import type { Detail } from './match';

export interface HitView {
  cls: number;
  name: string;
  level: Level;
  reason: Reason;
  sound: number;
  look: number;
  /** Common words of the class that were set aside before comparing. */
  weak?: { word: string; count: number }[];
  detail: Detail | null;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);

export const classLabel = (n: number, lang: Lang) => NICE_CLASSES[n - 1]?.[lang] ?? '';

export function formatDate(date: string, t: Strings): string {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(date);
  if (!m) return '';
  const month = t.months[Number(m[2]) - 1] ?? '';
  return m[3] ? `${Number(m[3])} ${month} ${m[1]}` : `${month} ${m[1]}`;
}

export const formatNumber = (n: number, lang: Lang) => n.toLocaleString(lang === 'es' ? 'es-MX' : 'en-US');

function chunks(list: Chunk[]): string {
  let html = '';
  list.forEach((c, i) => {
    if (i > 0) html += c.gap ? '<span class="gap"> </span>' : '<span class="dot" aria-hidden="true">·</span>';
    html += '<span class="syl">';
    for (const p of c.pieces) html += `<span class="l l--${p.state}">${esc(p.text)}</span>`;
    html += '</span>';
  });
  return html;
}

function why(t: Strings, h: HitView, different: number, near: number): string {
  const aside = (h.weak?.length ?? 0) > 0;
  switch (h.reason) {
    case 'same': return aside ? t.whySameRest : t.whySame;
    case 'look': return t.whyLook;
    case 'contains': return aside ? t.whyContainsRest : t.whyContains;
    case 'inside': return aside ? t.whyInsideRest : t.whyInside;
    default: return h.sound >= 0.999 ? (aside ? t.whySoundRest : t.whySoundExact) : t.whySound(different, near);
  }
}

function status(t: Strings, d: Detail | null): string {
  if (!d) return '<span class="fact fact--wait" data-status></span>';
  const parts: string[] = [];
  if (d.reg > 0) {
    parts.push(`<strong>${t.registered}</strong>`);
    if (d.regNo) parts.push(`${t.regNo} ${esc(d.regNo)}`);
    const when = formatDate(d.date, t);
    if (when) parts.push(`${t.since} ${when}`);
  } else {
    parts.push(`<strong>${t.applied}</strong>`);
    if (d.exp) parts.push(`${t.fileNo} ${esc(d.exp)}`);
    const when = formatDate(d.date, t);
    if (when) parts.push(`${t.published} ${when}`);
  }
  const others = d.reg + d.app - 1;
  if (others > 0) parts.push(t.more(others));
  return `<span class="fact" data-status>${parts.join(' · ')}</span>`;
}

const pct = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 100);

/** A bar is shown only for a similarity that was actually measured (0 means the engine stopped counting). */
function meter(label: string, value: number): string {
  if (value <= 0) return '';
  const p = pct(value);
  return `<div class="meter"><span class="meter__label">${label}</span><span class="meter__bar" role="img" aria-label="${label}: ${p}%"><span style="width:${p}%"></span></span><span class="meter__num">${p}%</span></div>`;
}

export function renderHit(t: Strings, lang: Lang, mine: string, h: HitView): string {
  const weak = h.weak ?? [];
  const e = explain(mine, h.name, weak.map((w) => w.word));
  const note = weak.length ? `<p class="hit__note">${weak.map((w) => t.weakNote(esc(w.word.toUpperCase()), formatNumber(w.count, lang), h.cls)).join(' ')}</p>` : '';
  const levelText = h.level === 'high' ? t.levelHigh : h.level === 'medium' ? t.levelMedium : t.levelLow;
  return `<li class="hit hit--${h.level}" data-cls="${h.cls}">
  <div class="hit__head"><span class="tag tag--${h.level}">${levelText}</span><span class="hit__class">${t.classWord} ${h.cls} · ${esc(classLabel(h.cls, lang))}</span></div>
  <div class="pair">
    <div class="pair__row"><span class="pair__who">${t.yours}</span><span class="pair__name">${chunks(e.mine)}</span></div>
    <div class="pair__row"><span class="pair__who">${t.theirs}</span><span class="pair__name">${chunks(e.theirs)}</span></div>
  </div>
  <p class="hit__why">${why(t, h, e.different, e.near)}</p>${note}
  <div class="hit__foot">
    ${h.reason === 'contains' || h.reason === 'inside' || (h.sound <= 0 && h.look <= 0) ? '' : `<div class="meters">${meter(t.byEar, h.sound)}${meter(t.byEye, h.look)}</div>`}
    ${status(t, h.detail)}
  </div>
</li>`;
}

export function renderStatus(t: Strings, d: Detail | null): string {
  return status(t, d);
}

export function renderLegend(t: Strings): string {
  return `<p class="legend" aria-hidden="true"><span class="l l--same">ab</span> ${t.legendSame}<span class="l l--near">ab</span> ${t.legendNear}<span class="l l--diff">ab</span> ${t.legendDiff}</p>`;
}

export interface VerdictView {
  light: Light;
  /** Hits in the visitor's own classes, closest first. */
  own: HitView[];
  /** Very close hits in related classes. */
  related: HitView[];
  /** How many marks are very close and somewhat close in all, when more exist than the ones listed. */
  high?: number;
  medium?: number;
}

export function verdictText(t: Strings, v: VerdictView): { word: string; title: string; text: string } {
  const high = v.high ?? v.own.filter((h) => h.level === 'high').length;
  const medium = v.medium ?? v.own.filter((h) => h.level === 'medium').length;
  if (v.light === 'red') return { word: t.red, title: t.redTitle(high), text: t.redText };
  if (v.light === 'amber') return { word: t.amber, title: medium > 0 ? t.amberTitleOwn(medium) : t.amberTitleRelated, text: t.amberText };
  return { word: t.green, title: t.greenTitle, text: t.greenText };
}

const FIRST = 6;

/** The list of hits under the verdict: the close ones, then the related classes, then the distant ones. */
export function renderHits(t: Strings, lang: Lang, mine: string, v: VerdictView): string {
  const close = v.own.filter((h) => h.level !== 'low');
  const far = v.own.filter((h) => h.level === 'low');
  let html = '';
  if (close.length) {
    html += renderLegend(t);
    html += `<ol class="hits">${close.slice(0, FIRST).map((h) => renderHit(t, lang, mine, h)).join('')}</ol>`;
    if (close.length > FIRST) {
      html += `<details class="more"><summary>${t.showMore(close.length - FIRST)}</summary><ol class="hits">${close.slice(FIRST).map((h) => renderHit(t, lang, mine, h)).join('')}</ol></details>`;
    }
  }
  html += '<div data-related>' + renderRelated(t, lang, mine, v.related, close.length === 0) + '</div>';
  if (far.length) {
    html += `<details class="more more--far"><summary>${t.farTitle(far.length)}</summary><ol class="hits">${far.slice(0, 12).map((h) => renderHit(t, lang, mine, h)).join('')}</ol></details>`;
  }
  return html;
}

export function renderRelated(t: Strings, lang: Lang, mine: string, related: HitView[], withLegend: boolean): string {
  if (!related.length) return '';
  return `<section class="related"><h2>${t.relatedTitle}</h2><p>${t.relatedText}</p>${withLegend ? renderLegend(t) : ''}<ol class="hits">${related.slice(0, 6).map((h) => renderHit(t, lang, mine, h)).join('')}</ol></section>`;
}

export function renderBlind(t: Strings): string {
  return `<aside class="blind"><h2>${t.blindTitle}</h2><ul>${t.blind.map((b) => `<li>${b}</li>`).join('')}</ul><p class="disclaimer">${t.disclaimer}</p></aside>`;
}
