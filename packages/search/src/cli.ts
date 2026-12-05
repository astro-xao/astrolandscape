#!/usr/bin/env node
/**
 * astrolandscape-search: search the AstroLandscape astronomy software catalogue from a terminal,
 * serve it to AI assistants over MCP, or install the matching agent skill.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadLandscape, loadRadar, type GapPriority } from './data.ts';
import { detail, formatAlternatives, formatGaps, renderAlternatives, renderGaps, renderHits, summarize } from './format.ts';
import { findAlternatives, searchProjects, type Lang, type Project } from './rank.ts';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION: string = JSON.parse(readFileSync(join(PKG_ROOT, 'package.json'), 'utf8')).version;
const COMMANDS = ['search', 'get', 'categories', 'alternatives', 'gaps', 'mcp', 'install'] as const;

const HELP = `astrolandscape-search ${VERSION}
Search the AstroLandscape catalogue of astronomy software (https://landscape.huxulm.dev).

Usage
  astrolandscape-search [search] <query…> [options]      find projects (English or Chinese query)
  astrolandscape-search get <slug> [--json]              one project in full, with its health breakdown
  astrolandscape-search categories [--json]              the taxonomy, with ids for --category
  astrolandscape-search alternatives <slug> [--rust-only] [--json]
                                                         modern/Rust replacements & same-subcategory alternatives
  astrolandscape-search gaps [--priority p0|p1|p2] [--json]
                                                         prioritized Rust modernization gaps
  astrolandscape-search mcp                              run an MCP server over stdio
  astrolandscape-search install [--dir <path>]           install the agent skill (default ~/.claude/skills/astrolandscape)

Search options
  -c, --category <id>       category or category/subcategory, e.g. observatory/guiding
  -l, --language <name>     programming language, e.g. Python
      --min-health <0-100>  only projects with at least this health score
      --source <kind>       open | available | closed (repeatable)
  -n, --limit <n>           number of results (default 10)

Radar options
      --rust-only           (alternatives) only show Rust projects
      --priority <p0|p1|p2> (gaps) filter gaps by priority tier

Common options
      --json                machine-readable output
      --lang <en|zh>        output language (default en)
      --offline             use the cached catalogue only
      --site <url|dir>      data source (default $ASTROLANDSCAPE_URL or the public site)
  -h, --help / -v, --version

Health is 0–100 from public GitHub activity; "not scored" means closed source or not on GitHub.
Examples
  astrolandscape-search "plate solving" --language Python
  astrolandscape-search 导星 --lang zh
  astrolandscape-search "" --category simulation --min-health 70
  astrolandscape-search alternatives sofa --rust-only
  astrolandscape-search gaps --priority p0`;

function fail(msg: string): never {
  process.stderr.write(`astrolandscape-search: ${msg}\n`);
  process.exit(2);
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        category: { type: 'string', short: 'c' },
        language: { type: 'string', short: 'l' },
        'min-health': { type: 'string' },
        source: { type: 'string', multiple: true },
        limit: { type: 'string', short: 'n', default: '10' },
        'rust-only': { type: 'boolean', default: false },
        priority: { type: 'string' },
        json: { type: 'boolean', default: false },
        lang: { type: 'string', default: 'en' },
        offline: { type: 'boolean', default: false },
        site: { type: 'string' },
        dir: { type: 'string' },
        force: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
      },
    });
  } catch (e) {
    fail(`${(e as Error).message}\nRun with --help for usage.`);
  }
  const { values: o, positionals } = parsed;
  if (o.version) return console.log(VERSION);
  const first = positionals[0];
  const command = (COMMANDS as readonly string[]).includes(first) ? (positionals.shift() as (typeof COMMANDS)[number]) : 'search';
  if (o.help || (command === 'search' && !positionals.length && !o.category && !o.language && !o['min-health'] && !o.source)) {
    return console.log(HELP);
  }

  const lang = o.lang as Lang;
  if (lang !== 'en' && lang !== 'zh') fail('--lang must be en or zh');
  const dataOpts = { site: o.site, offline: o.offline };

  switch (command) {
    case 'mcp': {
      const { runMcp } = await import('./mcp.ts');
      return runMcp(VERSION, dataOpts);
    }

    case 'install': {
      const dir = resolve(o.dir ?? join(homedir(), '.claude', 'skills', 'astrolandscape'));
      const target = join(dir, 'SKILL.md');
      const source = join(PKG_ROOT, 'SKILL.md');
      if (existsSync(target) && !o.force && readFileSync(target, 'utf8') !== readFileSync(source, 'utf8')) {
        fail(`${target} exists and differs. Re-run with --force to overwrite it.`);
      }
      mkdirSync(dir, { recursive: true });
      copyFileSync(source, target);
      return console.log(`Installed the AstroLandscape skill to ${target}`);
    }

    case 'categories': {
      const ls = await loadLandscape(dataOpts);
      const rows = ls.categories.map((c) => ({
        id: c.id,
        name: c.name[lang],
        subcategories: c.subcategories.map((s) => ({
          id: `${c.id}/${s.id}`,
          name: s.name[lang],
          projects: ls.projects.filter((p) => p.category === c.id && p.subcategory === s.id).length,
        })),
      }));
      if (o.json) return console.log(JSON.stringify(rows, null, 2));
      return console.log(
        rows.map((c) => `${c.name}  [${c.id}]\n${c.subcategories.map((s) => `  ${s.name.padEnd(36)} ${s.id}  (${s.projects})`).join('\n')}`).join('\n\n'),
      );
    }

    case 'alternatives': {
      const slug = positionals[0]?.toLowerCase();
      if (!slug) fail('alternatives needs a project slug, e.g. `alternatives sofa`');
      const limit = Number(o.limit);
      if (!(limit > 0)) fail('--limit must be a positive number');
      const ls = await loadLandscape(dataOpts);
      const res = findAlternatives(ls.projects, slug, { rustOnly: o['rust-only'], limit });
      if (!res) fail(`no project with slug "${slug}". Search first to find it.`);
      if (o.json) return console.log(JSON.stringify(formatAlternatives(res, ls, lang, o['rust-only']), null, 2));
      return console.log(renderAlternatives(res, ls, lang, o['rust-only']));
    }

    case 'gaps': {
      const priority = o.priority?.toLowerCase() as GapPriority | undefined;
      if (priority !== undefined && !['p0', 'p1', 'p2'].includes(priority)) {
        fail(`--priority must be p0, p1 or p2 (got "${o.priority}")`);
      }
      const radar = await loadRadar(dataOpts);
      if (o.json) return console.log(JSON.stringify(formatGaps(radar, lang, priority), null, 2));
      return console.log(renderGaps(radar, lang, priority));
    }

    case 'get': {
      const slug = positionals[0]?.toLowerCase();
      if (!slug) fail('get needs a project slug, e.g. `get astropy`');
      const ls = await loadLandscape(dataOpts);
      const p = ls.projects.find((x) => x.slug === slug);
      if (!p) fail(`no project with slug "${slug}". Search first to find it.`);
      if (o.json) return console.log(JSON.stringify(detail(p, ls, lang), null, 2));
      const s = summarize(p, ls, lang);
      const dims = Object.entries(p.dimensions).map(([k, v]) => `${k} ${v}`).join(', ');
      return console.log(
        [
          `${p.name}  (${s.category})`,
          s.description,
          '',
          `Health   ${p.health ?? 'not scored'}${dims ? `  [${dims}]` : ''}${p.flags.length ? `  ${p.flags.join(', ')}` : ''}`,
          `License  ${p.license} (${p.source})`,
          p.languages.length ? `Language ${p.languages.join(', ')}` : '',
          p.standards.length ? `Standards ${p.standards.join(', ')}` : '',
          p.metrics ? `GitHub   ${p.metrics.stars} stars, ${p.metrics.commits90} commits in 90 days, last push ${s.lastPush}` : '',
          p.repo ? `Repo     ${p.repo}` : '',
          p.homepage ? `Home     ${p.homepage}` : '',
          p.ascl ? `ASCL     https://ascl.net/${p.ascl}` : '',
          `Page     ${s.url}`,
        ]
          .filter((l) => l !== '')
          .join('\n'),
      );
    }

    case 'search': {
      const minHealth = o['min-health'] === undefined ? undefined : Number(o['min-health']);
      if (minHealth !== undefined && !(minHealth >= 0 && minHealth <= 100)) fail('--min-health must be a number from 0 to 100');
      const limit = Number(o.limit);
      if (!(limit > 0)) fail('--limit must be a positive number');
      const bad = o.source?.find((x) => !['open', 'available', 'closed'].includes(x));
      if (bad) fail(`--source must be open, available or closed (got "${bad}")`);

      const ls = await loadLandscape(dataOpts);
      const hits = searchProjects(ls.projects, ls.categories, positionals.join(' '), {
        category: o.category,
        language: o.language,
        minHealth,
        source: o.source as Project['source'][] | undefined,
      });
      if (o.json) {
        return console.log(JSON.stringify({ total: hits.length, results: hits.slice(0, limit).map((h) => summarize(h.project, ls, lang)) }, null, 2));
      }
      console.log(renderHits(hits.slice(0, limit), ls, lang));
      if (hits.length > limit) console.log(`\n${hits.length - limit} more. Use --limit to see them.`);
    }
  }
}

main().catch((e) => fail((e as Error).message));
