import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const OUT_DIR = 'scripts/out';
const CACHE_DIR = join(OUT_DIR, 'cache');

/** A raw hit from one source, before merging. */
export interface Hit {
  source: string; // e.g. "ascl", "astropy", "topic:astronomy", "awesome:jonathansick/awesome-astronomy", "manual"
  url: string; // repo URL, or homepage for non-repo entries
  name?: string;
  description?: string;
  homepage?: string;
  ascl?: string;
  closed?: boolean;
  available?: boolean; // source published under a non-open license
}

/** "github:owner/repo" for GitHub URLs, otherwise "url:host/path" (lowercased, no trailing slash / .git). */
export function repoKey(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  const parts = u.pathname.split('/').filter(Boolean);
  if (host === 'github.com') {
    if (parts.length < 2) return null;
    const [owner, repo] = parts;
    const reserved = ['orgs', 'topics', 'features', 'sponsors', 'marketplace', 'about', 'apps', 'settings', 'search'];
    if (reserved.includes(owner.toLowerCase())) return null;
    return `github:${owner.toLowerCase()}/${repo.toLowerCase().replace(/\.git$/, '')}`;
  }
  const path = parts.join('/').toLowerCase().replace(/\.git$/, '');
  return `url:${host}${path ? '/' + path : ''}`;
}

export const githubSlug = (key: string) => (key.startsWith('github:') ? key.slice('github:'.length) : null);

export function githubToken(): string {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  try {
    return execSync('gh auth token', { encoding: 'utf8' }).trim();
  } catch {
    throw new Error('Set GITHUB_TOKEN or log in with `gh auth login`.');
  }
}

/** fetch with an on-disk cache (scripts/out/cache) so reruns don't hammer the sources. */
export async function cachedFetch(
  cacheName: string,
  url: string,
  init: RequestInit = {},
  maxAgeHours = 24,
): Promise<string> {
  const file = join(CACHE_DIR, cacheName);
  if (existsSync(file)) {
    const { savedAt, body } = JSON.parse(readFileSync(file, 'utf8'));
    if (Date.now() - savedAt < maxAgeHours * 3600_000) return body;
  }
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = await res.text();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ savedAt: Date.now(), body }));
  return body;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Extract GitHub repo URLs from arbitrary text (README markdown, ASCL site lists). */
export function githubUrlsIn(text: string): string[] {
  const re = /https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/g;
  const out = new Set<string>();
  for (const m of text.matchAll(re)) {
    const repo = m[2].replace(/\.git$/, '').replace(/[.)]+$/, '');
    out.add(`https://github.com/${m[1]}/${repo}`);
  }
  return [...out];
}
