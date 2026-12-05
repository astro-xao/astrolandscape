import {
  loadLandscape,
  type Localized,
  type Maturity,
  type ProjectView,
  type RustGap,
  type RustGapPriority,
} from './data';

export type RadarStatus = 'covered' | 'emerging' | 'legacy' | 'gap';
export type GapPriority = Exclude<RustGapPriority, 'covered'>;

export interface ProjectSummary {
  slug: string;
  name: string;
  category: string;
  subcategory: string;
  source: 'open' | 'available' | 'closed';
  license: string;
  languages: string[];
  bindings: string[];
  maturity: Maturity | null;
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
  status: RadarStatus;
  rustProjects: ProjectSummary[];
  incumbents: ProjectSummary[];
  standards: string[];
  rustGap: RustGap | null;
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
  priority: GapPriority;
  summary: Localized;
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
  p0Gaps: number;
  p1Gaps: number;
  p2Gaps: number;
  covered: number;
}

export interface RadarView {
  totals: RadarTotals;
  categories: RadarCategory[];
  replacements: RadarReplacement[];
  gaps: RadarGapItem[];
}

const LEGACY_LANGS = new Set(['c', 'c++', 'fortran']);
const PRIORITY_ORDER: Record<GapPriority, number> = { p0: 0, p1: 1, p2: 2 };

export const isRustProject = (p: Pick<ProjectView, 'languages'>) =>
  p.languages.some((l) => l.toLowerCase() === 'rust');

const isFortranCCpp = (p: Pick<ProjectView, 'languages'>) =>
  p.languages.some((l) => LEGACY_LANGS.has(l.toLowerCase()));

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
    maturity: p.maturity,
    health: p.health,
    archived: p.archived,
    repo: p.repo,
    homepage: p.homepage,
    description: p.description,
  };
}

function classifyStatus(rustProjects: ProjectSummary[], rustGap: RustGap | null): RadarStatus {
  if (rustGap?.priority === 'covered') return 'covered';
  if (rustGap?.priority === 'p0') return 'gap';
  const hasOpenRust = rustProjects.some((p) => p.source === 'open');
  if (rustGap && (rustGap.priority === 'p1' || rustGap.priority === 'p2') && !hasOpenRust) return 'gap';
  if (rustProjects.length > 0) {
    const hasHealthyOpen = rustProjects.some((p) => p.source === 'open' && p.health !== null && p.health >= 70);
    if (hasHealthyOpen && !rustGap) return 'covered';
    return 'emerging';
  }
  return 'legacy';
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

/** Build the Rust modernization radar view from the validated landscape. */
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
  let p0Gaps = 0;
  let p1Gaps = 0;
  let p2Gaps = 0;
  const gaps: RadarGapItem[] = [];

  const radarCategories: RadarCategory[] = categories.map((cat) => {
    let catTotal = 0;
    let catRust = 0;
    const subcategories: RadarSubcategory[] = cat.subcategories.map((sub) => {
      const subProjects = bySub.get(`${cat.id}/${sub.id}`) ?? [];
      const rustProjects = subProjects.filter(isRustProject).map(toSummary);
      const incumbents = subProjects.filter((p) => !isRustProject(p)).map(toSummary);
      const rustGap = sub.rustGap ?? null;
      const status = classifyStatus(rustProjects, rustGap);
      const standards = mergeStandards(sub.standards, subProjects);

      catTotal += subProjects.length;
      catRust += rustProjects.length;
      if (status === 'covered') covered += 1;

      if (rustGap && rustGap.priority !== 'covered') {
        if (rustGap.priority === 'p0') p0Gaps += 1;
        else if (rustGap.priority === 'p1') p1Gaps += 1;
        else if (rustGap.priority === 'p2') p2Gaps += 1;
        gaps.push({
          categoryId: cat.id,
          subcategoryId: sub.id,
          categoryName: cat.name,
          subcategoryName: sub.name,
          priority: rustGap.priority,
          summary: rustGap.summary,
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
        status,
        rustProjects,
        incumbents,
        standards,
        rustGap,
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

  gaps.sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);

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
    p0Gaps,
    p1Gaps,
    p2Gaps,
    covered,
  };

  return { totals, categories: radarCategories, replacements, gaps };
}
