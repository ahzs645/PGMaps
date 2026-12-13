import type { History, Site } from './model'

export function materialZones(areas: Record<string, number>, area: number, floor = 5, share = 0.01) {
  return Object.keys(areas)
    .filter((code) => areas[code] > Math.max(floor, area * share))
    .sort()
}

// Necessary and sufficient for any single non-negative area cutoff to recover this field.
// Work on the stored overlaps only. An absent code can also reflect a source or precision issue.
export function cutoffFit(attribute: string[], areas: Record<string, number>) {
  const included = new Set(attribute)
  if (attribute.some((k) => !Object.prototype.hasOwnProperty.call(areas, k) || !(areas[k] > 0))) return 'absent'
  const omitted = Object.keys(areas).filter((k) => !included.has(k))
  return Math.min(...attribute.map((k) => areas[k])) <= Math.max(0, ...omitted.map((k) => areas[k]))
    ? 'order'
    : 'possible'
}

export function zoningOptions(site: Site, history: History, date: string) {
  const layer = site.overlays.find((o) => o.id === 'zoning' && (o.status === 'mapped' || o.status === 'review'))
  const options = new Map<string, Set<string>>()
  function include(code: string, source: string) {
    const list = options.get(code) ?? new Set<string>()
    list.add(source)
    options.set(code, list)
  }
  const city = site.cityZoning
  for (const l of layer?.labels ?? []) if (l.squareMetres > 0.01) include(l.name, 'Assessment footprint')
  for (const code of city?.mapped ?? []) include(code, 'City footprint')
  for (const code of city?.attribute ?? []) include(code, 'Cadastral field')
  // Only a reviewed, conflicting footprint can add a proposed destination. A PID history hit is insufficient.
  for (const o of site.overlays) {
    if (o.status !== 'review' || !o.zoneDiscrepancy?.length) continue
    const exhibit = history.exhibits.find(
      (e) => o.id === 'zoning-exhibit-' + e.number + '-' + e.expected && e.adopted <= date,
    )
    if (exhibit) include(exhibit.expected, 'Exhibit ' + exhibit.number)
  }
  const disagreement =
    !!city &&
    city.attribute.length > 0 &&
    city.mapped.length > 0 &&
    (city.attribute.some((k) => !city.mapped.includes(k)) || city.mapped.some((k) => !city.attribute.includes(k)))
  const incomplete = !!city && (city.records !== 1 || !city.attribute.length || !city.mapped.length)
  return { options: [...options].map(([code, sources]) => ({ code, sources: [...sources] })), disagreement, incomplete }
}

// Include both printed readings of § 5.18 as well as the statutory boundaries.
export function areaCutoffsDiffer(assessment: number, parcelMap: number): boolean {
  return (
    assessment <= 280 !== parcelMap <= 280 ||
    assessment >= 281 !== parcelMap >= 281 ||
    assessment < 4000 !== parcelMap < 4000 ||
    assessment < 4050 !== parcelMap < 4050 ||
    assessment <= 4050 !== parcelMap <= 4050
  )
}
