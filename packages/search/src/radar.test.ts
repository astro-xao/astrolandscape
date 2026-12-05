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
  makeProject({ slug: 'sofars', name: 'sofars', languages: ['Rust'], health: 48, replaces: ['sofa', 'erfa'], maturity: 'beta' }),
  makeProject({ slug: 'siderust', name: 'Siderust', languages: ['Rust'], health: 51, replaces: ['sofa', 'erfa'], bindings: ['Python'], maturity: 'beta' }),
  makeProject({ slug: 'other-ref', name: 'OtherRef', languages: ['Python'], health: 72 }),
];

const FIXTURE_GAPS: RadarGap[] = [
  {
    categoryId: 'core',
    subcategoryId: 'wcs',
    categoryName: { en: 'Core Libraries', zh: '基础库' },
    subcategoryName: { en: 'WCS & Sky Geometry', zh: 'WCS 与天球几何' },
    priority: 'p0',
    summary: { en: 'Missing pure-Rust FITS WCS engine.', zh: '缺少纯 Rust FITS WCS 引擎。' },
    standards: ['FITS', 'WCS'],
    incumbents: [{ slug: 'wcslib', name: 'WCSLIB', source: 'open', license: 'LGPL-3.0-or-later', languages: ['C'], health: null }],
    rustProjects: [{ slug: 'mocpy', name: 'MOCPy', source: 'open', license: 'BSD-3-Clause', languages: ['Rust', 'Python'], health: 81 }],
  },
  {
    categoryId: 'observatory',
    subcategoryId: 'guiding',
    categoryName: { en: 'Observatory Control', zh: '观测控制' },
    subcategoryName: { en: 'Guiding', zh: '导星' },
    priority: 'p1',
    summary: { en: 'Need OSI open-source Rust guiding kernel.', zh: '缺少 OSI 开源 Rust 导星内核。' },
    standards: [],
    incumbents: [{ slug: 'phd2', name: 'PHD2', source: 'open', license: 'BSD-3-Clause', languages: ['C++'], health: 83 }],
    rustProjects: [],
  },
  {
    categoryId: 'reduction',
    subcategoryId: 'pulsars',
    categoryName: { en: 'Data Reduction', zh: '数据处理' },
    subcategoryName: { en: 'Pulsars', zh: '脉冲星' },
    priority: 'p2',
    summary: { en: 'DSP and pulsar timing stack is still C/C++.', zh: '脉冲星 DSP 与计时栈仍为 C/C++。' },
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
  assert.equal(formatted.directReplacements[0].maturity, 'beta');

  const renderedEn = renderAlternatives(res, ls, 'en', false);
  assert.ok(renderedEn.includes('Direct replacements'));
  assert.ok(renderedEn.includes('Siderust'));

  const renderedZh = renderAlternatives(res, ls, 'zh', true);
  assert.ok(renderedZh.includes('仅 Rust'));
  assert.ok(renderedZh.includes('直接替代'));
});

test('filterGaps, formatGaps, and renderGaps filter by priority and localize', () => {
  const radar: Radar = {
    site: 'https://landscape.huxulm.dev',
    generatedAt: '2026-12-05T00:00:00Z',
    totals: { projects: 276, rust: 46, closed: 9, available: 13, fortranCCpp: 86, p0Gaps: 1, p1Gaps: 1, p2Gaps: 1, covered: 3 },
    gaps: FIXTURE_GAPS,
    origin: 'local',
  };
  assert.equal(filterGaps(radar.gaps).length, 3);
  assert.equal(filterGaps(radar.gaps, 'p0').length, 1);
  assert.equal(filterGaps(radar.gaps, 'p1')[0].subcategoryId, 'guiding');

  const formatted = formatGaps(radar, 'zh', 'p0');
  assert.equal(formatted.priority, 'p0');
  assert.equal(formatted.total, 1);
  assert.equal(formatted.gaps[0].id, 'core/wcs');
  assert.equal(formatted.gaps[0].category, '基础库');
  assert.equal(formatted.gaps[0].url, 'https://landscape.huxulm.dev/zh/c/core/');

  const rendered = renderGaps(radar, 'en', 'p2');
  assert.ok(rendered.includes('[P2]'));
  assert.ok(rendered.includes('PRESTO'));
});

test('loadRadar loads local api/radar.json directory', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'astrolandscape-radar-'));
  try {
    mkdirSync(join(dir, 'api'), { recursive: true });
    const payload: RadarData = {
      generatedAt: '2026-12-05T00:00:00Z',
      totals: { projects: 276, rust: 46, closed: 9, available: 13, fortranCCpp: 86, p0Gaps: 1, p1Gaps: 1, p2Gaps: 1, covered: 3 },
      gaps: FIXTURE_GAPS,
    };
    writeFileSync(join(dir, 'api', 'radar.json'), JSON.stringify(payload));
    const radar = await loadRadar({ site: dir });
    assert.equal(radar.origin, 'local');
    assert.equal(radar.gaps.length, 3);
    assert.equal(radar.totals.p0Gaps, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const hasBuiltRadar = existsSync('dist/api/radar.json') && existsSync('dist/api/projects.json');

test('built dist: alternatives for sofa and p0 rust gaps', { skip: !hasBuiltRadar && 'run npm run check first' }, async () => {
  const projects = JSON.parse(readFileSync('dist/api/projects.json', 'utf8')).projects as Project[];
  const res = findAlternatives(projects, 'sofa', { rustOnly: true });
  assert.ok(res);
  const directSlugs = res.directReplacements.map((p) => p.slug);
  assert.ok(directSlugs.includes('sofars'));
  assert.ok(directSlugs.includes('siderust'));

  const radar = await loadRadar({ site: 'dist' });
  assert.ok(radar.totals.projects > 0);
  const p0 = filterGaps(radar.gaps, 'p0');
  assert.ok(p0.length > 0);
});
