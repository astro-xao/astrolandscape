/**
 * Full project name for a generated map tile (no logo): at most two lines, broken at natural
 * points (space, - _ / and camel case), the font size picked from the name's length between
 * `max` and `min` px. A third line is used only when two can't reach `min`; names that still
 * don't fit end in an ellipsis.
 *
 * Widths come from a table of the UI font's glyph widths (no kerning), computed at build time,
 * so the map needs no script and never reflows; CSS ellipsis on each line is the safety net
 * for the estimate's pixel or so of error. Browser-safe.
 */

export interface TileName {
  lines: string[];
  /** font size in px, one decimal */
  fs: number;
}

const HAN = /[\p{Script=Han}　-〿＀-￯]/u;

/** Advance widths of printable ASCII (32–126) in Barlow Semi Condensed 600, hundredths of an em (measured in Chromium). */
const ASCII = [20, 30, 32, 64, 50, 80, 64, 15, 30, 30, 38, 47, 23, 36, 24, 42, 51, 31, 49, 48, 52, 48, 48, 44, 48, 48, 30, 27, 47, 47, 47, 46, 79, 55, 54, 53, 55, 51, 49, 54, 56, 24, 51, 55, 49, 63, 59, 54, 53, 52, 54, 51, 52, 56, 54, 77, 54, 53, 48, 37, 42, 37, 44, 46, 21, 48, 50, 48, 50, 48, 33, 49, 49, 24, 23, 48, 22, 75, 49, 49, 50, 50, 34, 45, 33, 49, 46, 68, 47, 45, 41, 33, 18, 33, 50];

function charWidth(ch: string): number {
  const c = ch.codePointAt(0)!;
  if (c >= 32 && c < 127) return ASCII[c - 32] / 100;
  if (ch === '…') return 0.76;
  if (HAN.test(ch)) return 1;
  return 0.5; // other Latin letters (ō, é)
}

/** Estimated width of `s` in em. */
export function textWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch);
  return w;
}

/** The name as a tile shows it: parenthesized asides ("寿星天文历 (sxwnl)") dropped. */
export function displayName(name: string): string {
  return name.replace(/\s*[(（][^)）]*[)）]/g, '').trim() || name.trim();
}

/** String indices where a line may break: after a space, - _ / ; before a camel-case capital; between Han characters. */
function breakPoints(s: string): number[] {
  const chars = [...s];
  const out: number[] = [];
  let i = 0;
  for (let k = 0; k < chars.length - 1; k++) {
    i += chars[k].length;
    const a = chars[k];
    const b = chars[k + 1];
    if (/[\s\-_/]/.test(a) && !/[\s\-_/]/.test(b)) out.push(i);
    else if (/[a-z]/.test(a) && /[A-Z]/.test(b)) out.push(i);
    else if (HAN.test(a) && HAN.test(b)) out.push(i);
  }
  return out;
}

/** Every way to cut `s` into at most `k` lines at the given break points. */
function partitions(s: string, breaks: number[], k: number): string[][] {
  const out: string[][] = [[s]];
  const walk = (from: number, start: number, acc: string[]) => {
    for (let j = from; j < breaks.length; j++) {
      const head = s.slice(start, breaks[j]).trim();
      const rest = s.slice(breaks[j]).trim();
      out.push([...acc, head, rest]);
      if (acc.length + 2 < k) walk(j + 1, breaks[j], [...acc, head]);
    }
  };
  walk(0, 0, []);
  return out;
}

/** Cut `s` so it fits `em` wide, ending in an ellipsis. */
function clip(s: string, em: number): string {
  if (textWidth(s) <= em) return s;
  const chars = [...s];
  while (chars.length > 1 && textWidth(chars.join('').trimEnd() + '…') > em) chars.pop();
  return chars.join('').trimEnd() + '…';
}

const round = (n: number) => Math.floor(n * 10) / 10;
const widest = (lines: string[]) => Math.max(...lines.map(textWidth));

export function fitName(name: string, { width = 55, max = 15, min = 10 } = {}): TileName {
  const s = displayName(name);
  const options = partitions(s, breakPoints(s), 3);
  // For each line count, the split whose widest line is narrowest.
  const best = new Map<number, { lines: string[]; fs: number }>();
  for (const lines of options) {
    const fs = Math.min(max, width / widest(lines));
    const cur = best.get(lines.length);
    if (!cur || fs > cur.fs) best.set(lines.length, { lines, fs });
  }
  // One line, or two when that buys a clearly bigger size (15%); three only as a last resort.
  const [one, two, three] = [1, 2, 3].map((n) => best.get(n));
  let pick = one!.fs >= min ? one! : null;
  if (two && two.fs >= min && (!pick || two.fs > pick.fs * 1.15)) pick = two;
  if (!pick && three && three.fs >= min) pick = three;
  if (pick) return { lines: pick.lines, fs: round(pick.fs) };

  // Too long even at the minimum: the split that overflows least, overflowing lines clipped.
  const em = width / min;
  const over = (lines: string[]) => lines.reduce((t, l) => t + Math.max(0, textWidth(l) - em), 0);
  const least = options.reduce((a, b) => (over(b) < over(a) || (over(b) === over(a) && b.length < a.length) ? b : a));
  return { lines: least.map((l) => clip(l, em)), fs: min };
}
