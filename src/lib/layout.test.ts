import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bandColumns } from './layout.ts';

test('bandColumns: one row while everything fits', () => {
  assert.deepEqual(bandColumns([3, 5, 2]), { rows: 1, cols: [3, 5, 2] });
  assert.deepEqual(bandColumns([16]), { rows: 1, cols: [16] });
});

test('bandColumns: smallest row count whose columns fit', () => {
  // rows=2 → 9+3+2 = 14 ≤ 16
  assert.deepEqual(bandColumns([17, 6, 3]), { rows: 2, cols: [9, 3, 2] });
  // rows=2 → 6+5+4+1+1 = 17 > 16; rows=3 → 4+4+3+1+1 = 13
  assert.deepEqual(bandColumns([12, 10, 8, 2, 1]), { rows: 3, cols: [4, 4, 3, 1, 1] });
});

test('bandColumns: too many boxes → one column each', () => {
  const counts = Array.from({ length: 20 }, (_, i) => (i % 3) + 1);
  const { rows, cols } = bandColumns(counts);
  assert.equal(rows, 3);
  assert.ok(cols.every((c) => c === 1));
});

test('bandColumns: empty and tiny inputs', () => {
  assert.deepEqual(bandColumns([]), { rows: 1, cols: [] });
  assert.deepEqual(bandColumns([1]), { rows: 1, cols: [1] });
});
