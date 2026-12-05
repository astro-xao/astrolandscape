import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { matches, searchProjects, tokenize, type Category, type Project } from './rank.ts';

/** Ranking is checked against the real catalogue from the last site build (dist/). */
const load = () => {
  const p = JSON.parse(readFileSync('dist/api/projects.json', 'utf8')).projects as Project[];
  const c = JSON.parse(readFileSync('dist/api/categories.json', 'utf8')).categories as Category[];
  return { p, c };
};
let data: ReturnType<typeof load> | null = null;
try {
  data = load();
} catch {
  // dist/ missing: catalogue tests are skipped, unit tests still run.
}
const names = (q: string, f = {}) => searchProjects(data!.p, data!.c, q, f).map((h) => h.project.slug);

test('tokenize keeps C++/C# and splits Han characters', () => {
  assert.deepEqual(tokenize('C++ and C# FITS'), ['c++', 'and', 'c#', 'fits']);
  assert.deepEqual(tokenize('自动导星'), ['自', '动', '导', '星']);
});

test('matches: category/subcategory, language (case-insensitive), min health', () => {
  const p = { category: 'observatory', subcategory: 'guiding', languages: ['C++'], health: 80, source: 'open', audience: ['amateur'], wavelength: [] } as unknown as Project;
  assert.ok(matches(p, { category: 'observatory' }));
  assert.ok(matches(p, { category: 'observatory/guiding', language: 'c++', minHealth: 80 }));
  assert.ok(!matches(p, { category: 'observatory/drivers' }));
  assert.ok(!matches(p, { minHealth: 81 }));
  assert.ok(!matches(p, { audience: ['research'] }));
});

test('catalogue: common needs find the obvious project', { skip: !data && 'run npm run check first' }, () => {
  assert.equal(names('autoguiding')[0], 'phd2');
  assert.equal(names('导星')[0], 'phd2');
  const plateHits = searchProjects(data!.p, data!.c, 'plate solving');
  assert.ok(plateHits.slice(0, 3).every((h) => h.project.subcategory === 'plate-solving'));
  assert.ok(plateHits.slice(0, 10).some((h) => h.project.slug === 'astrometry-net'));
  assert.ok(names('fits library', { language: 'Python' }).slice(0, 5).includes('fitsio'));
  assert.ok(names('n-body').length > 0);
});

test('catalogue: no query lists the filtered set by health', { skip: !data && 'run npm run check first' }, () => {
  const hits = searchProjects(data!.p, data!.c, '', { category: 'simulation' });
  assert.ok(hits.length > 3);
  const hs = hits.map((h) => h.project.health ?? -1);
  assert.deepEqual(hs, [...hs].sort((a, b) => b - a));
});

test('cleanQuery drops filler words but never empties the query', async () => {
  const { cleanQuery } = await import('./rank.ts');
  assert.equal(cleanQuery('a python library for fits'), 'python fits');
  assert.equal(cleanQuery('导星软件'), '导 星');
  assert.equal(cleanQuery('tools'), 'tools');
});

test('cleanQuery drops single letters from compounds but keeps a lone one', async () => {
  const { cleanQuery } = await import('./rank.ts');
  assert.equal(cleanQuery('gpu n-body simulation'), 'gpu body simulation');
  assert.equal(cleanQuery('R'), 'R');
});
