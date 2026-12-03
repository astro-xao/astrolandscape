/**
 * Health score: pure functions from raw metrics (data/metrics/<slug>.json) to 0–100 scores.
 * No Astro imports, so `npm test` can exercise it directly.
 *
 * Design choices:
 * - Stars are compressed (log) and carry a small share of the total, so niche but well-kept
 *   low-level libraries are not punished for having a small audience.
 * - A dimension with no data is left out and the remaining weights are renormalized, rather
 *   than counting it as zero.
 * - Academic is a bonus-only signal for now (an ASCL entry). Projects without one simply don't
 *   have that dimension; ADS citations are planned to replace it.
 */

export interface RawMetrics {
  slug: string;
  repo: string; // owner/name on GitHub
  fetchedAt: string;
  stars: number;
  forks: number;
  archived: boolean;
  pushedAt: string;
  createdAt: string;
  ownerType: 'User' | 'Organization';
  commits90: number;
  commits365: number;
  lastReleaseAt: string | null;
  issuesSampled: number;
  issueResponseDays: number | null; // median days to first reply by someone other than the author
  prsSampled: number;
  prMergeRate: number | null; // merged / sampled PRs older than 14 days
  prMedianMergeDays: number | null;
  contributors: number | null;
  topContributorShare: number | null; // top contributor's share of commits (bus-factor proxy)
}

export type Dimension = 'activity' | 'community' | 'adoption' | 'academic' | 'sustainability';

export const WEIGHTS: Record<Dimension, number> = {
  activity: 0.3,
  community: 0.2,
  adoption: 0.2,
  sustainability: 0.2,
  academic: 0.1,
};

export interface Score {
  health: number;
  dimensions: Partial<Record<Dimension, number>>;
  /** stale: no push for 2+ years; archived: archived on GitHub. */
  flags: Array<'stale' | 'archived'>;
  fetchedAt: string;
}

const DAY = 24 * 3600_000;
const clamp = (x: number) => Math.max(0, Math.min(100, x));

/** 0 at `zero`, 100 at `full`, on a log scale (for counts like stars or commits). */
export const logScale = (x: number, full: number, zero = 0) =>
  clamp((100 * Math.log10(1 + Math.max(0, x - zero))) / Math.log10(1 + full - zero));

/** 100 at or below `best`, 0 at or above `worst`, log-interpolated (for durations in days). */
export const decay = (days: number, best: number, worst: number) =>
  clamp((100 * Math.log(worst / Math.max(days, best))) / Math.log(worst / best));

/** Weighted mean of the parts that exist; null when none do. */
function blend(parts: Array<[number | null, number]>): number | null {
  const present = parts.filter((p): p is [number, number] => p[0] !== null);
  const w = present.reduce((s, [, w]) => s + w, 0);
  return w ? present.reduce((s, [v, wt]) => s + v * wt, 0) / w : null;
}

export function scoreProject(m: RawMetrics, opts: { ascl?: string; now?: number } = {}): Score {
  const now = opts.now ?? Date.now();
  const daysSince = (iso: string) => (now - Date.parse(iso)) / DAY;

  const activity = blend([
    [logScale(m.commits90, 60), 0.45],
    [m.lastReleaseAt ? decay(daysSince(m.lastReleaseAt), 90, 1095) : decay(daysSince(m.pushedAt), 30, 730) * 0.5, 0.35],
    [m.issuesSampled >= 3 && m.issueResponseDays !== null ? decay(m.issueResponseDays, 2, 90) : null, 0.2],
  ]);

  const community = blend([
    [m.contributors !== null ? logScale(m.contributors, 60, 1) : null, 0.5],
    [m.prsSampled >= 3 && m.prMergeRate !== null ? 100 * m.prMergeRate : null, 0.3],
    [m.prMedianMergeDays !== null && m.prsSampled >= 3 ? decay(m.prMedianMergeDays, 3, 120) : null, 0.2],
  ]);

  const adoption = blend([
    [logScale(m.stars, 5000), 0.6],
    [logScale(m.forks, 1000), 0.4],
  ]);

  const ageYears = daysSince(m.createdAt) / 365;
  const sustainability = blend([
    [clamp((ageYears / 6) * 100), 0.35],
    [m.topContributorShare !== null ? clamp(((0.97 - m.topContributorShare) / (0.97 - 0.4)) * 100) : null, 0.4],
    [m.ownerType === 'Organization' ? 100 : 40, 0.25],
  ]);

  const academic = opts.ascl ? 100 : null;

  const dimensions: Partial<Record<Dimension, number>> = {};
  for (const [k, v] of Object.entries({ activity, community, adoption, sustainability, academic }) as [Dimension, number | null][]) {
    if (v !== null) dimensions[k] = Math.round(v);
  }

  let health = blend((Object.keys(dimensions) as Dimension[]).map((k) => [dimensions[k]!, WEIGHTS[k]])) ?? 0;
  const flags: Score['flags'] = [];
  if (m.archived) flags.push('archived');
  if (daysSince(m.pushedAt) > 730) flags.push('stale');
  if (flags.length) health = Math.min(health, 30); // dormant projects can't look healthy on reputation alone

  return { health: Math.round(health), dimensions, flags, fetchedAt: m.fetchedAt };
}
