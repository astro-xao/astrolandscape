/**
 * MCP server over stdio: lets an AI assistant search the astronomy software landscape.
 * Tools: search_projects, get_project, list_categories.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { loadLandscape, type Landscape } from './data.ts';
import { detail, summarize } from './format.ts';
import { searchProjects, type Lang } from './rank.ts';

const lang = z.enum(['en', 'zh']).default('en').describe('Language of names and descriptions in the result.');

export async function runMcp(version: string, opts: { site?: string; offline?: boolean }) {
  let cache: Promise<Landscape> | null = null;
  // Load lazily and once per session; a failed load is retried on the next call.
  const data = () => (cache ??= loadLandscape(opts).catch((e) => ((cache = null), Promise.reject(e))));
  const json = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 1) }] });

  const server = new McpServer({ name: 'astrolandscape', version });

  server.registerTool(
    'search_projects',
    {
      title: 'Search astronomy software',
      description:
        'Find astronomy software (libraries, telescope control, data reduction, simulation, visualization, AI/ML…) ' +
        'in the AstroLandscape catalogue. Returns projects ranked by relevance, each with a 0–100 health score ' +
        'computed from GitHub activity (null = closed source or not on GitHub). Use for questions like ' +
        '"Python library for plate solving" or "maintained N-body codes". Query in English or Chinese.',
      inputSchema: {
        query: z.string().describe('Free-text need, e.g. "fits reader rust" or "autoguiding". May be empty when filtering only.'),
        category: z.string().optional().describe('Category id or "category/subcategory" from list_categories, e.g. "observatory/guiding".'),
        language: z.string().optional().describe('Programming language, e.g. "Python", "C++".'),
        min_health: z.number().min(0).max(100).optional().describe('Only projects with at least this health score.'),
        source: z.array(z.enum(['open', 'available', 'closed'])).optional().describe('open = OSI license; available = source published under a non-open license; closed = no source.'),
        limit: z.number().int().min(1).max(50).default(10),
        lang,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ query, category, language, min_health, source, limit, lang }) => {
      const ls = await data();
      const hits = searchProjects(ls.projects, ls.categories, query, { category, language, minHealth: min_health, source });
      return json({ total: hits.length, results: hits.slice(0, limit).map((h) => summarize(h.project, ls, lang as Lang)) });
    },
  );

  server.registerTool(
    'get_project',
    {
      title: 'Get one astronomy software project',
      description: 'Full record for one project by slug (from search_projects): links, license, standards, health score breakdown and raw GitHub metrics.',
      inputSchema: { slug: z.string(), lang },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ slug, lang }) => {
      const ls = await data();
      const p = ls.projects.find((x) => x.slug === slug.toLowerCase());
      if (!p) {
        return { isError: true, content: [{ type: 'text' as const, text: `No project with slug "${slug}". Use search_projects to find the slug.` }] };
      }
      return json(detail(p, ls, lang as Lang));
    },
  );

  server.registerTool(
    'list_categories',
    {
      title: 'List landscape categories',
      description: 'The two-level taxonomy (categories → subcategories) with ids usable as the search_projects category filter, and project counts.',
      inputSchema: { lang },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ lang }) => {
      const ls = await data();
      const l = lang as Lang;
      return json(
        ls.categories.map((c) => ({
          id: c.id,
          name: c.name[l],
          description: c.description[l],
          subcategories: c.subcategories.map((s) => ({
            id: `${c.id}/${s.id}`,
            name: s.name[l],
            projects: ls.projects.filter((p) => p.category === c.id && p.subcategory === s.id).length,
          })),
        })),
      );
    },
  );

  await server.connect(new StdioServerTransport());
}
