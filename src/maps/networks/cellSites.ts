// ISED spectrum-licence sites, scraped by vendor/canadadatamapper
// (datascrapers/ised/cell-sites) and synced to /data/canada/cell-sites.

export const CELL_SITE_CLUSTER_RADIUS = 52
export const CELL_SITES_URL = '/data/canada/cell-sites/cell-sites.geojson.gz'
export const CELL_SITES_MANIFEST_URL = '/data/canada/cell-sites/manifest.json'

export type CellSiteProperties = {
  province: string | null
  location: string | null
  /** `O` outdoor, `I` indoor. */
  siteTypes: string[]
  /** As filed: `T` tower and `R` rooftop are clear; others are not decoded. */
  structureTypes: string[]
  heightM: number | null
  lastChanged: string | null
  operators: string[]
  technologies: string[]
  /** ISED licence_category codes. */
  bands: string[]
  records: number
  byOperator: Record<string, { technologies: string[]; bands: string[] }>
}

export type CellSiteFeature = GeoJSON.Feature<GeoJSON.Point, CellSiteProperties>
export type CellSiteCollection = GeoJSON.FeatureCollection<GeoJSON.Point, CellSiteProperties>

export type CellSitesManifest = {
  sites?: number
  attribution?: string
  caveat?: string
  source?: { extractDate?: string | null; pageUrl?: string }
  operators?: Record<string, number>
  output?: { bytes?: number }
}

export type CellSiteOperatorGroup = {
  id: string
  label: string
  color: [number, number, number]
}

/** Order is draw priority: a shared mast takes the colour of the first visible group. */
export const CELL_SITE_OPERATOR_GROUPS: CellSiteOperatorGroup[] = [
  { id: 'Bell', label: 'Bell', color: [0, 84, 166] },
  { id: 'TELUS', label: 'TELUS', color: [102, 51, 153] },
  { id: 'Rogers', label: 'Rogers', color: [218, 41, 28] },
  { id: 'Vidéotron', label: 'Vidéotron', color: [234, 179, 8] },
  { id: 'Freedom', label: 'Freedom', color: [234, 88, 12] },
  { id: 'SaskTel', label: 'SaskTel', color: [22, 163, 74] },
  { id: 'Eastlink', label: 'Eastlink', color: [8, 145, 178] },
  { id: 'other', label: 'Other licensees', color: [100, 116, 139] },
]

const NAMED_GROUPS = new Set(CELL_SITE_OPERATOR_GROUPS.map((group) => group.id).filter((id) => id !== 'other'))

export function operatorGroupId(operator: string) {
  return NAMED_GROUPS.has(operator) ? operator : 'other'
}

export type SiteFilter = {
  province?: string
  technology?: string
  band?: string
  structure?: string
  siteType?: string
}

/** Match radio details within one licence holder. A shared tower cannot lend
 * another operator a band or technology, even in the Other licensees group. */
export function visibleGroupsAtSite(properties: CellSiteProperties, visible: ReadonlySet<string>, filter?: SiteFilter) {
  if (filter?.province && properties.province !== filter.province) return []
  if (filter?.structure && !properties.structureTypes?.includes(filter.structure)) return []
  if (filter?.siteType && !properties.siteTypes?.includes(filter.siteType)) return []
  const present = new Set<string>()
  for (const operator of properties.operators) {
    const group = operatorGroupId(operator)
    if (!visible.has(group)) continue
    const detail = properties.byOperator?.[operator] ?? (properties.operators.length === 1 ? properties : undefined)
    if (filter?.technology && !detail?.technologies?.includes(filter.technology)) continue
    if (filter?.band && !detail?.bands?.includes(filter.band)) continue
    present.add(group)
  }
  return CELL_SITE_OPERATOR_GROUPS.filter((group) => present.has(group.id))
}

export function siteBandCounts(groups: readonly string[]) {
  return CELL_SITE_OPERATOR_GROUPS.map((group) => (groups.includes(group.id) ? 1 : 0))
}

/** Count the very same wedges used by the pie markers, including shared sites. */
export function selectCellSites(
  collection: CellSiteCollection | null,
  visible: ReadonlySet<string>,
  filter?: SiteFilter,
) {
  const counts = new Map<string, number>()
  const sites: CellSiteFeature[] = []
  if (collection && visible.size) {
    for (const feature of collection.features) {
      const groups = visibleGroupsAtSite(feature.properties, visible, filter)
      if (!groups.length) continue
      sites.push(feature)
      for (const { id } of groups) counts.set(id, (counts.get(id) ?? 0) + 1)
    }
  }
  return { sites, counts }
}

