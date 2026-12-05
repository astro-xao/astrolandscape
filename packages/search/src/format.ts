import type { Landscape, Radar, RadarGap } from './data.ts';
import type { AlternativesResult, Hit, Lang, Project } from './rank.ts';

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
    ...(p.replaces?.length ? { replaces: p.replaces } : {}),
    ...(p.bindings?.length ? { bindings: p.bindings } : {}),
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

export function formatAlternatives(res: AlternativesResult, ls: Landscape, lang: Lang, rustOnly: boolean) {
  return {
    target: summarize(res.target, ls, lang),
    rustOnly,
    directReplacements: res.directReplacements.map((p) => summarize(p, ls, lang)),
    sameSubcategory: res.sameSubcategory.map((p) => summarize(p, ls, lang)),
  };
}

export function renderAlternatives(res: AlternativesResult, ls: Landscape, lang: Lang, rustOnly: boolean): string {
  const target = summarize(res.target, ls, lang);
  const header =
    lang === 'zh'
      ? `${res.target.name}（${target.category}，${res.target.license} / ${res.target.source}）的替代方案${rustOnly ? '（仅 Rust）' : ''}：`
      : `Alternatives to ${res.target.name} (${target.category}, ${res.target.license} / ${res.target.source})${rustOnly ? ' [Rust only]' : ''}:`;

  const formatList = (items: Project[]) =>
    items
      .map((p, i) => {
        const s = summarize(p, ls, lang);
        const extras = [
          healthLabel(p, lang),
          p.languages.join(', '),
          p.bindings?.length ? `bindings: ${p.bindings.join(', ')}` : '',
          `${p.license} (${p.source})`,
        ]
          .filter(Boolean)
          .join('  |  ');
        const links = [p.repo ?? p.homepage, s.url].filter(Boolean).join('  ');
        return `  ${String(i + 1).padStart(2)}. ${p.name} [${p.slug}]\n      ${extras}\n      ${s.description}\n      ${links}`;
      })
      .join('\n\n');

  const sections: string[] = [header];
  if (res.directReplacements.length) {
    sections.push(
      `${lang === 'zh' ? '直接替代（replaces 标记）' : 'Direct replacements (explicit replaces)'}:\n${formatList(res.directReplacements)}`,
    );
  }
  if (res.sameSubcategory.length) {
    sections.push(`${lang === 'zh' ? '同子分类高健康度替代' : 'Same-subcategory alternatives'}:\n${formatList(res.sameSubcategory)}`);
  }
  if (!res.directReplacements.length && !res.sameSubcategory.length) {
    sections.push(
      lang === 'zh'
        ? '未找到匹配的替代项目。'
        : 'No matching alternatives found.',
    );
  }
  return sections.join('\n\n');
}

export function filterGaps(gaps: RadarGap[], opts: { category?: string; limit?: number } = {}): RadarGap[] {
  const filtered = opts.category ? gaps.filter((g) => g.categoryId === opts.category || `${g.categoryId}/${g.subcategoryId}` === opts.category) : gaps;
  return opts.limit ? filtered.slice(0, opts.limit) : filtered;
}

export function formatGaps(radar: Radar, lang: Lang, opts: { category?: string; limit?: number } = {}) {
  const gaps = filterGaps(radar.gaps, opts);
  const prefix = `${radar.site}${lang === 'zh' ? '/zh' : ''}`;
  return {
    total: gaps.length,
    totals: radar.totals,
    gaps: gaps.map((g) => ({
      id: `${g.categoryId}/${g.subcategoryId}`,
      category: g.categoryName[lang],
      subcategory: g.subcategoryName[lang],
      gapScore: g.gapScore,
      total: g.total,
      closedCount: g.closedCount,
      availableCount: g.availableCount,
      fortranCCppCount: g.fortranCCppCount,
      standards: g.standards,
      incumbents: g.incumbents.map((p) => ({
        slug: p.slug,
        name: p.name,
        source: p.source,
        license: p.license,
        languages: p.languages,
        health: p.health,
        url: `${prefix}/p/${p.slug}/`,
      })),
      rustProjects: g.rustProjects.map((p) => ({
        slug: p.slug,
        name: p.name,
        source: p.source,
        license: p.license,
        health: p.health,
        bindings: p.bindings ?? [],
        url: `${prefix}/p/${p.slug}/`,
      })),
      url: `${prefix}/c/${g.categoryId}/`,
    })),
  };
}

export function renderGaps(radar: Radar, lang: Lang, opts: { category?: string; limit?: number } = {}): string {
  const gaps = filterGaps(radar.gaps, opts);
  if (!gaps.length) {
    return lang === 'zh' ? '没有匹配的 Rust 演进缺口。' : 'No matching Rust modernization gaps.';
  }
  return gaps
    .map((g) => {
      const title = `[${g.gapScore}] ${g.categoryName[lang]} / ${g.subcategoryName[lang]}  (${g.categoryId}/${g.subcategoryId})`;
      const signals = [
        g.closedCount ? (lang === 'zh' ? `${g.closedCount} 闭源` : `${g.closedCount} closed`) : '',
        g.availableCount ? (lang === 'zh' ? `${g.availableCount} 非 OSI` : `${g.availableCount} non-OSI`) : '',
        g.fortranCCppCount ? `${g.fortranCCppCount} C/C++/Fortran` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const stds = g.standards.length ? `${lang === 'zh' ? '标准' : 'Standards'}: ${g.standards.join(', ')}` : '';
      const incs = g.incumbents.length
        ? `${lang === 'zh' ? '对标旧栈' : 'Incumbents'}: ${g.incumbents.slice(0, 6).map((p) => `${p.name} (${p.languages.join('/') || p.source})`).join(', ')}`
        : '';
      const rust = g.rustProjects.length
        ? `${lang === 'zh' ? '早期 Rust' : 'Early Rust'}: ${g.rustProjects.map((p) => `${p.name}${p.health !== null ? ` (${p.health})` : ''}`).join(', ')}`
        : '';
      return [title, signals && `    ${signals}`, stds && `    ${stds}`, incs && `    ${incs}`, rust && `    ${rust}`]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');
}
