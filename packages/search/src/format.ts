import type { Landscape } from './data.ts';
import type { Hit, Lang, Project } from './rank.ts';

/** Compact, self-explanatory record for agents and `--json` output. */
export function summarize(p: Project, ls: Landscape, lang: Lang) {
  const cat = ls.categories.find((c) => c.id === p.category);
  const sub = cat?.subcategories.find((s) => s.id === p.subcategory);
  return {
    slug: p.slug,
    name: p.name,
    url: `${ls.site}${lang === 'zh' ? '/zh' : ''}/p/${p.slug}/`,
    category: `${cat?.name[lang] ?? p.category} / ${sub?.name[lang] ?? p.subcategory}`,
    description: p.description[lang],
    health: p.health,
    flags: p.flags,
    source: p.source,
    license: p.license,
    languages: p.languages,
    standards: p.standards,
    repo: p.repo,
    homepage: p.homepage,
    ascl: p.ascl,
    stars: p.metrics?.stars ?? null,
    lastRelease: p.metrics?.lastReleaseAt?.slice(0, 10) ?? null,
    lastPush: p.metrics?.pushedAt.slice(0, 10) ?? null,
  };
}

/** Full record, including the health breakdown, for `get`. */
export function detail(p: Project, ls: Landscape, lang: Lang) {
  return { ...summarize(p, ls, lang), dimensions: p.dimensions, platforms: p.platforms, audience: p.audience, wavelength: p.wavelength, metrics: p.metrics };
}

const healthLabel = (p: Project, lang: Lang) =>
  p.health === null
    ? lang === 'zh'
      ? '未评分'
      : 'not scored'
    : `${lang === 'zh' ? '健康分' : 'health'} ${p.health}${p.flags.length ? ` (${p.flags.join(', ')})` : ''}`;

/** Human-readable list for the terminal. */
export function renderHits(hits: Hit[], ls: Landscape, lang: Lang): string {
  if (!hits.length) {
    return lang === 'zh'
      ? '没有匹配的项目。换个更宽泛的关键词，或去掉一个筛选条件。'
      : 'No project matches. Try a broader term or drop a filter.';
  }
  return hits
    .map(({ project: p }, i) => {
      const s = summarize(p, ls, lang);
      const meta = [s.category, healthLabel(p, lang), p.languages.join(', '), p.license].filter(Boolean).join('  |  ');
      const links = [p.repo ?? p.homepage, s.url].filter(Boolean).join('  ');
      return `${String(i + 1).padStart(2)}. ${p.name}\n    ${meta}\n    ${s.description}\n    ${links}`;
    })
    .join('\n\n');
}
