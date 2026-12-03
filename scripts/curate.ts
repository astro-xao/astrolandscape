/**
 * Curation helper used by the /landscape-add skill. Deterministic parts only;
 * judgement (category, descriptions, accept/reject) is the curator's job.
 *
 *   npm run curate -- next [n]                 next n shortlist candidates not yet decided
 *   npm run curate -- draft <key|url>          write data/projects/<slug>.yaml prefilled, print README + taxonomy
 *   npm run curate -- reject <key|url> <reason> [note…]
 *   npm run curate -- gap <key|url> <note…>    taxonomy coverage gap: no subcategory fits
 *   npm run curate -- status                   progress + per-category counts + gap ratio
 */
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { parse, stringify } from 'yaml';
import spdxIds from 'spdx-license-ids' with { type: 'json' };
import type { Candidate } from './seed/run.ts';
import { githubSlug, githubToken, repoKey } from './seed/lib.ts';

const SHORTLIST = 'scripts/out/shortlist.json';
const CANDIDATES = 'scripts/out/candidates.json';
const PROJECTS = 'data/projects';
const REJECTED = 'data/curation/rejected.yaml';
const GAPS = 'data/curation/taxonomy-gaps.yaml';
export const TODO = '__TODO__';

export const REJECT_REASONS = [
  'not-astronomy', // general-purpose or unrelated
  'paper-code', // one-off analysis code for a single paper, not a reusable tool
  'tutorial', // course, notebooks, examples, data-only
  'superseded', // replaced by another project (name it in the note)
  'unmaintained', // dead despite passing the stale filter
  'duplicate', // mirror / same project as an existing entry
  'other',
] as const;

interface Decision {
  key: string;
  reason?: string;
  note?: string;
  date: string;
  /** Gaps only: set when a taxonomy revision covers it; the candidate becomes undecided again. */
  resolved?: string;
}

const readYamlList = (f: string): Decision[] => (existsSync(f) ? (parse(readFileSync(f, 'utf8')) ?? []) : []);
function appendYaml(f: string, d: Decision) {
  mkdirSync('data/curation', { recursive: true });
  const list = readYamlList(f).filter((x) => x.key !== d.key);
  list.push(d);
  writeFileSync(f, stringify(list));
}

function loadJson<T>(f: string): T {
  if (!existsSync(f)) throw new Error(`${f} not found — run \`npm run seed\` first.`);
  return JSON.parse(readFileSync(f, 'utf8'));
}

/** repo keys of everything already in data/projects (repo or homepage). */
function includedKeys(): Map<string, string> {
  const m = new Map<string, string>();
  for (const f of readdirSync(PROJECTS).filter((f) => f.endsWith('.yaml'))) {
    const p = parse(readFileSync(`${PROJECTS}/${f}`, 'utf8'));
    for (const u of [p.repo, p.homepage]) {
      const k = u && repoKey(u);
      if (k) m.set(k, f);
    }
  }
  return m;
}

const openGaps = () => readYamlList(GAPS).filter((g) => !g.resolved);

const decidedKeys = () =>
  new Set([...includedKeys().keys(), ...readYamlList(REJECTED).map((d) => d.key), ...openGaps().map((d) => d.key)]);

