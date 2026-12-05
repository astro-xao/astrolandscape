import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { z } from 'astro/zod';
import spdxIds from 'spdx-license-ids' with { type: 'json' };
import spdxExceptions from 'spdx-exceptions' with { type: 'json' };

const SPDX = new Set<string>(spdxIds);
const SPDX_EXCEPTIONS = new Set<string>(spdxExceptions);
export const CLOSED_LICENSES = ['Proprietary', 'Freeware'] as const;

/** Problems with a license expression, given the project's source state; [] when valid. */
export function licenseProblems(license: string, source: 'open' | 'available' | 'closed'): string[] {
  if (source === 'closed') {
    return CLOSED_LICENSES.includes(license as any) || license.startsWith('LicenseRef-')
      ? []
      : [`closed-source license must be ${CLOSED_LICENSES.join(' / ')} or LicenseRef-*`];
  }
  const tokens = license.replace(/[()]/g, ' ').split(/\s+/).filter(Boolean);
  const problems: string[] = [];
  tokens.forEach((t, i) => {
    if (['AND', 'OR', 'WITH'].includes(t)) return;
    if (tokens[i - 1] === 'WITH') {
      if (!SPDX_EXCEPTIONS.has(t)) problems.push(`unknown SPDX exception "${t}"`);
    } else if (t.startsWith('LicenseRef-')) {
      if (source === 'open') problems.push(`open-source license must be an SPDX id, not "${t}" (use source: available)`);
    } else if (!SPDX.has(t)) {
      problems.push(
        /^(A|L)?GPL-\d\.\d\+?$|\+$/.test(t)
          ? `"${t}" is a deprecated SPDX id — use the -only or -or-later form (check the source headers)`
          : `unknown SPDX id "${t}"`,
      );
    }
  });
  return problems;
}

const localized = z.object({ en: z.string().min(1), zh: z.string().min(1) });
const slugId = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const AUDIENCES = ['research', 'observatory', 'amateur', 'education'] as const;
export const WAVELENGTHS = ['optical', 'infrared', 'radio', 'high-energy', 'gw', 'multi'] as const;
export const PLATFORMS = ['linux', 'macos', 'windows', 'web', 'android', 'ios'] as const;
export const MATURITIES = ['prototype', 'beta', 'production'] as const;
export const GAP_PRIORITIES = ['p0', 'p1', 'p2', 'covered'] as const;

const rustGapSchema = z.object({
  priority: z.enum(GAP_PRIORITIES),
  summary: localized,
});

const categories = defineCollection({
  loader: file('data/categories.yaml'),
  schema: z.object({
    name: localized,
    short: localized, // compact label for the sky chart
    description: localized,
    subcategories: z
      .array(
        z.object({
          id: slugId,
          name: localized,
          standards: z.array(z.string()).optional(),
          rustGap: rustGapSchema.optional(),
        }),
      )
      .min(1),
  }),
});

// One bilingual YAML file per project: data/projects/<slug>.yaml (entry id = slug).
const projects = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './data/projects' }),
  schema: z
    .object({
      name: z.string().min(1),
      category: slugId,
      subcategory: slugId,
      // open: OSI license · available: source published under a non-open license · closed: no source
      source: z.enum(['open', 'available', 'closed']),
      repo: z.url().optional(),
      homepage: z.url().optional(),
      license: z.string().min(1),
      languages: z.array(z.string()).default([]),
      platforms: z.array(z.enum(PLATFORMS)).default([]),
      standards: z.array(z.string()).default([]),
      replaces: z.array(slugId).default([]),
      bindings: z.array(z.string()).default([]),
      maturity: z.enum(MATURITIES).optional(),
      ascl: z.string().regex(/^\d{4}\.\d{3}$/).optional(),
      tags: z
        .object({
          audience: z.array(z.enum(AUDIENCES)).default([]),
          wavelength: z.array(z.enum(WAVELENGTHS)).default([]),
        })
        .default({ audience: [], wavelength: [] }),
      description: localized,
      archived: z.boolean().default(false),
    })
    .superRefine((p, ctx) => {
      // repo is optional even for open source (tarball-only projects like WCSLIB); such projects aren't scored.
      if (!p.repo && !p.homepage) {
        ctx.addIssue({ code: 'custom', path: ['homepage'], message: 'a project needs a repo or a homepage' });
      }
      if (p.source !== 'closed' && p.languages.length === 0) {
        ctx.addIssue({ code: 'custom', path: ['languages'], message: 'languages is required when source is published' });
      }
      if (p.license.includes('__TODO__')) return; // reported as an unfinished draft
      for (const message of licenseProblems(p.license, p.source)) {
        ctx.addIssue({ code: 'custom', path: ['license'], message });
      }
    }),
});

// Raw health metrics written by `npm run metrics` (data/metrics/<slug>.json, id = project slug).
// Shape mirrors RawMetrics in src/lib/score.ts; scores are computed at build time.
const nullableNumber = z.number().nullable();
const metrics = defineCollection({
  loader: glob({ pattern: '*.json', base: './data/metrics' }),
  schema: z.object({
    slug: z.string(),
    repo: z.string(),
    fetchedAt: z.string(),
    stars: z.number(),
    forks: z.number(),
    archived: z.boolean(),
    pushedAt: z.string(),
    createdAt: z.string(),
    ownerType: z.enum(['User', 'Organization']),
    commits90: z.number(),
    commits365: z.number(),
    lastReleaseAt: z.string().nullable(),
    issuesSampled: z.number(),
    issueResponseDays: nullableNumber,
    prsSampled: z.number(),
    prMergeRate: nullableNumber,
    prMedianMergeDays: nullableNumber,
    contributors: nullableNumber,
    topContributorShare: nullableNumber,
  }),
});

export const collections = { categories, projects, metrics };
