import type { Place } from '@/lib/mapApps/places'
import {
  CELL_SITE_BAND_COLORS,
  CELL_SITE_OPERATOR_GROUPS,
  siteBandCounts,
  visibleGroupsAtSite,
  siteFilterChoices,
  type CellSiteProperties,
  type SiteFilter,
} from '@/maps/networks/cellSites'

const all = new Set(CELL_SITE_OPERATOR_GROUPS.map((o) => o.id))
type SitePlace = Place & { site?: CellSiteProperties; operatorGroups?: string[] }

function symbol(operatorGroups: string[]) {
  const legendOrder = CELL_SITE_OPERATOR_GROUPS.findIndex((o) => o.id === operatorGroups[0])
  return {
    operatorGroups,
    legendOrder,
    legendLabel: CELL_SITE_OPERATOR_GROUPS[legendOrder]?.label,
    color: CELL_SITE_BAND_COLORS[legendOrder],
  }
}

/** Separate technical fields from searchable strings. Only the histogram reaches native MapLibre. */
export function siteMetadata(attrs: Record<string, unknown>) {
  const site = attrs as CellSiteProperties
  const groups = Array.isArray(site.operators) ? visibleGroupsAtSite(site, all) : []
  return { site, ...symbol(groups.map((group) => group.id)) }
}

export function networkChoices(places: SitePlace[]) {
  return siteFilterChoices(places.map((p) => p.site))
}

export function filterNetworkSites(places: SitePlace[], hidden: string[], filter: SiteFilter) {
  if (!hidden.length && !Object.values(filter).some(Boolean)) return places
  const visible = new Set([...all].filter((id) => !hidden.includes(id)))
  const rows: SitePlace[] = []
  for (const p of places) {
    if (!p.site || !Array.isArray(p.site.operators)) continue
    const groups = visibleGroupsAtSite(p.site, visible, filter).map((g) => g.id)
    if (!groups.length) continue
    const unchanged =
      groups.length === p.operatorGroups?.length && groups.every((id, i) => id === p.operatorGroups?.[i])
    rows.push(unchanged ? p : { ...p, ...symbol(groups) })
  }
  return rows
}

/** Count every visible wedge, including operators that share a site with a higher-priority group. */
export function matchingSiteCounts(rows: readonly SitePlace[]) {
  const counts = new Map<string, number>()
  for (const { operatorGroups } of rows) {
    for (const id of operatorGroups ?? []) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
}

/** A shared mast gets every matching wedge but still counts as just one feature. */
export function applyNetworkBands(collection: GeoJSON.FeatureCollection, rows: readonly SitePlace[]) {
  for (const f of collection.features) {
    const props = f.properties
    if (!props) continue
    const counts = siteBandCounts(rows[props.row]?.operatorGroups ?? [])
    for (let i = 0; i < counts.length; i++) props['site' + i] = counts[i]
  }
}
