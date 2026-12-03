import type { APIRoute } from 'astro';
import { loadLandscape } from '../../lib/data';

const COLUMNS = ['slug', 'name', 'category', 'subcategory', 'source', 'license', 'languages', 'repo', 'homepage', 'ascl', 'health', 'stars', 'description_en', 'description_zh'] as const;

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const GET: APIRoute = async () => {
  const { projects } = await loadLandscape();
  const rows = projects.map((p) =>
    [p.slug, p.name, p.category, p.subcategory, p.source, p.license, p.languages.join(';'), p.repo, p.homepage, p.ascl, p.health, p.metrics?.stars, p.description.en, p.description.zh]
      .map(cell)
      .join(','),
  );
  // BOM so Excel opens the Chinese descriptions as UTF-8.
  return new Response('\uFEFF' + [COLUMNS.join(','), ...rows].join('\n') + '\n', {
    headers: { 'Content-Type': 'text/csv; charset=utf-8' },
  });
};
