/**
 * Loads the catalogue from the AstroLandscape site, with an ETag-validated disk cache so
 * repeated calls are cheap and work offline once fetched.
 *
 * Source: ASTROLANDSCAPE_URL (default https://landscape.huxulm.dev). It may also be a local
 * directory containing api/projects.json, e.g. the site's dist/ folder.
 * Cache:  ASTROLANDSCAPE_CACHE or <OS cache dir>/astrolandscape.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Category, Localized, Project } from './rank.ts';

export const DEFAULT_SITE = 'https://landscape.huxulm.dev';

export type GapPriority = 'p0' | 'p1' | 'p2';

export interface RadarProjectSummary {
  slug: string;
  name: string;
  source: Project['source'];
  license: string;
  languages: string[];
  health: number | null;
  flags?: Array<'stale' | 'archived'>;
  bindings?: string[];
  maturity?: 'prototype' | 'beta' | 'production' | null;
  replaces?: string[];
  repo?: string | null;
  homepage?: string | null;
}

export interface RadarGap {
  categoryId: string;
  subcategoryId: string;
  categoryName: Localized;
  subcategoryName: Localized;
  priority: GapPriority;
  summary: Localized;
  standards: string[];
  incumbents: RadarProjectSummary[];
  rustProjects: RadarProjectSummary[];
}

export interface RadarTotals {
  projects: number;
  rust: number;
  closed: number;
  available: number;
  fortranCCpp: number;
  p0Gaps: number;
  p1Gaps: number;
  p2Gaps: number;
  covered: number;
}

export interface RadarData {
  generatedAt?: string;
  totals: RadarTotals;
  gaps: RadarGap[];
}

export interface Radar {
  site: string;
  generatedAt: string | null;
  totals: RadarTotals;
  gaps: RadarGap[];
  origin: Landscape['origin'];
}

export interface Landscape {
  site: string;
  generatedAt: string;
  projects: Project[];
  categories: Category[];
  /** where the data came from this time */
  origin: 'network' | 'cache' | 'local';
}

function cacheDir() {
  if (process.env.ASTROLANDSCAPE_CACHE) return process.env.ASTROLANDSCAPE_CACHE;
  const base =
    process.platform === 'win32'
      ? (process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'))
      : process.platform === 'darwin'
        ? join(homedir(), 'Library', 'Caches')
        : (process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'));
  return join(base, 'astrolandscape');
}

const isUrl = (s: string) => /^https?:\/\//.test(s);

/** Fetch one JSON file with If-None-Match; fall back to the cached copy on any network error. */
async function getJson<T>(site: string, path: string, opts: { offline?: boolean }): Promise<{ data: T; origin: Landscape['origin'] }> {
  if (!isUrl(site)) {
    return { data: JSON.parse(readFileSync(resolve(site, path), 'utf8')), origin: 'local' };
  }
  // host may carry a port ("localhost:4322"); ':' is not allowed in Windows file names.
  const dir = join(cacheDir(), new URL(site).host.replace(/[^\w.-]/g, '_'));
  const file = join(dir, path.replace(/\//g, '_'));
  const etagFile = `${file}.etag`;
  const cached = existsSync(file) ? readFileSync(file, 'utf8') : null;
  if (opts.offline) {
    if (!cached) throw new Error(`No cached copy of ${path}. Run once without --offline to download it.`);
    return { data: JSON.parse(cached), origin: 'cache' };
  }
  try {
    const headers: Record<string, string> = { 'User-Agent': 'astrolandscape-search' };
    if (cached && existsSync(etagFile)) headers['If-None-Match'] = readFileSync(etagFile, 'utf8');
    const r = await fetch(new URL(path, site), { headers, signal: AbortSignal.timeout(15000) });
    if (r.status === 304 && cached) return { data: JSON.parse(cached), origin: 'cache' };
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${path}`);
    const text = await r.text();
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, text);
    const etag = r.headers.get('etag');
    if (etag) writeFileSync(etagFile, etag);
    return { data: JSON.parse(text), origin: 'network' };
  } catch (e) {
    if (cached) return { data: JSON.parse(cached), origin: 'cache' };
    throw new Error(`Could not load ${new URL(path, site)}: ${(e as Error).message}`);
  }
}

export async function loadLandscape(opts: { site?: string; offline?: boolean } = {}): Promise<Landscape> {
  const site = (opts.site ?? process.env.ASTROLANDSCAPE_URL ?? DEFAULT_SITE).replace(/\/+$/, '') + '/';
  const [p, c] = await Promise.all([
    getJson<{ generatedAt: string; projects: Project[] }>(site, 'api/projects.json', opts),
    getJson<{ categories: Category[] }>(site, 'api/categories.json', opts),
  ]);
  return {
    site: isUrl(site) ? site.replace(/\/$/, '') : DEFAULT_SITE,
    generatedAt: p.data.generatedAt,
    projects: p.data.projects,
    categories: c.data.categories,
    origin: p.origin,
  };
}

export async function loadRadar(opts: { site?: string; offline?: boolean } = {}): Promise<Radar> {
  const site = (opts.site ?? process.env.ASTROLANDSCAPE_URL ?? DEFAULT_SITE).replace(/\/+$/, '') + '/';
  const r = await getJson<RadarData>(site, 'api/radar.json', opts);
  return {
    site: isUrl(site) ? site.replace(/\/$/, '') : DEFAULT_SITE,
    generatedAt: r.data.generatedAt ?? null,
    totals: r.data.totals,
    gaps: r.data.gaps,
    origin: r.origin,
  };
}