/** Wedge colours for MapPieClusterLayer, in CELL_SITE_OPERATOR_GROUPS order. */
export const CELL_SITE_BAND_COLORS = CELL_SITE_OPERATOR_GROUPS.map(
  ({ color }) => `#${color.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`,
)

/**
 * Pre-aggregated pie input: each site counts once (`count`, the donut's centre
 * number) and adds one to every visible group on its mast (`bandCounts`), so a
 * shared mast contributes a wedge to each operator on it. MapLibre stringifies
 * nested properties, so detail lookups go through `siteIndex` into `sites`.
 */
export function cellSitePieData(
  sites: readonly CellSiteFeature[],
  visible: ReadonlySet<string>,
  filter?: SiteFilter,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: sites.map((site, siteIndex) => {
      const groups = visibleGroupsAtSite(site.properties, visible, filter)
      return {
        type: 'Feature',
        geometry: site.geometry,
        properties: {
          siteIndex,
          count: 1,
          bandCounts: siteBandCounts(groups.map((group) => group.id)),
          color: CELL_SITE_BAND_COLORS[CELL_SITE_OPERATOR_GROUPS.indexOf(groups[0])],
          spiderTitle: site.properties.operators.join(' · '),
          spiderSubtitle: [site.properties.location, site.properties.technologies.join(', ')]
            .filter(Boolean)
            .join(' · '),
        },
      }
    }),
  }
}

/** Sites per group, counting a shared mast once for each group on it. */
export function countSitesByGroup(manifest: CellSitesManifest | null) {
  const counts = new Map<string, number>()
  for (const [operator, sites] of Object.entries(manifest?.operators ?? {})) {
    const id = operatorGroupId(operator)
    counts.set(id, (counts.get(id) ?? 0) + sites)
  }
  return counts
}

const STRUCTURE_LABELS: Record<string, string> = { T: 'Tower', R: 'Rooftop' }
const SITE_TYPE_LABELS: Record<string, string> = { O: 'Outdoor', I: 'Indoor' }

export const cellSiteTypeText = (properties: CellSiteProperties) =>
  properties.siteTypes.map((code) => SITE_TYPE_LABELS[code] ?? code).join(' / ')

export const cellSiteStructureText = (properties: CellSiteProperties) =>
  properties.structureTypes.map((code) => STRUCTURE_LABELS[code] ?? code).join(' / ')

/**
 * The snapshot carries no site id, and the filtered list is reordered by the
 * operator chips, so identity comes from the site's own fields: its position,
 * who is on it and where ISED says it is.
 */
export function cellSiteId({ geometry, properties }: CellSiteFeature): string {
  const [longitude, latitude] = geometry.coordinates
  return [`${longitude},${latitude}`, properties.operators.join('+'), properties.location ?? ''].join('|')
}

export function cellSiteTooltipRows(properties: CellSiteProperties): Array<[string, string | number | null]> {
  return [
    ...properties.operators.map((operator): [string, string] => {
      const detail = properties.byOperator[operator]
      return [operator, [detail?.technologies.join(', '), detail?.bands.join(', ')].filter(Boolean).join(' · ')]
    }),
    ['Location', properties.location],
    ['Site', cellSiteTypeText(properties)],
    [
      'Structure',
      [cellSiteStructureText(properties), properties.heightM ? `${properties.heightM} m` : null]
        .filter(Boolean)
        .join(' · ') || null,
    ],
    ['Last changed', properties.lastChanged],
    ['ISED records', properties.records],
  ]
}

/** Derive choices from the public extract, keeping unfamiliar ISED codes intact. */
export function siteFilterChoices(sites: Iterable<CellSiteProperties | undefined>) {
  const fields = [
    ['province', 'Province or territory'],
    ['technology', 'Technology'],
    ['band', 'Spectrum band'],
    ['siteType', 'Site type'],
    ['structure', 'Structure'],
  ] as const
  const values: Record<keyof SiteFilter, Set<string>> = {
    province: new Set(),
    technology: new Set(),
    band: new Set(),
    structure: new Set(),
    siteType: new Set(),
  }
  for (const site of sites) {
    if (!site) continue
    if (site.province) values.province.add(site.province)
    for (const item of site.technologies ?? []) values.technology.add(item)
    for (const item of site.bands ?? []) values.band.add(item)
    for (const item of site.siteTypes ?? []) values.siteType.add(item)
    for (const item of site.structureTypes ?? []) values.structure.add(item)
  }
  return fields.flatMap(([key, label]) => {
    const labels: Record<string, string> =
      key === 'siteType' ? SITE_TYPE_LABELS : key === 'structure' ? STRUCTURE_LABELS : {}
    const options = [...values[key]]
      .filter(Boolean)
      .sort()
      .map((value) => ({ value, label: labels[value] ?? value }))
    return options.length ? [{ key, label, options }] : []
  })
}
