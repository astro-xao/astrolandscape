/**
 * Search and filtering over the AstroLandscape catalogue. Shared by the CLI/MCP server and
 * the website's explorer, so both rank results the same way. Browser-safe: no Node imports.
 */
import MiniSearch, { type Options, type SearchOptions } from 'minisearch';

export type Lang = 'en' | 'zh';
export type Localized = { en: string; zh: string };

/** One entry of https://landscape.huxulm.dev/api/projects.json (see ProjectView in the site). */
export interface Project {
  slug: string;
  name: string;
  category: string;
  subcategory: string;
  source: 'open' | 'available' | 'closed';
  repo: string | null;
  homepage: string | null;
  logo: string | null;
  license: string;
  languages: string[];
  platforms: string[];
  standards: string[];
  ascl: string | null;
  audience: string[];
  wavelength: string[];
  description: Localized;
  archived: boolean;
  replaces?: string[];
  bindings?: string[];
  maturity?: 'prototype' | 'beta' | 'production' | null;
  health: number | null;
  dimensions: Partial<Record<'activity' | 'community' | 'adoption' | 'sustainability' | 'academic', number>>;
  flags: Array<'stale' | 'archived'>;
  metrics: {
    stars: number;
    forks: number;
    commits90: number;
    contributors: number | null;
    lastReleaseAt: string | null;
    pushedAt: string;
    issueResponseDays: number | null;
    prMergeRate: number | null;
    fetchedAt: string;
  } | null;
}

export interface Category {
  id: string;
  name: Localized;
  short: Localized;
  description: Localized;
  subcategories: Array<{ id: string; name: Localized }>;
}

/**
 * Tokenizer: lowercase words (keeping `c++`, `c#`, `.net`), plus one token per Han character,
 * since Chinese has no spaces and queries like 导星 must match inside 自动导星软件.
 */