function findCandidate(ref: string): Candidate {
  const all = loadJson<Candidate[]>(CANDIDATES);
  const key = ref.includes('://') ? repoKey(ref) : ref.toLowerCase();
  const c = all.find((c) => c.key === key || c.key === `github:${key}`);
  if (!c) throw new Error(`No candidate for "${ref}". Use a key from \`next\` or a repo URL present in candidates.json.`);
  return c;
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

function next(n: number) {
  const decided = decidedKeys();
  const todo = loadJson<Candidate[]>(SHORTLIST).filter((c) => !decided.has(c.key));
  console.log(`${todo.length} undecided in shortlist; next ${Math.min(n, todo.length)}:\n`);
  for (const c of todo.slice(0, n)) {
    const g = c.github;
    console.log(
      [
        c.key,
        g ? `★${g.stars}` : c.closed ? 'closed' : 'non-github',
        g?.language ?? '-',
        g ? `pushed ${g.pushedAt.slice(0, 10)}` : '',
        c.ascl ? `ascl ${c.ascl}` : '',
        ...(c.flags ?? []).map((f) => `⚠ ${f}`),
        `| ${(g?.description ?? c.description ?? '').slice(0, 90)}`,
      ]
        .filter(Boolean)
        .join('  '),
    );
  }
}

async function readme(slug: string): Promise<string> {
  const res = await fetch(`https://api.github.com/repos/${slug}/readme`, {
    headers: { Authorization: `Bearer ${githubToken()}`, Accept: 'application/vnd.github.raw+json' },
  });
  if (!res.ok) return `(README unavailable: HTTP ${res.status})`;
  const text = (await res.text())
    .replace(/<img[^>]*>/gi, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\n{3,}/g, '\n\n');
  return text.length > 6000 ? text.slice(0, 6000) + '\n…(truncated)' : text;
}

async function draft(ref: string) {
  const c = findCandidate(ref);
  const existing = includedKeys().get(c.key);
  if (existing) throw new Error(`${c.key} is already included as ${PROJECTS}/${existing}`);

  const g = c.github;
  const repoName = g ? g.nameWithOwner.split('/')[1] : c.name;
  let slug = slugify(c.sources.includes('manual') || c.sources.includes('astropy') ? c.name : repoName);
  if (existsSync(`${PROJECTS}/${slug}.yaml`) && g) slug = slugify(g.nameWithOwner.replace('/', '-'));
  const file = `${PROJECTS}/${slug}.yaml`;
  if (existsSync(file)) throw new Error(`${file} already exists; pick another slug by hand.`);

  const lang = g?.language === 'Jupyter Notebook' ? 'Python' : g?.language;
  // GitHub reports deprecated ids ("GPL-3.0") that can't tell -only from -or-later: leave those to the curator.
  const license = g?.license && (spdxIds as string[]).includes(g.license) ? g.license : TODO;
  const homepage = c.homepage ?? g?.homepageUrl ?? undefined;
  const isRepoUrl = !!g || /github\.com|gitlab|bitbucket\.org|sourceforge\.net|invent\.kde\.org/.test(c.url);

  const doc: Record<string, unknown> = {
    name: c.name,
    category: TODO,
    subcategory: TODO,
    source: c.closed ? 'closed' : c.available ? 'available' : 'open',
    ...(isRepoUrl ? { repo: c.url } : {}),
    ...(homepage && homepage !== c.url ? { homepage } : !isRepoUrl ? { homepage: c.url } : {}),
    license: c.closed ? 'Proprietary' : license,
    languages: lang ? [lang] : c.closed ? [] : [TODO],
    platforms: [],
    standards: [],
    ...(c.ascl ? { ascl: c.ascl } : {}),
    tags: { audience: [], wavelength: [] },
    description: { en: TODO, zh: TODO },
  };
  writeFileSync(file, stringify(doc, { lineWidth: 0 }));

  const cats = parse(readFileSync('data/categories.yaml', 'utf8')) as Array<{ id: string; subcategories: { id: string }[] }>;
  console.log(`WROTE ${file}  (fill every ${TODO}; drop empty optional fields if you like)\n`);
  console.log(`candidate: ${c.key}  sources=${c.sources.join(',')}`);
  if (g) console.log(`github: ★${g.stars} forks=${g.forks} lang=${g.language} license=${g.license} pushed=${g.pushedAt.slice(0, 10)} topics=${g.topics.join(',')}`);
  if (license === TODO && g?.license && g.license !== 'NOASSERTION') {
    console.log(`license: GitHub says "${g.license}" (deprecated SPDX id) — read a source-file header to pick -only vs -or-later`);
  }
  // ASCL can match a single component of a multi-package repo (Starlink → "ATOOLS"); name and ascl then mislead.
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (c.ascl && g && !norm(repoName).includes(norm(c.name)) && !norm(c.name).includes(norm(repoName))) {
    console.log(`WARNING: ASCL name "${c.name}" ≠ repo "${repoName}" — ASCL ${c.ascl} may describe one component; check name and ascl before keeping them`);
  }
  console.log(`description (source): ${g?.description ?? c.description ?? '-'}\n`);
  console.log('taxonomy:');
  for (const cat of cats) console.log(`  ${cat.id}: ${cat.subcategories.map((s) => s.id).join(', ')}`);
  console.log('\n----- README -----');
  const slugGh = githubSlug(c.key);
  console.log(slugGh ? await readme(slugGh) : `(not on GitHub — read ${c.url}${homepage ? ` / ${homepage}` : ''})`);
}

function status() {
  const projects = readdirSync(PROJECTS)
    .filter((f) => f.endsWith('.yaml'))
    .map((f) => ({ f, p: parse(readFileSync(`${PROJECTS}/${f}`, 'utf8')) }));
  const rejected = readYamlList(REJECTED);
  const gaps = openGaps();
  const resolvedGaps = readYamlList(GAPS).length - gaps.length;
  const decided = decidedKeys();
  const shortlist = existsSync(SHORTLIST) ? loadJson<Candidate[]>(SHORTLIST) : [];
  const drafts = projects.filter(({ p }) => JSON.stringify(p).includes(TODO)).map(({ f }) => f);

  const byCat: Record<string, number> = {};
  for (const { p } of projects) byCat[`${p.category}/${p.subcategory}`] = (byCat[`${p.category}/${p.subcategory}`] ?? 0) + 1;
  const accepted = projects.length - drafts.length;
  const gapRatio = accepted + gaps.length ? gaps.length / (accepted + gaps.length) : 0;

  console.log(`projects: ${projects.length} (unfinished drafts: ${drafts.length}${drafts.length ? ' → ' + drafts.join(', ') : ''})`);
  console.log(`rejected: ${rejected.length}  ${Object.entries(rejected.reduce<Record<string, number>>((m, d) => ((m[d.reason!] = (m[d.reason!] ?? 0) + 1), m), {})).map(([k, v]) => `${k}=${v}`).join(' ')}`);
  console.log(
    `taxonomy gaps: ${gaps.length} open → ${(gapRatio * 100).toFixed(1)}% of placed+gaps (revise the tree if > 10%)` +
      (resolvedGaps ? `; ${resolvedGaps} resolved by a taxonomy revision` : ''),
  );
  console.log(`shortlist undecided: ${shortlist.filter((c) => !decided.has(c.key)).length}/${shortlist.length}\n`);
  for (const [k, v] of Object.entries(byCat).sort()) console.log(`  ${k.padEnd(42)} ${v}`);
}

const [cmd, ...args] = process.argv.slice(2);
const today = new Date().toISOString().slice(0, 10);
try {
  switch (cmd) {
    case 'next':
      next(Number(args[0] ?? 10));
      break;
    case 'draft':
      await draft(args[0]);
      break;
    case 'reject': {
      const [ref, reason, ...note] = args;
      if (!REJECT_REASONS.includes(reason as any)) throw new Error(`reason must be one of: ${REJECT_REASONS.join(', ')}`);
      const c = findCandidate(ref);
      appendYaml(REJECTED, { key: c.key, reason, ...(note.length ? { note: note.join(' ') } : {}), date: today });
      console.log(`rejected ${c.key} (${reason})`);
      break;
    }
    case 'gap': {
      const [ref, ...note] = args;
      if (!note.length) throw new Error('gap needs a note: what the project is and which subcategory is missing');
      const c = findCandidate(ref);
      appendYaml(GAPS, { key: c.key, note: note.join(' '), date: today });
      console.log(`recorded taxonomy gap for ${c.key}`);
      break;
    }
    case 'status':
      status();
      break;
    default:
      console.log(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]);
  }
} catch (e) {
  console.error(`error: ${(e as Error).message}`);
  process.exit(1);
}
