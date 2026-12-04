/**
 * HTML for a project's logo plate: the official logo, or a generated tile (a tint from the
 * name, the same celestial-sphere engraving on every tile, and the monogram). Shared by
 * ProjectLogo.astro (build time) and the site search dialog (browser), so both render the
 * same markup; the styles live in global.css under `.plate`. Browser-safe.
 */
import { monogram, tileHue } from './monogram';
import { fitName } from './tilename';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const SPHERE =
  '<svg viewBox="0 0 48 48" aria-hidden="true">' +
  // sphere limb, equator and one meridian, seen from the lower-right corner
  '<circle cx="48" cy="48" r="19"/><ellipse cx="48" cy="48" rx="19" ry="6"/><ellipse cx="48" cy="48" rx="7.5" ry="19"/>' +
  '<circle cx="48" cy="48" r="27" class="orbit"/>' +
  // a four-point star in the open sky
  '<path class="star" d="M8.5 4 L9.4 7.6 L13 8.5 L9.4 9.4 L8.5 13 L7.6 9.4 L4 8.5 L7.6 7.6 Z"/>' +
  '</svg>';

/**
 * `full`: a generated tile shows the whole name (up to two lines, sized to fit) instead of the
 * monogram. The landscape map uses it, where the plate fills the tile and no caption follows.
 */
export function plateHtml(name: string, logo: string | null, size = 48, full = false): string {
  if (logo) {
    return `<span class="plate" style="--s:${size}px" aria-hidden="true"><img src="${esc(logo)}" alt="" loading="lazy" decoding="async" width="${size}" height="${size}"></span>`;
  }
  if (full) {
    const { lines, fs } = fitName(name, { width: size - 11 });
    return (
      `<span class="plate gen full" style="--s:${size}px;--fs:${fs}px;--h:${tileHue(name)}" aria-hidden="true">` +
      `${SPHERE}<span class="mono">${lines.map((l) => `<span>${esc(l)}</span>`).join('')}</span></span>`
    );
  }
  const mono = monogram(name);
  const fs = mono.length <= 2 ? 0.42 : mono.length <= 3 ? 0.34 : 0.26;
  return (
    `<span class="plate gen" style="--s:${size}px;--fs:${(size * fs).toFixed(1)}px;--h:${tileHue(name)}" aria-hidden="true">` +
    `${SPHERE}<span class="mono">${esc(mono)}</span></span>`
  );
}
