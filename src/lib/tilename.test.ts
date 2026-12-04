import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displayName, fitName, textWidth } from './tilename.ts';

const W = 55;
const fits = (r: { lines: string[]; fs: number }) => r.lines.every((l) => textWidth(l) * r.fs <= W + 0.05);

test('displayName drops parenthesized asides', () => {
  assert.equal(displayName('寿星天文历 (sxwnl)'), '寿星天文历');
  assert.equal(displayName('Foo（beta）'), 'Foo');
  assert.equal(displayName('(x)'), '(x)');
});

test('short names: one line at the maximum size', () => {
  for (const n of ['emcee', 'ERFA', 'GalSim']) assert.deepEqual(fitName(n, { width: W }), { lines: [n], fs: 15 });
});

test('size scales with length between the bounds, and always fits', () => {
  const names = ['lightkurve', 'spectral-cube', 'AstroAccelerate', 'PlanetarySystemStacker', 'Transit Least Squares', 'Cartes du Ciel / SkyChart', 'Fast Template Periodogram', 'JWST Calibration Pipeline', '寿星天文历 (sxwnl)'];
  for (const n of names) {
    const r = fitName(n, { width: W });
    assert.ok(r.fs >= 10 && r.fs <= 15, `${n}: ${r.fs}`);
    assert.ok(r.lines.length >= 1 && r.lines.length <= 3, n);
    assert.ok(fits(r), `${n}: ${JSON.stringify(r)}`);
  }
  assert.ok(fitName('lightkurve', { width: W }).fs > fitName('Transit Least Squares', { width: W }).fs);
});

test('breaks at natural points', () => {
  assert.deepEqual(fitName('Transit Least Squares', { width: W }).lines, ['Transit Least', 'Squares']);
  assert.deepEqual(fitName('spectral-cube', { width: W }).lines, ['spectral-', 'cube']);
});

test('a third line only when two lines would go under the minimum', () => {
  assert.deepEqual(fitName('PlanetarySystemStacker', { width: W }).lines, ['Planetary', 'System', 'Stacker']);
  assert.deepEqual(fitName('JWST Calibration Pipeline', { width: W }).lines, ['JWST', 'Calibration', 'Pipeline']);
  assert.equal(fitName('lightkurve', { width: W }).lines.length, 1);
});

test('too long even at the minimum: ellipsis', () => {
  const r = fitName('Fast Template Periodogram Extended Edition', { width: W });
  assert.equal(r.fs, 10);
  assert.ok(r.lines.length <= 3);
  assert.ok(r.lines.some((l) => l.endsWith('…')));
  assert.ok(fits(r));
  const one = fitName('Supercalifragilisticexpialidocious', { width: W });
  assert.equal(one.lines.length, 1);
  assert.ok(one.lines[0].endsWith('…') && fits(one));
});
