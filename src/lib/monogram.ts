/**
 * Short label for a text tile (projects without an official logo).
 * Multi-word or camel-case names give initials ("Find_Orb" → "FO", "PyTransit" → "PT");
 * short single words stay whole ("ERFA", "emcee"); longer ones give two letters ("CFITSIO" → "CF").
 */
/**
 * Stable hue (0–359) for a generated tile, from the project name (FNV-1a hash), so a
 * project keeps its color across builds and pages.
 */
export function tileHue(name: string): number {
  let h = 0x811c9dc5;
  for (const ch of name.toLowerCase()) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % 360;
}

export function monogram(name: string): string {
  // Drop parenthesized asides ("寿星天文历（sxwnl）") and anything after a slash.
  const head = name.split('/')[0].replace(/[(（][^)）]*[)）]/g, '').trim() || name.trim();
  // Han names: the first two characters ("寿星").
  if (/^\p{Script=Han}/u.test(head)) return [...head].slice(0, 2).join('');
  const words = head
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[\s._-]+/)
    .filter((w) => /[A-Za-z0-9]/.test(w));
  if (words.length > 1) return words.slice(0, 3).map((w) => w[0].toUpperCase()).join('');
  const word = words[0] ?? head;
  if (word.length <= 5) return word;
  return word[0].toUpperCase() + word[1];
}
