import { existsSync, readFileSync } from 'node:fs';
import { getCollection, type CollectionEntry } from 'astro:content';
import { scoreProject, type Dimension, type Score } from './score';

export type Lang = 'en' | 'zh';
export type Localized = { en: string; zh: string };
export type Maturity = 'prototype' | 'beta' | 'production';
export type RustGapPriority = 'p0' | 'p1' | 'p2' | 'covered';
export interface RustGap {
  priority: RustGapPriority;
  summary: Localized;
}

const normalizeRepo = (url: string) => url.toLowerCase().replace(/\.git$/, '').replace(/\/+$/, '');

/** Cross-entry checks the per-file zod schema cannot express. Throws to fail the build. */
async function loadValidated() {
  // getCollection() returns entries sorted by id; the taxonomy's stack order is the YAML order.
  const yamlOrder = [...readFileSync('data/categories.yaml', 'utf8').matchAll(/^- id: (\S+)/gm)].map((m) => m[1]);
  const categories = (await getCollection('categories')).sort((a, b) => yamlOrder.indexOf(a.id) - yamlOrder.indexOf(b.id));
  const projects = await getCollection('projects');

  const subsByCategory = new Map(categories.map((c) => [c.id, new Set(c.data.subcategories.map((s) => s.id))]));
  const errors: string[] = [];
  const seenRepos = new Map<string, string>();

  for (const p of projects) {
    // Drafts from `npm run curate -- draft` carry __TODO__ until a curator fills them in.
    if (JSON.stringify(p.data).includes('__TODO__')) {
      errors.push(`${p.id}: unfinished draft (contains __TODO__)`);
      continue;
    }
    const subs = subsByCategory.get(p.data.category);
    if (!subs) errors.push(`${p.id}: unknown category "${p.data.category}"`);
    else if (!subs.has(p.data.subcategory)) {
      errors.push(`${p.id}: subcategory "${p.data.subcategory}" does not belong to category "${p.data.category}"`);
    }
    if (p.data.repo) {
      const key = normalizeRepo(p.data.repo);
      const other = seenRepos.get(key);
      if (other) errors.push(`${p.id}: duplicate repo, already used by "${other}"`);
      else seenRepos.set(key, p.id);
    }
  }

  const metrics = await getCollection('metrics');
  const slugs = new Set(projects.map((p) => p.id));
  for (const p of projects) {
    for (const target of p.data.replaces) {
      if (target === p.id) errors.push(`${p.id}: replaces cannot reference itself`);
      else if (!slugs.has(target)) errors.push(`${p.id}: replaces unknown project "${target}"`);
    }
  }
  for (const m of metrics) {
    if (!slugs.has(m.id)) errors.push(`data/metrics/${m.id}.json has no matching project (rerun \`npm run metrics\`)`);
  }
  // Logos: data/logos.yaml lists slug → official source URL; `npm run logos` puts the file in public/logos/.
  const logoSlugs = [...readFileSync('data/logos.yaml', 'utf8').matchAll(/^([a-z0-9-]+):/gm)].map((m) => m[1]);
  const logos = new Map<string, string>();
  for (const slug of logoSlugs) {
    if (!slugs.has(slug)) errors.push(`data/logos.yaml: "${slug}" has no matching project`);
    const file = ['svg', 'webp'].map((ext) => `${slug}.${ext}`).find((n) => existsSync(`public/logos/${n}`));
    if (!file) errors.push(`data/logos.yaml: "${slug}" has no downloaded file (run \`npm run logos -- ${slug}\`)`);
    else logos.set(slug, `/logos/${file}`);
  }
  if (errors.length) throw new Error(`Invalid landscape data:\n  - ${errors.join('\n  - ')}`);

  return { categories, projects, logos, metrics: new Map(metrics.map((m) => [m.id, m.data])) };
}

/** Language-neutral, JSON-serializable project record shared by pages, API exports and client search. */
export interface ProjectView {
  slug: string;
  name: string;
  category: string;
  subcategory: string;
  source: 'open' | 'available' | 'closed';
  repo: string | null;
  homepage: string | null;
  /** Site path of the official logo, or null for a text tile. */
  logo: string | null;
  license: string;
  languages: string[];
  platforms: string[];
  standards: string[];
  replaces: string[];
  bindings: string[];
  maturity: Maturity | null;
  ascl: string | null;
  audience: string[];
  wavelength: string[];
  description: Localized;
  archived: boolean;
  /** null when unscored: closed source, not on GitHub, or no metrics fetched yet. */
  health: number | null;
  dimensions: Partial<Record<Dimension, number>>;
  flags: Score['flags'];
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

export interface SubcategoryView {
  id: string;
  name: Localized;
  standards?: string[];
  rustGap?: RustGap;
}

export interface CategoryView {
  id: string;
  name: Localized;
  short: Localized;
  description: Localized;
  subcategories: SubcategoryView[];
}

function toView(p: CollectionEntry<'projects'>, m: CollectionEntry<'metrics'>['data'] | undefined, logo: string | null): ProjectView {
  const d = p.data;
  const score = d.source !== 'closed' && m ? scoreProject(m, { ascl: d.ascl }) : null;
  return {
    slug: p.id,
    name: d.name,
    category: d.category,
    subcategory: d.subcategory,
    source: d.source,
    repo: d.repo ?? null,
    homepage: d.homepage ?? null,
    logo,
    license: d.license,
    languages: d.languages,
    platforms: d.platforms,
    standards: d.standards,
    replaces: d.replaces,
    bindings: d.bindings,
    maturity: d.maturity ?? null,
    ascl: d.ascl ?? null,
    audience: d.tags.audience,
    wavelength: d.tags.wavelength,
    description: d.description,
    archived: d.archived,
    health: score?.health ?? null,
    dimensions: score?.dimensions ?? {},
    flags: score?.flags ?? [],
    metrics: m
      ? {
          stars: m.stars,
          forks: m.forks,
          commits90: m.commits90,
          contributors: m.contributors,
          lastReleaseAt: m.lastReleaseAt,
          pushedAt: m.pushedAt,
          issueResponseDays: m.issueResponseDays,
          prMergeRate: m.prMergeRate,
          fetchedAt: m.fetchedAt,
        }
      : null,
  };
}

/** Healthiest first; unscored after scored; then by name. */
export const byHealth = (a: ProjectView, b: ProjectView) =>
  (b.health ?? -1) - (a.health ?? -1) || a.name.localeCompare(b.name);

let cache: Promise<{ categories: CategoryView[]; projects: ProjectView[] }> | null = null;

/** Validated landscape, loaded once per production build (fresh on every request in dev). Projects sorted by health. */
export function loadLandscape() {
  if (!import.meta.env.PROD) cache = null;
  cache ??= loadValidated().then(({ categories, projects, logos, metrics }) => ({
    categories: categories.map((c) => ({
      id: c.id,
      name: c.data.name,
      short: c.data.short,
      description: c.data.description,
      subcategories: c.data.subcategories,
    })),
    projects: projects.map((p) => toView(p, metrics.get(p.id), logos.get(p.id) ?? null)).sort(byHealth),
  }));
  return cache;
}
