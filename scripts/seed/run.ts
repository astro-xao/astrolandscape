/**
 * Candidate seeding: collect → merge → enrich → filter → rank.
 *   npm run seed            → scripts/out/candidates.json (all, with exclusion reasons)
 *                              scripts/out/shortlist.json  (top N for curation)
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { parse } from 'yaml';
import { enrichGithub, type RepoInfo } from './enrich.ts';
import { githubSlug, OUT_DIR, repoKey, type Hit } from './lib.ts';
import { fromAscl } from './sources/ascl.ts';
import { fromAstropy } from './sources/astropy.ts';
import { fromAwesome } from './sources/awesome.ts';
import { fromGithubTopics } from './sources/github-topics.ts';
import { fromManual } from './sources/manual.ts';

const SHORTLIST_SIZE = Number(process.env.SHORTLIST_SIZE ?? 300);
const YEAR = 365 * 24 * 3600_000;

export interface Candidate {
  key: string;
  url: string;
  name: string;
  description: string | null;
  homepage: string | null;
  sources: string[];
  ascl: string | null;
  closed: boolean;
  available: boolean;
  github: RepoInfo | null;
  included: boolean; // already in data/projects
  excluded: string | null;
  rank: number;
  flags: string[]; // curator hints, e.g. "generic?"
}

const ASTRO_RE =
  /astro|telescope|star|stellar|galax|galac|cosmo|planet|celestial|\bsky\b|fits|ephemer|orbit|solar|lunar|exoplanet|observator|photometr|spectro|radio|pulsar|supernova|asteroid|comet|nebula|ascom|indi\b/i;
// Matched against name + description only: topics like "awesome" are common tags on real libraries.
const TUTORIAL_RE =
  /tutorial|\bcourse\b|homework|assignment|lecture|workshop|summer.?school|bootcamp|\bclass\b|cheat.?sheet|handbook/i;
// "telescope" is also a Neovim fuzzy finder; its plugins flood the topic search.
const EDITOR_RE = /neovim|\bnvim\b|\bvim\b|\.nvim/i;
// ASCL and awesome lists also index general-purpose tools (keras, jax, faiss…). Above this
// star count, a repo with no astronomy wording anywhere is treated as general-purpose.
const GENERAL_PURPOSE_STARS = 2000;

/** Family of a source, so 3 topic hits don't count as 3 independent endorsements. */
const family = (s: string) => s.split(':')[0];

function merge(hits: Hit[]): Map<string, Candidate> {
  const map = new Map<string, Candidate>();
  for (const h of hits) {
    const key = repoKey(h.url);
    if (!key) continue;
    const c =
      map.get(key) ??
      ({
        key,
        url: h.url,
        name: h.name ?? key.split('/').pop()!,
        description: null,
        homepage: null,
        sources: [],
        ascl: null,
        closed: false,
        available: false,
        github: null,
        included: false,
        excluded: null,
        rank: 0,
        flags: [],
      } satisfies Candidate);
    if (!c.sources.includes(h.source)) c.sources.push(h.source);
    // Prefer curated names (manual > astropy > ascl) over repo slugs.
    if (h.name && (h.source === 'manual' || h.source === 'astropy' || (h.source === 'ascl' && !c.sources.includes('astropy')))) c.name = h.name;
    c.description ??= h.description ?? null;
    c.homepage ??= h.homepage ?? null;
    c.ascl ??= h.ascl ?? null;
    c.closed ||= !!h.closed;
    c.available ||= !!h.available;
    map.set(key, c);
  }
  return map;
}

function existingKeys(): Set<string> {
  const keys = new Set<string>();
  for (const f of readdirSync('data/projects').filter((f) => f.endsWith('.yaml'))) {
    const p = parse(readFileSync(`data/projects/${f}`, 'utf8'));
    for (const u of [p.repo, p.homepage]) {
      const k = u && repoKey(u);
      if (k) keys.add(k);
    }
  }
  return keys;
}

function exclusion(c: Candidate, now: number): string | null {
  const g = c.github;
  if (c.key.startsWith('github:') && !g) return 'repo-not-found'; // applies to manual entries too: catches typos
  if (c.sources.includes('manual') || !g) return null;
  if (g.isFork) return 'fork';
  if (g.isArchived) return 'archived';
  if (now - Date.parse(g.pushedAt) > 3 * YEAR && g.stars < 300) return 'stale';
  const prose = [c.name, g.nameWithOwner, g.description ?? '', c.description ?? ''].join(' ');
  const text = `${prose} ${g.topics.join(' ')}`;
  if (TUTORIAL_RE.test(prose) || /awesome/i.test(g.nameWithOwner)) return 'tutorial-or-list';
  if (EDITOR_RE.test(text)) return 'off-topic';
  const astro = ASTRO_RE.test(text);
  const curated = c.sources.some((s) => ['ascl', 'astropy', 'awesome'].includes(family(s)));
  if (!curated && !astro) return 'off-topic';
  if (!astro && !c.sources.includes('astropy') && g.stars >= GENERAL_PURPOSE_STARS) return 'general-purpose';
  return null;
}

