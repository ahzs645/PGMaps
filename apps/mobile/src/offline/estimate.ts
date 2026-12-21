import { strToU8 } from 'fflate'
import type { Place } from '@/lib/mapApps/places'
import { PREFIX } from './archive'
import { observationFiles } from '../projects/archive'
import { MAX_BYTES, MIN_ZOOM, sizeLabel, type Tile } from './area'
import { assetLimit, storedDocument } from './storyMedia'

// Download records are immutable. Count the UTF-8 JSON once per object as
// records enter the frame, including the commas and brackets in records.json.
const sizes = new WeakMap<Place, number>()
export function recordsSize(places: readonly Place[]) {
  if (!places.length) return 0
  let bytes = places.length + 1
  for (const place of places) {
    let size = sizes.get(place)
    if (size === undefined) {
      size = strToU8(JSON.stringify(place)).length
      if (place.project) for (const { tiles } of observationFiles(place)) size += tiles.bytes
      sizes.set(place, size)
    }
    bytes += size
  }
  return bytes
}

// Approximate uncompressed offline storage, calibrated on existing Prince
// George archives. Zoom 6–9 tiles cover large regions. For finer levels,
// interpolate the observed totals so a wider view doesn't shrink the estimate
// just because it includes more sparsely mapped outskirts. Never fetch tiles
// for a preview. The transfer enforces the limit against actual bytes.
const regionalKB = [83, 84, 49, 52]
const localSamples = [
  // [number of zoom 10–14 tiles, total KB]
  [0, 0],
  [9, 360],
  [32, 840],
  [46, 1260],
  [97, 1890],
  [148, 2310],
  [435, 3355],
] as const

export function streetEstimate(tiles: readonly Tile[]) {
  if (!tiles.length) return 0
  let bytes = PREFIX + 427000 // metadata and five font ranges
  let fine = 0
  for (const { z } of tiles) {
    // Use the coarsest regional sample as a proxy for overview tiles.
    if (z <= 9) bytes += regionalKB[Math.max(0, z - MIN_ZOOM)] * 1000
    else fine++
  }
  for (let i = 1; i < localSamples.length; i++) {
    const [count, total] = localSamples[i]
    if (fine > count && i < localSamples.length - 1) continue
    const [previousCount, previousTotal] = localSamples[i - 1]
    const fraction = (fine - previousCount) / (count - previousCount)
    return bytes + Math.round(1000 * (previousTotal + fraction * (total - previousTotal)))
  }
  return bytes
}

export function sizePreview(places: readonly Place[], kind: string, basemapBytes = 0) {
  const records = kind === 'map' ? 0 : recordsSize(places)
  const bytes = records + (kind === 'data' ? 0 : basemapBytes)
  // Small boundary changes can disappear when rounded to tenths of a MB.
  const size = kind === 'data' && bytes >= 1e6 && bytes < 1e7 ? (bytes / 1e6).toFixed(2) + ' MB' : sizeLabel(bytes)
  // Optional downloads consume only the remaining budget. They must not
  // block the article when the basemap or records take most of it.
  const media = kind === 'map' ? undefined : storedDocument(places[0])?.assets
  const optional = media?.length
    ? Math.max(
        0,
        Math.min(
          MAX_BYTES - bytes,
          media.reduce((sum, src) => sum + assetLimit(src), 0),
        ),
      )
    : undefined
  const suffix =
    optional == null ? '' : optional ? ' + up to ' + sizeLabel(optional) + ' of media' : ' · No room for media'
  return { records, bytes, label: (kind === 'data' ? 'Data size ' : 'Estimated size ') + size + suffix }
}
