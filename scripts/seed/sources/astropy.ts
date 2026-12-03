import { cachedFetch, type Hit } from '../lib.ts';

interface AffiliatedPackage {
  name: string;
  repo_url?: string;
  home_url?: string;
  description?: string;
}

/** Astropy affiliated-package registry. */
export async function fromAstropy(): Promise<Hit[]> {
  const body = await cachedFetch('astropy-registry.json', 'https://www.astropy.org/affiliated/registry.json');
  const { packages } = JSON.parse(body) as { packages: AffiliatedPackage[] };
  return packages
    .filter((p) => p.repo_url)
    .map((p) => ({
      source: 'astropy',
      url: p.repo_url!,
      name: p.name,
      description: p.description,
      homepage: p.home_url,
    }));
}
