import { readLabel, readSite } from '../validation'

export interface ComparisonArea {
  name: string
  site: GeoJSON.Polygon
}

export const MAX_AREAS = 6
export const MAX_AREA_NAME = 48
const CURRENT = 'Current site'

// Input rings are closed, valid and have unique corners. Compare their edges
// independent of start point, winding, extra points on a straight edge and hole order.
function boundaryKey(site: GeoJSON.Polygon) {
  return site.coordinates
    .map((ring) => {
      const corners = ring
        .slice(0, -1)
        .filter(([x, y], i, points) => {
          const [a, b] = points[(i + points.length - 1) % points.length]
          const [c, d] = points[(i + 1) % points.length]
          return (x - a) * (d - y) !== (y - b) * (c - x)
        })
        .map((p) => p.join(','))
      const start = corners.indexOf(corners.reduce((a, b) => (a < b ? a : b)))
      const rotated = [...corners.slice(start + 1), ...corners.slice(0, start)]
      if (rotated[0] > rotated[rotated.length - 1]) rotated.reverse()
      return [corners[start], ...rotated].join(';')
    })
    .sort()
    .join('|')
}

function currentArea(areas: ComparisonArea[], site: GeoJSON.Polygon) {
  if (!areas.length) return undefined
  const key = boundaryKey(site)
  return areas.find((area) => boundaryKey(area.site) === key)
}

export function areaName(value: unknown, areas: ComparisonArea[], editing?: ComparisonArea) {
  const name = readLabel(value, 'comparison area name', MAX_AREA_NAME)
  const key = name.toLowerCase()
  if (key === CURRENT.toLowerCase() || areas.some((area) => area !== editing && area.name.toLowerCase() === key))
    throw new Error('Choose a different area name. This one is already in use.')
  return name
}

export function readComparisonAreas(value: unknown): ComparisonArea[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_AREAS) throw new Error(`Use up to ${MAX_AREAS} comparison areas.`)
  const areas: ComparisonArea[] = []
  for (const item of value) {
    const name = areaName(item?.name, areas)
    const site = readSite(item?.site)
    if (currentArea(areas, site)) throw new Error('Use a different boundary for each comparison area.')
    areas.push({ name, site })
  }
  return areas
}

export function comparisonSites(areas: ComparisonArea[], site: GeoJSON.Polygon) {
  const selected = currentArea(areas, site)
  const saved = areas.map((area) => ({ ...area, current: selected === area }))
  return selected ? saved : [{ name: CURRENT, site, current: true }, ...saved]
}
