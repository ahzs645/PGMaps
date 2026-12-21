import type { ProjectPackage } from './projectTypes'

const FEATURED_PROJECT_SLUGS = [
  'flight-paths',
  'prince-george-census',
  'canada-administrative-divisions',
  'echoscreen-climate-health',
  'score-preset-pedestrian-network-study-mi',
  'where-is-north-bc',
  'nechako-watershed-research-portal',
  'fallout',
  'msp',
  'wait-times',
  'roadless-areas-bc-ecoregions',
  'bc-big-tree-registry',
  'inaturalist-species-at-risk-bc',
  'inaturalist-species-at-risk-live-bc',
  'air-quality-bylaws-bc',
  'fine-particulate-matter-bc',
  'ground-level-ozone-bc',
  'nitrogen-dioxide-bc',
  'sulphur-dioxide-bc',
  'lidarbc-data-availability',
  'bc-population-distribution',
  'grizzly-bear-conservation-bc',
  'invasive-species-bc',
  'municipal-solid-waste-bc',
] as const

export const FEATURED_PROJECT_ORDER = new Map<string, number>(
  FEATURED_PROJECT_SLUGS.map((slug, index) => [slug, index]),
)

/** Catalog-only folders: members keep their original packages and URLs. */
export interface ProjectCollection {
  slug: string
  title: string
  description: string
  projectSlugs: readonly string[]
}

export const PROJECT_COLLECTIONS: readonly ProjectCollection[] = [
  {
    slug: 'example',
    title: 'example',
    description:
      'Compare story-map designs on desktop and mobile: six focused interaction demos and four editorial presentations of the same geography story, a recreation of The Diverse Prague, and a native editorial toolkit.',
    projectSlugs: [
      'example-docked',
      'example-slides',
      'example-scrolly',
      'example-comparison',
      'example-relationships',
      'example-hierarchy',
      'example-sidecar-docked',
      'example-sidecar-floating',
      'example-sidecar-slideshow',
      'example-sidecar-mixed',
      'example-prague',
      'example-native-editorial',
    ],
  },
  {
    slug: 'bc-climate-health',
    title: 'B.C. Climate & Health',
    description:
      'Explore climate vulnerability and projections across B.C., the Northern Health resilience narrative, and EchoScreen climate-health maps.',
    projectSlugs: [
      'northern-health-climate-resilience',
      'echoscreen-climate-health',
      'climate-vulnerability',
      'bc-climate-mean-temperature',
      'bc-climate-mean-daily-maximum',
      'bc-climate-mean-daily-minimum',
      'bc-climate-hottest-day',
      'bc-climate-coldest-night',
      'bc-climate-days-above-29c',
      'bc-climate-days-above-32c',
      'bc-climate-nights-above-18c',
      'bc-climate-cooling-degree-days',
      'bc-climate-heating-degree-days',
      'bc-climate-frost-days',
      'bc-climate-frost-free-season',
      'bc-climate-ice-days',
      'bc-climate-annual-precipitation',
      'bc-climate-seasonal-precipitation',
      'bc-climate-precipitation-as-snow',
      'bc-climate-wettest-day',
      'bc-climate-wettest-five-days',
    ],
  },
]

export function getProjectCollection(slug: string | null | undefined) {
  return PROJECT_COLLECTIONS.find((collection) => collection.slug === slug)
}

export function getCollectionForProject(slug: string) {
  return PROJECT_COLLECTIONS.find((collection) => collection.projectSlugs.includes(slug))
}

export function collectionHref(slug: string) {
  return `/projects?collection=${encodeURIComponent(slug)}`
}

/** A stable parent destination, including direct links and refreshed projects. */
export function projectCatalogDestination(projectSlug: string | null | undefined) {
  const collection = projectSlug ? getCollectionForProject(projectSlug) : undefined
  return {
    href: collection ? collectionHref(collection.slug) : '/projects',
    label: collection ? `Back to ${collection.title}` : 'All projects',
    ariaLabel: collection ? `Back to ${collection.title}` : 'Back to all projects',
  }
}

export function collectionMembers<T extends { slug: string }>(collection: ProjectCollection, projects: readonly T[]) {
  const bySlug = new Map(projects.map((project) => [project.slug, project]))
  return collection.projectSlugs.flatMap((slug) => {
    const project = bySlug.get(slug)
    return project ? [project] : []
  })
}

export interface ProjectCollectionSummary {
  collection: ProjectCollection
  count: number
  total: number
}

export function summarizeCollections(
  projects: readonly ProjectPackage[],
  matches: readonly ProjectPackage[],
): ProjectCollectionSummary[] {
  return PROJECT_COLLECTIONS.map((collection) => ({
    collection,
    count: collectionMembers(collection, matches).length,
    total: collectionMembers(collection, projects).length,
  })).filter(({ count }) => count > 0)
}
