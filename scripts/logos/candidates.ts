/**
 * Logo candidate finder (curation aid, not part of the build).
 *
 * For each project it scans the homepage HTML, the GitHub README, and GitHub repo metadata
 * (Organization avatar and custom OpenGraph social preview) for images that look like
 * a logo (file name / alt / class mentions "logo", apple-touch-icon, large icons, og:image),
 * downloads them to scripts/out/logos/<slug>/, and writes a contact sheet
 * scripts/out/logos/index.html for a curator to pick from. Picks go into data/logos.yaml,
 * then `npm run logos` downloads them into public/logos/.
 *
 *   npx tsx scripts/logos/candidates.ts [--missing] [slug…]
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { githubToken } from '../seed/lib.ts';

const OUT = 'scripts/out/logos';
const UA = { 'User-Agent': 'astrolandscape-logo-finder (+https://landscape.huxulm.dev)' };
const MAX_PER_PROJECT = 10;

type Candidate = { url: string; why: string };

const attr = (tag: string, name: string) =>
  new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)?.slice(2).find((x) => x !== undefined) ?? '';

function fromHtml(html: string, base: string): Candidate[] {
  const out: Candidate[] = [];
  const abs = (u: string) => {
    try {
      return new URL(u.replace(/&amp;/g, '&'), base).href;
    } catch {
      return null;
    }
  };
  for (const [tag] of html.matchAll(/<img\b[^>]*>/gi)) {
    const src = attr(tag, 'src') || attr(tag, 'data-src');
    const hay = `${src} ${attr(tag, 'alt')} ${attr(tag, 'class')} ${attr(tag, 'id')}`.toLowerCase();
    if (src && /logo|brand|banner|icon/.test(hay) && !/badge|shields\.io|travis|codecov|readthedocs\.org\/projects|zenodo|pypi|conda|github\.com\/.*\/workflows|sponsor|numfocus|powered|funding/i.test(hay)) {
      const u = abs(src);
      if (u) out.push({ url: u, why: 'img' });
    }
  }
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attr(tag, 'rel').toLowerCase();
    if (/apple-touch-icon|icon/.test(rel)) {
      const u = abs(attr(tag, 'href'));
      if (u) out.push({ url: u, why: rel.includes('apple') ? 'apple-touch-icon' : `icon ${attr(tag, 'sizes')}` });
    }
  }
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (/og:image|twitter:image/i.test(attr(tag, 'property') + attr(tag, 'name'))) {
      const u = abs(attr(tag, 'content'));
      if (u) out.push({ url: u, why: 'og:image' });
    }
  }
  return out;
}

async function getText(url: string, headers: Record<string, string> = {}) {
  try {
    const r = await fetch(url, { headers: { ...UA, ...headers }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    return r.ok ? { text: await r.text(), url: r.url } : null;
  } catch {
    return null;
  }
}

async function readme(repo: string, token: string) {
  const m = /github\.com\/([^/]+\/[^/#?]+)/.exec(repo);
  if (!m) return null;
  const gh = m[1].replace(/\.git$/, '');
  const r = await getText(`https://api.github.com/repos/${gh}/readme`, {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github.html+json',
  });
  return r ? { text: r.text, url: `https://github.com/${gh}/blob/HEAD/` } : null;
}

/** GitHub Organization avatar (never personal User avatars) and custom repo social preview. */
async function githubMeta(repo: string, token: string): Promise<Candidate[]> {
  const m = /github\.com\/([^/]+)\/([^/#?]+)/.exec(repo);
  if (!m) return [];
  const owner = m[1];
  const name = m[2].replace(/\.git$/, '');
  try {
    const r = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { ...UA, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){usesCustomOpenGraphImage openGraphImageUrl owner{__typename avatarUrl(size:256)}}}`,
        variables: { owner, name },
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) return [];
    const repoData = ((await r.json()) as any)?.data?.repository;
    if (!repoData) return [];
    const out: Candidate[] = [];
    if (repoData.owner?.__typename === 'Organization' && repoData.owner.avatarUrl) {
      out.push({ url: repoData.owner.avatarUrl, why: 'github org-avatar' });
    }
    if (repoData.usesCustomOpenGraphImage && repoData.openGraphImageUrl) {
      out.push({ url: repoData.openGraphImageUrl, why: 'github og:image' });
    }
    return out;
  } catch {
    return [];
  }
}

const EXT: Record<string, string> = {
  'image/svg+xml': 'svg',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
};

async function download(url: string, dir: string, i: number) {
  try {
    // GitHub README image links point at the HTML blob page; ask for the raw file.
    const raw = url.replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\//, 'https://raw.githubusercontent.com/$1/');
    const r = await fetch(raw, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const type = (r.headers.get('content-type') ?? '').split(';')[0].trim();
    const ext = EXT[type] ?? (/\.svg(\?|$)/i.test(raw) ? 'svg' : null);
    if (!ext) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 200) return null;
    const file = `${String(i).padStart(2, '0')}.${ext}`;
    writeFileSync(join(dir, file), buf);
    return { file, bytes: buf.length };
  } catch {
    return null;
  }
}

const args = process.argv.slice(2);
const missingOnly = args.includes('--missing');
const only = args.filter((a) => a !== '--missing');
const existingLogos: Record<string, string> = missingOnly ? (parse(readFileSync('data/logos.yaml', 'utf8')) ?? {}) : {};
const token = githubToken();
const projects = readdirSync('data/projects')
  .filter((f) => f.endsWith('.yaml'))
  .map((f) => ({ slug: f.replace(/\.yaml$/, ''), ...parse(readFileSync(join('data/projects', f), 'utf8')) }))
  .filter((p) => (!only.length || only.includes(p.slug)) && (!missingOnly || !existingLogos[p.slug]));

if (!only.length && !missingOnly) rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const sheet: string[] = [];
let done = 0;
await Promise.all(
  Array.from({ length: 6 }, async (_, w) => {
    for (let k = w; k < projects.length; k += 6) {
      const p = projects[k];
      const dir = join(OUT, p.slug);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      const [ghCands, homePg, readmePg] = await Promise.all([
        p.repo ? githubMeta(p.repo, token) : Promise.resolve([]),
        p.homepage ? getText(p.homepage) : null,
        p.repo ? readme(p.repo, token) : null,
      ]);
      const pages = [homePg, readmePg];
      const seen = new Set<string>();
      const cands = [
        ...ghCands,
        ...pages.flatMap((pg, j) => (pg ? fromHtml(pg.text, pg.url).map((c) => ({ ...c, why: `${j ? 'readme' : 'site'} ${c.why}` })) : [])),
      ]
        .filter((c) => !seen.has(c.url) && seen.add(c.url))
        .slice(0, MAX_PER_PROJECT);
      const got: string[] = [];
      for (const [i, c] of cands.entries()) {
        const d = await download(c.url, dir, i);
        if (d) got.push(`<figure><img src="${p.slug}/${d.file}"><figcaption>${i} · ${c.why}</figcaption></figure>`);
      }
      writeFileSync(join(dir, 'candidates.json'), JSON.stringify(cands, null, 2));
      sheet[k] = `<section><h2>${p.slug}</h2>${got.join('') || '<p>none</p>'}</section>`;
      process.stdout.write(`\r  ${++done}/${projects.length}`);
    }
  }),
);

writeFileSync(
  join(OUT, 'index.html'),
  `<!doctype html><meta charset="utf-8"><style>
body{font:12px system-ui;margin:8px;background:#fff}
section{display:flex;gap:6px;align-items:center;border-top:1px solid #ccc;padding:3px 0}
h2{font-size:12px;width:150px;flex:none;margin:0}
figure{margin:0;text-align:center;background:repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/10px 10px}
img{display:block;width:72px;height:72px;object-fit:contain}
figcaption{font-size:9px;width:72px;overflow:hidden;white-space:nowrap}
</style>${sheet.join('\n')}`,
);
console.log(`\ncontact sheet: ${OUT}/index.html`);
