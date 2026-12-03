import { cachedFetch, githubToken, githubUrlsIn, repoKey, type Hit } from '../lib.ts';

export const AWESOME_LISTS = [
  'jonathansick/awesome-astronomy',
  'mbiesiad/awesome-astronomy',
  'Xin-YuXiao/Awesome-AI-for-Astronomy',
  'lunohodov/awesome-astrophotography',
];

/** GitHub repo links found in curated awesome-* READMEs. */
export async function fromAwesome(): Promise<Hit[]> {
  const headers = { Authorization: `Bearer ${githubToken()}`, Accept: 'application/vnd.github.raw+json' };
  const self = new Set(AWESOME_LISTS.map((l) => repoKey(`https://github.com/${l}`)));
  const hits: Hit[] = [];
  for (const list of AWESOME_LISTS) {
    const md = await cachedFetch(`awesome-${list.replace('/', '__')}.md`, `https://api.github.com/repos/${list}/readme`, { headers });
    for (const url of githubUrlsIn(md)) {
      if (self.has(repoKey(url))) continue;
      hits.push({ source: `awesome:${list}`, url });
    }
  }
  return hits;
}
