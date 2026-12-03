import assert from 'node:assert/strict';
import { test } from 'node:test';
import { monogram } from './monogram.ts';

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
});