export const tokenize = (text: string): string[] =>
  text.toLowerCase().match(/[\p{Script=Han}]|[\p{L}\p{N}+#.]+/gu)?.map((t) => t.replace(/^\.+|\.+$/g, '') || t) ?? [];

export const SEARCH_FIELDS = ['name', 'description', 'extra'] as const;

/**
 * Words that describe every entry ("a python library/tool for …") and only make AND queries
 * miss. Dropped from queries, not from the index.
 */
const QUERY_STOPWORDS = new Set(
  (
    'a an and the of for to in on with by or is are be that which what best good recommend need want find looking ' +
    'library libraries lib package packages tool tools toolkit software program programs code app application'
  ).split(' '),
);
/** Chinese filler, removed from the raw text before tokenizing (Han text is split per character). */
const ZH_FILLER = /软件|工具|程序|代码库|库|推荐|有哪些|什么|哪个|的/g;

export const SEARCH_OPTIONS: SearchOptions = {
  boost: { name: 3, extra: 1.5 },
  prefix: true,
  fuzzy: 0.2,
  combineWith: 'AND',
};

/**
 * Query text without stopwords. (Dropping them in MiniSearch's processTerm doesn't work for
 * AND queries: the dropped term still counts as an empty match and empties the result.)
 * A query made only of stopwords is kept as is.
 */
export function cleanQuery(q: string): string {
  // Single Latin letters ("n" from "n-body") prefix-match almost everything; drop them too.
  const kept = tokenize(q.replace(ZH_FILLER, ' ')).filter((t) => !QUERY_STOPWORDS.has(t) && !/^[a-z0-9]$/.test(t));
  return kept.length ? kept.join(' ') : q.trim();
}

/**
 * Ranked ids for a query: projects matching every term first, then (when there are fewer
 * than `minAll` of those) projects matching some terms, so natural-language queries don't
 * dead-end. The site passes 1 (partial matches only when nothing matches fully), because a
 * filter UI should stay precise; the CLI/MCP use 3.
 * Scores are normalized per tier, so callers can add their own small tie-breakers.
 */
export function runQuery(index: MiniSearch<SearchDoc>, q: string, minAll = 3): Array<{ id: string; score: number }> {
  const text = cleanQuery(q);
  if (!text) return [];
  const all = index.search(text);
  const some = all.length < minAll ? index.search(text, { combineWith: 'OR' }).filter((r) => !all.some((a) => a.id === r.id)) : [];
  const tier = (rs: typeof all, base: number) => {
    const top = rs[0]?.score ?? 1;
    return rs.map((r) => ({ id: r.id as string, score: base + r.score / top }));
  };
  return [...tier(all, 10), ...tier(some, 0)];
}

/** A document for the index: what a query is matched against. */
export interface SearchDoc {
  id: string;
  name: string;
  description: string;
  extra: string;
}

export function createIndex<T extends SearchDoc>(docs: T[]) {
  const options: Options<T> = { fields: [...SEARCH_FIELDS], storeFields: [], searchOptions: SEARCH_OPTIONS, tokenize };
  const index = new MiniSearch<T>(options);
  index.addAll(docs);
  return index;
}

/**
 * Index document for a project. Both languages' descriptions go in, so English and Chinese
 * queries both work whatever the output language. Category/subcategory names are included
 * so "plate solving" or "星图解析" find the right group.
 */
export function toDoc(p: Project, categories: Category[]): SearchDoc {
  const cat = categories.find((c) => c.id === p.category);
  const sub = cat?.subcategories.find((s) => s.id === p.subcategory);
  return {
    id: p.slug,
    name: p.name,
    description: `${p.description.en} ${p.description.zh}`,
    extra: [
      ...p.languages,
      ...p.standards,
      ...p.platforms,
      p.license,
      p.slug.replace(/-/g, ' '),
      cat?.name.en,
      cat?.name.zh,
      sub?.name.en,
      sub?.name.zh,
    ]
      .filter(Boolean)
      .join(' '),
  };
}

export interface Filters {
  /** category id, or "category/subcategory" */
  category?: string;
  /** programming language, case-insensitive */
  language?: string;
  minHealth?: number;
  source?: Project['source'][];
  audience?: string[];
  wavelength?: string[];
}

const anyOf = (have: string[], want?: string[]) => !want?.length || have.some((x) => want.includes(x));

export function matches(p: Project, f: Filters): boolean {
  if (f.category) {
    const [c, s] = f.category.split('/');
    if (p.category !== c || (s && p.subcategory !== s)) return false;
  }
  if (f.language && !p.languages.some((l) => l.toLowerCase() === f.language!.toLowerCase())) return false;
  if (f.minHealth && (p.health ?? -1) < f.minHealth) return false;
  if (f.source?.length && !f.source.includes(p.source)) return false;
  return anyOf(p.audience, f.audience) && anyOf(p.wavelength, f.wavelength);
}

/** Healthiest first; unscored after scored; then by name. */
export const byHealth = (a: Project, b: Project) => (b.health ?? -1) - (a.health ?? -1) || a.name.localeCompare(b.name);

export interface Hit {
  project: Project;
  /** search relevance, or null when there was no query */
  score: number | null;
}

/**
 * Query + filters → ranked projects. With a query, results are ordered by relevance with a
 * small health bonus, so a maintained project wins a near-tie against an abandoned one.
 * Without a query, the filtered set is ordered by health.
 */
export function searchProjects(projects: Project[], categories: Category[], query: string, filters: Filters = {}): Hit[] {
  const pool = projects.filter((p) => matches(p, filters));
  const q = query.trim();
  if (!q) return pool.sort(byHealth).map((project) => ({ project, score: null }));

  const bySlug = new Map(pool.map((p) => [p.slug, p]));
  const index = createIndex(pool.map((p) => toDoc(p, categories)));
  return runQuery(index, q)
    .map(({ id, score }) => {
      const project = bySlug.get(id)!;
      return { project, score: score + (project.health ?? 0) / 1000 };
    })
    .sort((a, b) => b.score - a.score);
}

export interface AlternativesResult {
  target: Project;
  directReplacements: Project[];
  sameSubcategory: Project[];
}

/**
 * Find modern or same-domain alternatives to a project by slug:
 * 1. Direct replacements: projects whose `replaces` list includes `slug` (sorted by health).
 * 2. Same-subcategory peers: other projects in the same category/subcategory (sorted by health).
 */
export function findAlternatives(
  projects: Project[],
  slug: string,
  opts: { rustOnly?: boolean; limit?: number } = {},
): AlternativesResult | null {
  const needle = slug.toLowerCase();
  const target = projects.find((p) => p.slug === needle);
  if (!target) return null;

  const isRust = (p: Project) => p.languages.some((l) => l.toLowerCase() === 'rust');
  const keep = (p: Project) => !opts.rustOnly || isRust(p);

  const directReplacements = projects
    .filter((p) => p.slug !== target.slug && p.replaces?.includes(target.slug) && keep(p))
    .sort(byHealth);

  const directSlugs = new Set(directReplacements.map((p) => p.slug));
  const sameSubcategory = projects
    .filter(
      (p) =>
        p.slug !== target.slug &&
        !directSlugs.has(p.slug) &&
        p.category === target.category &&
        p.subcategory === target.subcategory &&
        keep(p),
    )
    .sort(byHealth)
    .slice(0, opts.limit ?? 10);

  return { target, directReplacements, sameSubcategory };
}
