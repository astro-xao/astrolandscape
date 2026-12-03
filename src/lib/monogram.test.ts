import assert from 'node:assert/strict';
import { test } from 'node:test';
import { monogram, tileHue } from './monogram.ts';

test('tileHue: stable, in range, case-insensitive, spreads names apart', () => {
  assert.equal(tileHue('GalSim'), tileHue('galsim'));
  const hues = ['GalSim', 'healpy', 'PRESTO', 'Starfish', 'AMUSE', 'pyuvdata', 'Nyx', 'Quokka'].map(tileHue);
  for (const h of hues) assert.ok(Number.isInteger(h) && h >= 0 && h < 360);
  assert.ok(new Set(hues).size >= 6);
});

test('monogram: initials, short words, two-letter fallback', () => {
  assert.equal(monogram('Find_Orb'), 'FO');
  assert.equal(monogram('PyTransit'), 'PT');
  assert.equal(monogram('corner.py'), 'CP');
  assert.equal(monogram('Starlink Software Collection'), 'SSC');
  assert.equal(monogram('Cartes du Ciel / SkyChart'), 'CDC');
  assert.equal(monogram('ERFA'), 'ERFA');
  assert.equal(monogram('emcee'), 'emcee');
  assert.equal(monogram('CFITSIO'), 'CF');
  assert.equal(monogram('lightkurve'), 'Li');
  assert.equal(monogram('寿星天文历（sxwnl）'), '寿星');
  assert.equal(monogram('Foo (beta)'), 'Foo');
});
