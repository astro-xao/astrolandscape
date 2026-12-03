/**
 * Download the logos listed in data/logos.yaml into public/logos/.
 *   - SVG is kept as vector, with <script>, event handlers and external references stripped.
 *   - Raster images are trimmed of empty margins, fit into 192×192 and saved as WebP.
 * Stale files (no longer in the manifest) are removed.
 *
 *   npm run logos [-- slug…]
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { parse } from 'yaml';

const OUT = 'public/logos';
const SIZE = 192;
const UA = { 'User-Agent': 'astrolandscape-logo-fetch (+https://landscape.huxulm.dev)' };

const manifest: Record<string, string> = parse(readFileSync('data/logos.yaml', 'utf8')) ?? {};
const only = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });

// Drop files whose slug left the manifest.
for (const f of readdirSync(OUT)) {
  if (!manifest[f.replace(/\.(svg|webp)$/, '')]) rmSync(join(OUT, f));
}

function cleanSvg(svg: string) {
  return svg
    .replace(/<\?xml[^>]*>/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\s(xlink:)?href\s*=\s*("https?:[^"]*"|'https?:[^']*')/gi, '')
    .trim();
}

const failed: string[] = [];
for (const [slug, url] of Object.entries(manifest)) {
  if (only.length && !only.includes(slug)) continue;
  try {
    const r = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    const type = r.headers.get('content-type') ?? '';
    for (const ext of ['svg', 'webp']) rmSync(join(OUT, `${slug}.${ext}`), { force: true });
    if (type.includes('svg') || /\.svg(\?|$)/i.test(url)) {
      writeFileSync(join(OUT, `${slug}.svg`), cleanSvg(buf.toString('utf8')));
    } else {
      // GIF/PNG/JPEG/WebP → trimmed, square-bounded WebP with transparency kept.
      const img = await sharp(buf, { animated: false })
        .trim({ threshold: 1 })
        .resize(SIZE, SIZE, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 90 })
        .toBuffer();
      writeFileSync(join(OUT, `${slug}.webp`), img);
    }
    process.stdout.write(`\r  ${slug.padEnd(28)}`);
  } catch (e) {
    failed.push(`${slug}: ${(e as Error).message}`);
  }
}
console.log(`\nlogos: ${readdirSync(OUT).length} files in ${OUT}`);
if (failed.length) {
  console.error(`failed:\n  ${failed.join('\n  ')}`);
  process.exitCode = 1;
}
