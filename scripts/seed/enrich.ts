import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { githubToken, OUT_DIR, sleep } from './lib.ts';

export interface RepoInfo {
  nameWithOwner: string;
  url: string;
  description: string | null;
  homepageUrl: string | null;
  stars: number;
  forks: number;
  isFork: boolean;
  isArchived: boolean;
  pushedAt: string;
  createdAt: string;
  language: string | null;
  license: string | null;
  topics: string[];
  ownerType: 'User' | 'Organization';
}

const BATCH = 40;
const CACHE = join(OUT_DIR, 'cache', 'github-repos.json');
const MAX_AGE_MS = 24 * 3600_000;

const FIELDS = `nameWithOwner url description homepageUrl stargazerCount forkCount isFork isArchived pushedAt createdAt
  primaryLanguage { name } licenseInfo { spdxId } owner { __typename }
  repositoryTopics(first: 15) { nodes { topic { name } } }`;

/** Look up GitHub metadata for "owner/repo" slugs via batched GraphQL. Missing repos map to null. */
export async function enrichGithub(slugs: string[]): Promise<Map<string, RepoInfo | null>> {
  const cache: Record<string, { at: number; info: RepoInfo | null }> = existsSync(CACHE)
    ? JSON.parse(readFileSync(CACHE, 'utf8'))
    : {};
  const todo = slugs.filter((s) => !cache[s] || Date.now() - cache[s].at > MAX_AGE_MS);
  const token = githubToken();

  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    const query =
      '{' +
      batch
        .map((slug, j) => {
          const [owner, name] = slug.split('/');
          return `r${j}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { ${FIELDS} }`;
        })
        .join('\n') +
      '}';
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const { data } = (await res.json()) as { data: Record<string, any> | null };
    batch.forEach((slug, j) => {
      const r = data?.[`r${j}`];
      cache[slug] = {
        at: Date.now(),
        info: r
          ? {
              nameWithOwner: r.nameWithOwner,
              url: r.url,
              description: r.description,
              homepageUrl: r.homepageUrl || null,
              stars: r.stargazerCount,
              forks: r.forkCount,
              isFork: r.isFork,
              isArchived: r.isArchived,
              pushedAt: r.pushedAt,
              createdAt: r.createdAt,
              language: r.primaryLanguage?.name ?? null,
              license: r.licenseInfo?.spdxId ?? null,
              topics: r.repositoryTopics.nodes.map((n: any) => n.topic.name),
              ownerType: r.owner.__typename,
            }
          : null,
      };
    });
    process.stdout.write(`\r  enriched ${Math.min(i + BATCH, todo.length)}/${todo.length}`);
    mkdirSync(join(OUT_DIR, 'cache'), { recursive: true });
    writeFileSync(CACHE, JSON.stringify(cache));
    await sleep(300);
  }
  if (todo.length) process.stdout.write('\n');
  return new Map(slugs.map((s) => [s, cache[s]?.info ?? null]));
}
