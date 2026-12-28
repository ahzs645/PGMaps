import { miniAppFeature, type MiniAppManifest } from './miniApp'
import { miniMapDistance, type MiniMapRow } from './miniMapIndex'
import { isParking } from './miniMapParking'
import { trailHit } from './trailDetails'

export type MapPick = Omit<MiniMapRow, 'bounds' | 'id'> & { id?: number; parking?: [number, number] }
export type MapSelection<T extends MapPick = MapPick> = { items: T[]; index: number; reversed?: boolean }
type Hit = { id?: number | string; properties: Record<string, unknown> | null; sourceLayer?: string }

// A rendered line can be returned once per tile, label and selection overlay.
// Keep distinct provider records even when they share the same trail name.
export function miniMapHits(hits: readonly Hit[], manifest: MiniAppManifest): MapPick[] {
  // A parking symbol at a trailhead sits above the line. Use the exact
  // source coordinates even if the tap was on the edge of the symbol.
  const parking = manifest.layers.find(isParking)
  if (parking)
    for (const hit of hits) {
      const props = hit.properties
      if (!props || (hit.sourceLayer ?? props.layer_id) !== parking.id) continue
      const { longitude, latitude } = props
      if (
        typeof longitude !== 'number' ||
        typeof latitude !== 'number' ||
        !(Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90)
      )
        continue
      const id = Number(hit.id)
      return [
        {
          ...miniAppFeature(props, parking.label),
          trail: undefined,
          layer: parking.id,
          id: Number.isSafeInteger(id) ? id : undefined,
          parking: [longitude, latitude],
        },
      ]
    }
  const first = trailHit(hits)
  if (!first) return []
  const items: MapPick[] = []
  const seen = new Set<string>()
  for (const hit of [first, ...hits]) {
    const props = hit.properties ?? {}
    const layer = manifest.layers.find((l) => l.id === (hit.sourceLayer ?? props.layer_id))
    const id = Number(hit.id)
    const validId = layer && Number.isSafeInteger(id)
    const key = JSON.stringify([layer?.id, validId ? id : [props.name, props.trail]])
    if (seen.has(key)) continue
    seen.add(key)
    const row = miniAppFeature(props, layer?.label ?? 'Map feature')
    if (!row.trail && items.length) continue
    items.push({ ...row, layer: layer?.id ?? '', id: validId ? id : undefined })
    if (!row.trail) break
  }
  return items
}

export function mapPickKey(row: MapPick) {
  return JSON.stringify([row.layer, row.id ?? [row.name, row.trail?.at, row.lengthM]])
}

// A highlight can move the current line to the top of the hit test. Cycle
// the original order while the same set is under the pointer.
export function tapSelection<T extends MapPick>(
  current: MapSelection<T> | undefined,
  items: T[],
): MapSelection<T> | undefined {
  if (!items.length) return
  if (current && items.length > 1 && current.items.length === items.length) {
    const ids = new Set(items.map(mapPickKey))
    if (current.items.every((row) => ids.has(mapPickKey(row)))) {
      return { items: current.items, index: (current.index + 1) % items.length }
    }
  }
  return { items, index: 0 }
}

export type TrailChooser = {
  index: number
  names: string[]
  position: string
  select(index: number): void
}

export function trailChooser<T extends MapPick>(
  selection: MapSelection<T> | undefined,
  manifest: MiniAppManifest,
  hidden: string[],
  change: (next: MapSelection<T>) => void,
): TrailChooser | undefined {
  if (!selection || selection.items.length < 2) return
  const items = selection.items.filter((item) => !hidden.includes(item.layer))
  const index = items.indexOf(selection.items[selection.index])
  if (items.length < 2 || index < 0) return
  const counts = new Map<string, number>()
  for (const { name } of items) counts.set(name, (counts.get(name) ?? 0) + 1)
  const names = items.map((item) => {
    const layer = counts.get(item.name) !== 1 && manifest.layers.find((l) => l.id === item.layer)?.label
    return [item.name, layer, miniMapDistance(item)].filter(Boolean).join(' · ')
  })
  return {
    index,
    names,
    position: index + 1 + ' of ' + items.length,
    select: (next) => {
      const target = (next + items.length) % items.length
      if (index !== target) change({ items, index: target })
    },
  }
}
