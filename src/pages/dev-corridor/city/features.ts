import { stationAlong } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import {
  builtBy,
  depthText,
  fromGeo,
  home,
  mainTitle,
  networkOf,
  nameOf,
  pathLength,
  toGeo,
  type CityLayer,
  type View,
  type Selection,
} from './cityModel'
import { ringArea } from '@/lib/mapSheet/maskRings'
import type { CityData, XY, Outline } from './sceneData'
import { placeLabel, placeLayer } from './placeLayers'
import { BIKEWAYS } from './amenities'

/** Hectares inside the local sheet, excluding polygon holes. */
export const areaHa = (rings: Outline) =>
  rings.reduce((sum, ring, i) => sum + (i === 0 ? 1 : -1) * ringArea(ring), 0) / 10000

export function selectedLayer(data: CityData, item: Selection): CityLayer {
  if (item.kind === 'archive') return 'buildings'
  if (item.kind === 'places') return placeLayer(data.places[item.index])
  if (item.kind === 'addresses') return 'places'
  return item.kind === 'main' ? networkOf(data.mains[item.index]) : item.kind
}

export function isShown(data: CityData, view: View, item: Selection) {
  if (item.kind === 'addresses') {
    if (view.shown.places) return true
    const through = view.completed
    if (through === null) return view.shown.permits
    return (
      view.shown.completions && !!data.completions?.records.some((r) => r.index === item.index && r.year <= through)
    )
  }
  const layer = selectedLayer(data, item)
  if (!view.shown[layer]) return false
  if (item.kind === 'archive') return !!data.archive?.[item.index] && view.split !== null && view.split > 0
  if (item.kind === 'buildings' && view.split === 100 && data.archive) return false
  if (item.kind === 'main') {
    const { year } = data.mains[item.index]
    return view.mode !== 'surface' && (view.installed === null || year === null || year <= view.installed)
  }
  return item.kind !== 'buildings' || builtBy(data.buildings[item.index], view.through)
}

export function focusOf(data: CityData, item: Selection): XY {
  const { kind, index } = item
  if (kind === 'archive') return data.archive![index].at
  if (kind === 'buildings' || kind === 'trees' || kind === 'places' || kind === 'addresses') return data[kind][index].at
  if (kind === 'parks' || kind === 'zones' || kind === 'flood') return data[kind][index].at
  const path = (kind === 'main' ? data.mains : kind === 'bikeways' ? data.bikeways! : data.roads)[index].path
  return fromGeo(
    stationAlong(
      path.map((p) => toGeo(p, data.origin)),
      pathLength(path) / 2,
    ).point,
    data.origin,
  )
}

export const sameItem = (a: Selection | null, b: Selection | null) => a?.kind === b?.kind && a?.index === b?.index

export function itemTitle(data: CityData, { kind, index }: Selection): string {
  switch (kind) {
    case 'archive':
      return nameOf(data.archive![index]) + ' · ODB v3'
    case 'buildings':
      return nameOf(data.buildings[index])
    case 'main':
      return mainTitle(data.mains[index])
    case 'trees':
      return data.trees[index].species || 'Public tree'
    case 'roads':
      return data.roads[index].name || (data.roads[index].kind === 'rail' ? 'Railway' : 'Street')
    case 'places':
      return data.places[index].name
    case 'bikeways':
      return data.bikeways![index].name
    case 'addresses':
      return data.addresses[index].name
    case 'parks':
      return data.parks[index].name || 'Park'
    case 'zones':
      return 'Zone ' + data.zones[index].code
    case 'flood':
      return 'OCP flood hazard · ' + areaHa(data.flood[index].rings).toFixed(1) + ' ha'
  }
}

export function itemDetail(data: CityData, { kind, index }: Selection) {
  if (kind === 'archive') {
    const b = data.archive![index]
    return 'Downloaded Dec 2024 · ' + (b.height !== null ? b.height.toFixed(1) + ' m' : 'Height unknown')
  }
  if (kind === 'buildings') {
    const b = data.buildings[index]
    return [b.name ? b.kind : 'Building', b.height !== null && b.height.toFixed(1) + ' m', b.year && 'Parcel ' + b.year]
      .filter(Boolean)
      .join(' · ')
  }
  if (kind === 'main') {
    const m = data.mains[index]
    const depth = depthText(m)
    return [
      m.material,
      m.diameter && m.diameter + ' mm',
      m.year,
      depth && depth + ' deep',
      Math.round(pathLength(m.path)) + ' m',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  if (kind === 'trees')
    return data.trees[index].height === null ? 'City tree inventory' : data.trees[index].height + ' m'
  if (kind === 'places') return placeLabel(data.places[index])
  if (kind === 'bikeways') {
    const b = data.bikeways![index]
    return BIKEWAYS[b.kind] + ' · ' + Math.round(pathLength(b.path)) + ' m section'
  }
  if (kind === 'addresses') return 'City civic address · parcel label'
  if (kind === 'flood') return data.flood[index].labels + ' current building labels · 2025 plan'
  if (kind === 'roads')
    return data.roads[index].kind + ' · ' + Math.round(pathLength(data.roads[index].path)) + ' m section'
  return kind === 'parks' ? 'City park' : 'Zoning bylaw'
}

const normalized = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(ave|av)\b\.?/g, 'avenue')
    .replace(/\bst\b\.?/g, 'street')
    .replace(/\brd\b\.?/g, 'road')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

export function makeSearch(data: CityData) {
  const options: Array<{ item: Selection; key: string; title: string }> = []
  const used = new Set<string>()
  const add = (item: Selection) => {
    const title = itemTitle(data, item),
      key = normalized(title)
    if (!key || used.has(key)) return
    used.add(key)
    // Keep the full civic building record when a second point uses the same name without the address.
    if (item.kind === 'buildings' && title.includes(' · ')) {
      for (const part of title.split(' · ')) used.add(normalized(part))
    }
    const type =
      item.kind === 'flood'
        ? 'floodplain'
        : item.kind === 'places'
          ? placeLabel(data.places[item.index])
          : item.kind === 'bikeways'
            ? 'cycling bikeway'
            : ''
    options.push({ item, key: type ? key + ' ' + normalized(type) : key, title })
  }
  for (const kind of ['buildings', 'parks', 'places', 'roads', 'addresses', 'bikeways'] as const) {
    data[kind]?.forEach((v, index) => {
      if (v.name) add({ kind, index })
    })
  }
  data.flood.forEach((_, index) => add({ kind: 'flood', index }))
  options.sort((a, b) => a.title.localeCompare(b.title))
  const nearby = (x: Selection) => {
    const p = focusOf(data, x)
    return Math.hypot(p[0] - home.at[0], p[1] - home.at[1])
  }
  const recommended = options
    .filter((o) => o.item.kind === 'buildings' || o.item.kind === 'parks')
    .map((o) => ({ item: o.item, dist: nearby(o.item) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 8)
    .map((o) => o.item)
  return (query: string) => {
    const q = normalized(query)
    if (!q) return recommended
    const parts = q.split(' ')
    const results = options.filter((o) => parts.every((part) => o.key.includes(part)))
    const score = (key: string) => (key === q ? 0 : key.startsWith(q) ? 1 : 2)
    return results
      .sort((a, b) => score(a.key) - score(b.key))
      .slice(0, 24)
      .map((o) => o.item)
  }
}
