import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadRadar, type Radar, type RadarData, type RadarGap } from './data.ts';
import { filterGaps, formatAlternatives, formatGaps, renderAlternatives, renderGaps } from './format.ts';
import { findAlternatives, type Category, type Project } from './rank.ts';

function makeProject(overrides: Partial<Project> & { slug: string; name: string }): Project {
  return {
    category: 'ephemeris',
    subcategory: 'reference-systems',
    source: 'open',
    repo: `https://github.com/example/${overrides.slug}`,
    homepage: null,
    logo: null,
    license: 'MIT',
    languages: ['Rust'],
    platforms: [],
    standards: [],
    ascl: null,
    audience: [],
    wavelength: [],
    description: { en: `${overrides.name} description`, zh: `${overrides.name} 描述` },
    archived: false,
    health: 50,
    dimensions: {},
    flags: [],
    metrics: null,
    ...overrides,
  };
}

const FIXTURE_CATEGORIES: Category[] = [
  {
    id: 'ephemeris',
    name: { en: 'Ephemeris & Astrometry', zh: '星历与天体测量' },
    short: { en: 'Ephemeris', zh: '星历' },
    description: { en: 'Ephemeris tools', zh: '星历工具' },
    subcategories: [{ id: 'reference-systems', name: { en: 'Reference Systems', zh: '参考系' } }],
  },
];

const FIXTURE_PROJECTS: Project[] = [
  makeProject({ slug: 'sofa', name: 'IAU SOFA', source: 'available', license: 'LicenseRef-SOFA', languages: ['C', 'Fortran'], health: null }),
  makeProject({ slug: 'erfa', name: 'ERFA', languages: ['C'], health: 58 }),
  makeProject({ slug: 'sofars', name: 'sofars', languages: ['Rust'], health: 48, replaces: ['sofa', 'erfa'] }),
  makeProject({ slug: 'siderust', name: 'Siderust', languages: ['Rust'], health: 51, replaces: ['sofa', 'erfa'], bindings: ['Python'] }),
  makeProject({ slug: 'other-ref', name: 'OtherRef', languages: ['Python'], health: 72 }),
];

const FIXTURE_GAPS: RadarGap[] = [
  {
    categoryId: 'observatory',
    subcategoryId: 'acquisition-suites',
    categoryName: { en: 'Observatory Control', zh: '观测控制' },
    subcategoryName: { en: 'Acquisition Suites', zh: '采集软件' },
    gapScore: 22.5,
    total: 9,
    closedCount: 4,
    availableCount: 0,
    fortranCCppCount: 1,
    standards: ['INDI', 'ASCOM'],
    incumbents: [{ slug: 'maxim-dl', name: 'MaxIm DL', source: 'closed', license: 'Proprietary', languages: [], health: null }],
    rustProjects: [{ slug: 'psf-guard', name: 'psf-guard', source: 'open', license: 'MIT', languages: ['Rust'], health: 59 }],
  },
  {
    categoryId: 'reduction',
    subcategoryId: 'pulsars',
    categoryName: { en: 'Data Reduction', zh: '数据处理' },
    subcategoryName: { en: 'Pulsars', zh: '脉冲星' },
    gapScore: 11,
    total: 4,
    closedCount: 0,
    availableCount: 0,
    fortranCCppCount: 3,
    standards: [],
    incumbents: [{ slug: 'presto', name: 'PRESTO', source: 'open', license: 'GPL-2.0-or-later', languages: ['C'], health: 81 }],
    rustProjects: [],
  },
];

test('findAlternatives returns direct replacements (sorted by health) and same-subcategory peers', () => {
  const res = findAlternatives(FIXTURE_PROJECTS, 'SOFA');
  assert.ok(res);
  assert.equal(res.target.slug, 'sofa');
  assert.deepEqual(
    res.directReplacements.map((p) => p.slug),
    ['siderust', 'sofars'],
  );
  assert.deepEqual(
    res.sameSubcategory.map((p) => p.slug),
    ['other-ref', 'erfa'],
  );
});

test('findAlternatives supports rustOnly and limit options', () => {
  const rust = findAlternatives(FIXTURE_PROJECTS, 'sofa', { rustOnly: true });
  assert.ok(rust);
  assert.deepEqual(
    rust.directReplacements.map((p) => p.slug),
    ['siderust', 'sofars'],
  );
  assert.deepEqual(rust.sameSubcategory, []);

  const limited = findAlternatives(FIXTURE_PROJECTS, 'sofa', { limit: 1 });
  assert.ok(limited);
  assert.deepEqual(
    limited.sameSubcategory.map((p) => p.slug),
    ['other-ref'],
  );
});

