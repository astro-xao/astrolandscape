import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decay, logScale, scoreProject, type RawMetrics } from './score.ts';

const NOW = Date.parse('2026-12-01T00:00:00Z');
const daysAgo = (d: number) => new Date(NOW - d * 86400_000).toISOString();

/** A large, busy, org-owned community project (Astropy-like). */
const flagship: RawMetrics = {
  slug: 'flagship',
  repo: 'org/flagship',
  fetchedAt: daysAgo(0),
  stars: 5000,
  forks: 1800,
  archived: false,
  pushedAt: daysAgo(1),
  createdAt: daysAgo(12 * 365),
  ownerType: 'Organization',
  commits90: 300,
  commits365: 1200,
  lastReleaseAt: daysAgo(30),
  issuesSampled: 25,
  issueResponseDays: 1,
  prsSampled: 25,
  prMergeRate: 0.8,
  prMedianMergeDays: 4,
  contributors: 400,
  topContributorShare: 0.15,
};

/** A small but well-kept low-level library: few stars, steady releases, a couple of maintainers. */
const nicheMaintained: RawMetrics = {
  ...flagship,
  slug: 'niche',
  stars: 70,
  forks: 25,
  commits90: 15,
  commits365: 60,
  lastReleaseAt: daysAgo(60),
  issuesSampled: 6,
  issueResponseDays: 5,
  prsSampled: 5,
  prMergeRate: 0.8,
  prMedianMergeDays: 7,
  contributors: 8,
  topContributorShare: 0.6,
};

/** A popular single-author repo that went quiet three years ago. */
const abandonedPopular: RawMetrics = {
  ...flagship,
  slug: 'abandoned',
  stars: 3000,
  forks: 600,
  pushedAt: daysAgo(3 * 365),
  ownerType: 'User',
  commits90: 0,
  commits365: 0,
  lastReleaseAt: daysAgo(3 * 365),
  issueResponseDays: 60,
  prMergeRate: 0.1,
  prMedianMergeDays: null,
  contributors: 3,
  topContributorShare: 0.95,
};

test('scales hit their anchors', () => {
  assert.equal(logScale(0, 100), 0);
  assert.equal(logScale(100, 100), 100);
  assert.equal(logScale(1e6, 100), 100);
  assert.equal(decay(1, 2, 90), 100);
  assert.equal(decay(90, 2, 90), 0);
  assert.ok(decay(10, 2, 90) > decay(30, 2, 90));
});

test('ranking follows common sense: flagship > niche maintained > abandoned popular', () => {
  const f = scoreProject(flagship, { now: NOW }).health;
  const n = scoreProject(nicheMaintained, { now: NOW }).health;
  const a = scoreProject(abandonedPopular, { now: NOW }).health;
  assert.ok(f > n && n > a, `expected ${f} > ${n} > ${a}`);
  assert.ok(f >= 85, `flagship should score high, got ${f}`);
});

test('a maintained niche library beats a stale popular one despite 40x fewer stars', () => {
  const n = scoreProject(nicheMaintained, { now: NOW });
  const a = scoreProject(abandonedPopular, { now: NOW });
  assert.ok(n.health >= 55, `niche maintained should be healthy, got ${n.health}`);
  assert.ok(a.dimensions.adoption! > n.dimensions.adoption!);
  assert.ok(n.health > a.health);
});

test('stale and archived projects are flagged and capped', () => {
  const a = scoreProject(abandonedPopular, { now: NOW });
  assert.deepEqual(a.flags, ['stale']);
  assert.ok(a.health <= 30);
  const archived = scoreProject({ ...flagship, archived: true }, { now: NOW });
  assert.ok(archived.flags.includes('archived'));
  assert.ok(archived.health <= 30);
});

test('missing data is left out, not counted as zero', () => {
  const sparse: RawMetrics = {
    ...nicheMaintained,
    issuesSampled: 0,
    issueResponseDays: null,
    prsSampled: 0,
    prMergeRate: null,
    prMedianMergeDays: null,
  };
  const s = scoreProject(sparse, { now: NOW });
  assert.ok(s.dimensions.community !== undefined, 'contributors alone still yield a community score');
  assert.ok(Math.abs(s.health - scoreProject(nicheMaintained, { now: NOW }).health) <= 10);
});

test('ASCL entry adds the academic dimension; absence does not penalize', () => {
  const without = scoreProject(nicheMaintained, { now: NOW });
  const withAscl = scoreProject(nicheMaintained, { now: NOW, ascl: '1304.002' });
  assert.equal(without.dimensions.academic, undefined);
  assert.equal(withAscl.dimensions.academic, 100);
  assert.ok(withAscl.health >= without.health);
});
