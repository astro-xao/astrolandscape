import { loadLandscape, type Localized, type ProjectView } from './data';

export type RadarStatus = 'covered' | 'emerging' | 'legacy' | 'gap';

export interface ProjectSummary {
  slug: string;
  name: string;
  category: string;
  subcategory: string;
  source: 'open' | 'available' | 'closed';
  license: string;
  languages: string[];
  bindings: string[];
  health: number | null;
  archived: boolean;
  repo: string | null;
  homepage: string | null;
  description: Localized;
}

export interface RadarSubcategory {
  id: string;
  categoryId: string;
  name: Localized;
  total: number;
  rustCount: number;
  closedCount: number;
  availableCount: number;
  fortranCCppCount: number;
  status: RadarStatus;
  rustProjects: ProjectSummary[];
  incumbents: ProjectSummary[];
  standards: string[];
}

export interface RadarCategory {
  id: string;
  name: Localized;
  total: number;
  rustCount: number;
  subcategories: RadarSubcategory[];
}

export interface RadarReplacement {
  modern: ProjectSummary;
  replaces: ProjectSummary[];
}

export interface RadarGapItem {
  categoryId: string;
  subcategoryId: string;
  categoryName: Localized;
  subcategoryName: Localized;
  gapScore: number;
  total: number;
  closedCount: number;
  availableCount: number;
  fortranCCppCount: number;
  standards: string[];
  incumbents: ProjectSummary[];
  rustProjects: ProjectSummary[];
}

export interface RadarTotals {
  projects: number;
  rust: number;
  closed: number;
  available: number;
  fortranCCpp: number;
  gaps: number;
  covered: number;
  emerging: number;
}

export interface RadarView {
  totals: RadarTotals;
  categories: RadarCategory[];
  replacements: RadarReplacement[];
  gaps: RadarGapItem[];
}

const LEGACY_LANGS = new Set(['c', 'c++', 'fortran']);
const HEALTHY_RUST_THRESHOLD = 70;

export const isRustProject = (p: Pick<ProjectView, 'languages'>) =>
  p.languages.some((l) => l.toLowerCase() === 'rust');

const isFortranCCpp = (p: Pick<ProjectView, 'languages'>) =>
  p.languages.some((l) => LEGACY_LANGS.has(l.toLowerCase()));

const isHealthyOpenRust = (p: Pick<ProjectSummary, 'source' | 'archived' | 'health'>) =>
  p.source === 'open' && !p.archived && p.health !== null && p.health >= HEALTHY_RUST_THRESHOLD;

function toSummary(p: ProjectView): ProjectSummary {
  return {
    slug: p.slug,
    name: p.name,
    category: p.category,
    subcategory: p.subcategory,
    source: p.source,
    license: p.license,
    languages: p.languages,
    bindings: p.bindings,
    health: p.health,
    archived: p.archived,
    repo: p.repo,
    homepage: p.homepage,
    description: p.description,
  };
}

function classifyStatus(
  rustProjects: ProjectSummary[],
  fortranCCppCount: number,
  nonOpenCount: number,
): RadarStatus {
  if (rustProjects.some(isHealthyOpenRust)) return 'covered';
  if (rustProjects.length > 0) return 'emerging';
  if (fortranCCppCount > 0 || nonOpenCount > 0) return 'gap';
  return 'legacy';
}

function computeGapScore(
  total: number,
  closedCount: number,
  availableCount: number,
  fortranCCppCount: number,
  rustCount: number,
): number {
  const raw =
    closedCount * 4 +
    availableCount * 3 +
    fortranCCppCount * 2 +
    total * 0.5 +
    (rustCount === 0 ? 3 : 0);
  return Math.round(raw * 10) / 10;
}

function mergeStandards(declared: string[] | undefined, projects: ProjectView[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of declared ?? []) {
    if (!seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  }
  for (const p of projects) {
    for (const s of p.standards) {
      if (!seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    }
  }
  return out;
}

/** Build the 100% auto-computed Rust modernization radar view from validated landscape data. */
export async function loadRadar(): Promise<RadarView> {
  const { categories, projects } = await loadLandscape();
  const bySlug = new Map(projects.map((p) => [p.slug, p]));
  const bySub = new Map<string, ProjectView[]>();
  for (const p of projects) {
    const key = `${p.category}/${p.subcategory}`;
    let list = bySub.get(key);
    if (!list) {
      list = [];
      bySub.set(key, list);
    }
    list.push(p);
  }

  let covered = 0;
  let emerging = 0;
  const gaps: RadarGapItem[] = [];

  const radarCategories: RadarCategory[] = categories.map((cat) => {
    let catTotal = 0;
    let catRust = 0;
    const subcategories: RadarSubcategory[] = cat.subcategories.map((sub) => {
      const subProjects = bySub.get(`${cat.id}/${sub.id}`) ?? [];
      const rustProjects = subProjects.filter(isRustProject).map(toSummary);
      const incumbents = subProjects.filter((p) => !isRustProject(p)).map(toSummary);
      const closedCount = incumbents.filter((p) => p.source === 'closed').length;
      const availableCount = incumbents.filter((p) => p.source === 'available').length;
      const fortranCCppCount = incumbents.filter(isFortranCCpp).length;
      const status = classifyStatus(rustProjects, fortranCCppCount, closedCount + availableCount);
      const standards = mergeStandards(sub.standards, subProjects);

      catTotal += subProjects.length;
      catRust += rustProjects.length;
      if (status === 'covered') covered += 1;
      else if (status === 'emerging') emerging += 1;

      const hasLegacyOrNonOpen = closedCount > 0 || availableCount > 0 || fortranCCppCount > 0;
      if (status !== 'covered' && hasLegacyOrNonOpen) {
        gaps.push({
          categoryId: cat.id,
          subcategoryId: sub.id,
          categoryName: cat.name,
          subcategoryName: sub.name,
          gapScore: computeGapScore(
            subProjects.length,
            closedCount,
            availableCount,
            fortranCCppCount,
            rustProjects.length,
          ),
          total: subProjects.length,
          closedCount,
          availableCount,
          fortranCCppCount,
          standards,
          incumbents,
          rustProjects,
        });
      }

      return {
        id: sub.id,
        categoryId: cat.id,
        name: sub.name,
        total: subProjects.length,
        rustCount: rustProjects.length,
        closedCount,
        availableCount,
        fortranCCppCount,
        status,
        rustProjects,
        incumbents,
        standards,
      };
    });

    return {
      id: cat.id,
      name: cat.name,
      total: catTotal,
      rustCount: catRust,
      subcategories,
    };
  });

  gaps.sort((a, b) => b.gapScore - a.gapScore || b.total - a.total);

  const replacements: RadarReplacement[] = projects
    .filter((p) => p.replaces.length > 0)
    .map((p) => ({
      modern: toSummary(p),
      replaces: p.replaces.map((slug) => toSummary(bySlug.get(slug)!)),
    }));

  const totals: RadarTotals = {
    projects: projects.length,
    rust: projects.filter(isRustProject).length,
    closed: projects.filter((p) => p.source === 'closed').length,
    available: projects.filter((p) => p.source === 'available').length,
    fortranCCpp: projects.filter(isFortranCCpp).length,
    gaps: gaps.length,
    covered,
    emerging,
  };

  return { totals, categories: radarCategories, replacements, gaps };
}
