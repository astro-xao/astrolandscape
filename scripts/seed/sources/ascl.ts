import { cachedFetch, githubUrlsIn, type Hit } from '../lib.ts';

interface AsclEntry {
  ascl_id: string;
  title: string;
  abstract?: string;
  site_list?: unknown;
}

/** ASCL full JSON export; keeps only entries that link a GitHub repository. */
export async function fromAscl(): Promise<Hit[]> {
  const body = await cachedFetch('ascl.json', 'https://ascl.net/code/json');
  const entries = Object.values(JSON.parse(body)) as AsclEntry[];
  const hits: Hit[] = [];
  for (const e of entries) {
    // site_list is usually string[], but some entries carry a string or an object.
    const sites = typeof e.site_list === 'string' ? e.site_list : JSON.stringify(e.site_list ?? '');
    const repos = githubUrlsIn(sites);
    if (repos.length !== 1) continue; // 0 = no repo; >1 = ambiguous umbrella entry, curate manually
    const [name, ...rest] = e.title.split(':');
    hits.push({
      source: 'ascl',
      url: repos[0],
      name: name.trim(),
      description: rest.join(':').trim() || undefined,
      ascl: e.ascl_id,
    });
  }
  return hits;
}