test('findAlternatives returns null for unknown slug', () => {
  assert.equal(findAlternatives(FIXTURE_PROJECTS, 'does-not-exist'), null);
});

test('formatAlternatives and renderAlternatives format bilingual output', () => {
  const res = findAlternatives(FIXTURE_PROJECTS, 'sofa')!;
  const ls = {
    site: 'https://landscape.huxulm.dev',
    generatedAt: '2026-12-05T00:00:00Z',
    projects: FIXTURE_PROJECTS,
    categories: FIXTURE_CATEGORIES,
    origin: 'local' as const,
  };
  const formatted = formatAlternatives(res, ls, 'en', false);
  assert.equal(formatted.target.slug, 'sofa');
  assert.equal(formatted.directReplacements.length, 2);
  assert.deepEqual(formatted.directReplacements[0].bindings, ['Python']);

  const renderedEn = renderAlternatives(res, ls, 'en', false);
  assert.ok(renderedEn.includes('Direct replacements'));
  assert.ok(renderedEn.includes('Siderust'));

  const renderedZh = renderAlternatives(res, ls, 'zh', true);
  assert.ok(renderedZh.includes('仅 Rust'));
  assert.ok(renderedZh.includes('直接替代'));
});

test('filterGaps, formatGaps, and renderGaps filter by category/limit and localize', () => {
  const radar: Radar = {
    site: 'https://landscape.huxulm.dev',
    generatedAt: '2026-12-05T00:00:00Z',
    totals: { projects: 276, rust: 46, closed: 9, available: 13, fortranCCpp: 86, gaps: 2, covered: 5, emerging: 14 },
    gaps: FIXTURE_GAPS,
    origin: 'local',
  };
  assert.equal(filterGaps(radar.gaps).length, 2);
  assert.equal(filterGaps(radar.gaps, { category: 'reduction' }).length, 1);
  assert.equal(filterGaps(radar.gaps, { limit: 1 })[0].subcategoryId, 'acquisition-suites');

  const formatted = formatGaps(radar, 'zh', { category: 'reduction' });
  assert.equal(formatted.total, 1);
  assert.equal(formatted.gaps[0].id, 'reduction/pulsars');
  assert.equal(formatted.gaps[0].category, '数据处理');
  assert.equal(formatted.gaps[0].url, 'https://landscape.huxulm.dev/zh/c/reduction/');

  const rendered = renderGaps(radar, 'en', { category: 'reduction' });
  assert.ok(rendered.includes('[11]'));
  assert.ok(rendered.includes('PRESTO'));
});

test('loadRadar loads local api/radar.json directory', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'astrolandscape-radar-'));
  try {
    mkdirSync(join(dir, 'api'), { recursive: true });
    const payload: RadarData = {
      generatedAt: '2026-12-05T00:00:00Z',
      totals: { projects: 276, rust: 46, closed: 9, available: 13, fortranCCpp: 86, gaps: 2, covered: 5, emerging: 14 },
      gaps: FIXTURE_GAPS,
    };
    writeFileSync(join(dir, 'api', 'radar.json'), JSON.stringify(payload));
    const radar = await loadRadar({ site: dir });
    assert.equal(radar.origin, 'local');
    assert.equal(radar.gaps.length, 2);
    assert.equal(radar.totals.gaps, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const hasBuiltRadar = existsSync('dist/api/radar.json') && existsSync('dist/api/projects.json');

test('built dist: alternatives for sofa and auto-ranked rust gaps', { skip: !hasBuiltRadar && 'run npm run check first' }, async () => {
  const projects = JSON.parse(readFileSync('dist/api/projects.json', 'utf8')).projects as Project[];
  const res = findAlternatives(projects, 'sofa', { rustOnly: true });
  assert.ok(res);
  const directSlugs = res.directReplacements.map((p) => p.slug);
  assert.ok(directSlugs.includes('sofars'));
  assert.ok(directSlugs.includes('siderust'));

  const radar = await loadRadar({ site: 'dist' });
  assert.ok(radar.gaps.length > 0);
  // Gaps are sorted descending by auto-computed gapScore
  for (let i = 1; i < radar.gaps.length; i++) {
    assert.ok(radar.gaps[i - 1].gapScore >= radar.gaps[i].gapScore);
  }
});
