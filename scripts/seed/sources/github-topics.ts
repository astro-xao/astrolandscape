import { cachedFetch, githubToken, sleep, type Hit } from '../lib.ts';

export const TOPICS = [
  'astronomy',
  'astrophysics',
  'astropy',
  'astrophotography',
  'astrometry',
  'cosmology',
  'radio-astronomy',
  'exoplanets',
  'telescope',
  'indi',
  'ascom',
  'fits',
  'ephemeris',
  'plate-solving',
  'planetarium',
];

const MIN_STARS = 30;
const MAX_PAGES = 3; // 100/page; search API caps at 1000 results anyway

/** GitHub repository search by topic (stars >= MIN_STARS), most-starred first. */
export async function fromGithubTopics(): Promise<Hit[]> {
  const headers = { Authorization: `Bearer ${githubToken()}`, Accept: 'application/vnd.github+json' };
  const hits: Hit[] = [];
  for (const topic of TOPICS) {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const q = encodeURIComponent(`topic:${topic} stars:>=${MIN_STARS} fork:false`);
      const url = `https://api.github.com/search/repositories?q=${q}&sort=stars&order=desc&per_page=100&page=${page}`;
      const body = await cachedFetch(`topic-${topic}-${page}.json`, url, { headers });
      const items = JSON.parse(body).items as Array<{ html_url: string; name: string; description: string | null; homepage: string | null }>;
      for (const r of items) {
        hits.push({
          source: `topic:${topic}`,
          url: r.html_url,
          name: r.name,
          description: r.description ?? undefined,
          homepage: r.homepage || undefined,
        });
      }
      if (items.length < 100) break;
      await sleep(2500); // search API: 30 req/min authenticated
    }
  }
  return hits;
}