/**
 * Hints for the curator, never exclusions. ASCL also indexes many general libraries,
 * but auto-excluding "ASCL-only, no astronomy wording" would also drop astronomy-origin
 * tools such as dynesty, healpy and GWpy, whose descriptions lack astro keywords.
 */
function flags(c: Candidate): string[] {
  const g = c.github;
  if (!g || c.sources.some((s) => s !== 'ascl')) return [];
  const text = [c.name, g.nameWithOwner, g.description ?? '', c.description ?? '', g.topics.join(' ')].join(' ');
  return ASTRO_RE.test(text) ? [] : ['generic?'];
}

function rank(c: Candidate, now: number): number {
  if (c.sources.includes('manual')) return 100;
  const g = c.github;
  const stars = g?.stars ?? 0;
  const age = g ? now - Date.parse(g.pushedAt) : Infinity;
  const families = new Set(c.sources.map(family)).size;
  return (
    2 * Math.log10(stars + 1) +
    (age < YEAR ? 1.5 : age < 2 * YEAR ? 0.75 : 0) +
    0.75 * (families - 1) +
    (c.ascl ? 0.5 : 0) +
    (c.sources.includes('astropy') ? 1 : 0)
  );
}

async function main() {
  const now = Date.now();
  const sources: Array<[string, () => Promise<Hit[]> | Hit[]]> = [
    ['ascl', fromAscl],
    ['astropy', fromAstropy],
    ['github topics', fromGithubTopics],
    ['awesome lists', fromAwesome],
    ['manual', fromManual],
  ];
  const hits: Hit[] = [];
  for (const [label, fn] of sources) {
    const h = await fn();
    console.log(`source ${label.padEnd(14)} ${h.length} hits`);
    hits.push(...h);
  }

  const merged = merge(hits);
  console.log(`merged unique         ${merged.size}`);

  const slugs = [...merged.keys()].map(githubSlug).filter((s): s is string => !!s);
  const info = await enrichGithub(slugs);

  // Renamed repos can resolve to the same nameWithOwner: fold them together.
  const byCanonical = new Map<string, Candidate>();
  const included = existingKeys();
  for (const c of merged.values()) {
    const slug = githubSlug(c.key);
    c.github = slug ? (info.get(slug) ?? null) : null;
    if (c.github) {
      c.key = `github:${c.github.nameWithOwner.toLowerCase()}`;
      c.url = c.github.url;
      c.homepage ??= c.github.homepageUrl;
      c.description ??= c.github.description;
    }
    const prev = byCanonical.get(c.key);
    if (prev) {
      for (const s of c.sources) if (!prev.sources.includes(s)) prev.sources.push(s);
      prev.ascl ??= c.ascl;
      continue;
    }
    byCanonical.set(c.key, c);
  }

  const all = [...byCanonical.values()];
  for (const c of all) {
    c.included = included.has(c.key) || (c.homepage ? included.has(repoKey(c.homepage) ?? '') : false);
    c.excluded = exclusion(c, now);
    c.rank = Math.round(rank(c, now) * 100) / 100;
    c.flags = flags(c);
  }
  all.sort((a, b) => b.rank - a.rank);

  const kept = all.filter((c) => !c.excluded);
  const shortlist = kept.slice(0, SHORTLIST_SIZE);

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(`${OUT_DIR}/candidates.json`, JSON.stringify(all, null, 1));
  writeFileSync(`${OUT_DIR}/shortlist.json`, JSON.stringify(shortlist, null, 1));

  const count = <T>(xs: T[], f: (x: T) => string) =>
    Object.entries(xs.reduce<Record<string, number>>((m, x) => ((m[f(x)] = (m[f(x)] ?? 0) + 1), m), {}))
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}=${v}`)
      .join(' ');

  console.log(`after canonical merge ${all.length}`);
  console.log(`excluded              ${count(all.filter((c) => c.excluded), (c) => c.excluded!)}`);
  console.log(`kept                  ${kept.length}`);
  console.log(`shortlist             ${shortlist.length} (already included: ${shortlist.filter((c) => c.included).length})`);
  console.log(`shortlist languages   ${count(shortlist, (c) => c.github?.language ?? (c.closed ? 'closed' : 'n/a'))}`);
  console.log(`shortlist cutoff rank ${shortlist.at(-1)?.rank} (stars ${shortlist.at(-1)?.github?.stars ?? '-'})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
