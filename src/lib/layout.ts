/**
 * Map layout: how many rows of tiles each band of subcategory boxes uses.
 *
 * A band lays its boxes side by side with equal height, so each box is `rows` tiles tall and
 * ceil(n / rows) tiles wide. `bandColumns` picks the smallest `rows` whose boxes still fit in
 * `width` tile widths, which keeps bands as short as possible without spilling onto a second
 * line of boxes on a wide screen. Each box also costs `boxCost` tile widths of padding, border
 * and gap. Defaults match a 1440px window: the boxes area is 1281px, a tile column 78.4px.
 * Bands that can't fit at any height get one row per tile of the biggest box.
 */
export function bandColumns(counts: number[], width = 16.25, boxCost = 0.25): { rows: number; cols: number[] } {
  const most = Math.max(1, ...counts);
  const cost = (rows: number) => counts.reduce((k, n) => k + Math.ceil(n / rows) + boxCost, 0);
  let rows = 1;
  while (rows < most && cost(rows) > width) rows++;
  return { rows, cols: counts.map((n) => Math.ceil(n / rows)) };
}
