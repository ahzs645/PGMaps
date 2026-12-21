/**
 * The watersheds mapped over a shape: fisheries-sensitive (with the combined areas an order names),
 * community, named basins to stream order 5, and the Freshwater Atlas assessment watershed, which
 * covers the province. DOM- and network-free: `fetch` is passed in.
 */
import { orders, reference } from '@/lib/legal/watershedOrders'
import { shapeBounds } from '../block-planning/baselineImport'
import type { Shape } from '@/lib/geo/albersOverlay'
import type { Fetch } from '@/lib/forestry/wfsReads'
import { aggregateBoundaries, matchBoundary, type BoundaryFeature, type Match } from './boundaries'

const layers = [
  ['Fisheries sensitive', 'WHSE_WILDLIFE_MANAGEMENT.WCP_FISH_SENSITIVE_WS_POLY', 'GEOMETRY'],
  ['Community', 'WHSE_WATER_MANAGEMENT.WLS_COMMUNITY_WS_PUB_SVW', 'SHAPE'],
  ['Named basin', 'WHSE_BASEMAPPING.FWA_NAMED_WATERSHEDS_POLY', 'GEOMETRY'],
  ['Assessment watershed', 'WHSE_BASEMAPPING.FWA_ASSESSMENT_WATERSHEDS_POLY', 'GEOMETRY'],
] as const

export async function findWatersheds(input: Shape, fetch: Fetch, signal?: AbortSignal) {
  async function query(layer: string, filter: string) {
    const params = new URLSearchParams({
      service: 'WFS',
      version: '2.0.0',
      request: 'GetFeature',
      typeNames: 'pub:' + layer,
      outputFormat: 'application/json',
      srsName: 'EPSG:4326',
      count: '100',
      CQL_FILTER: filter,
    })
    const r = await fetch('https://openmaps.gov.bc.ca/geo/pub/wfs?' + params, { signal })
    if (!r.ok) throw Error('DataBC unavailable')
    const data = (await r.json()) as { numberMatched: number; features: BoundaryFeature[] }
    if (data.numberMatched !== data.features.length || data.features.length >= 100) throw Error('Search too broad')
    return data.features
  }
  const box = shapeBounds(input).join(',')
  const results = await Promise.allSettled(
    layers.map(async ([label, layer, field]) => {
      const features = await query(
        layer,
        `BBOX(${field},${box},'EPSG:4326')` + (label === 'Named basin' ? ' AND STREAM_ORDER <= 5' : ''),
      )
      return features.flatMap((f) => matchBoundary(input, label, f))
    }),
  )
  signal?.throwIfAborted()
  const matches: Match[] = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  const missing: string[] = results.flatMap((r, i) => (r.status === 'rejected' ? [layers[i][0]] : []))
  const touched = orders.filter(
    (o) => o.count && (o.whole || o.group) && matches.some((m) => m.ref?.startsWith(o.id + '-')),
  )
  const groups = await Promise.allSettled(
    touched.map(async (o) => aggregateBoundaries(input, o, await query(layers[0][1], `FSW_TAG='f-7-${o.id}'`))),
  )
  groups.forEach((result, i) => {
    if (result.status === 'fulfilled') matches.push(...result.value)
    else missing.push(touched[i].name + ' combined boundaries')
  })
  return { matches, missing }
}

/** Boundaries one block is measured in at most. Each reads its own harvest and fire history. */
export const MAX_BASINS = 4

/**
 * The boundaries to measure a block in without asking: every one an order puts a limit on, then the
 * assessment watershed that holds most of the block, so a block outside every order still has one.
 */
export function basinsToMeasure(matches: readonly Match[]): Match[] {
  const byShare = [...matches].sort((a, b) => b.inside - a.inside)
  const limited = byShare.filter((m, i) => reference(m.ref) && byShare.findIndex((o) => o.ref === m.ref) === i)
  const general =
    byShare.find((m) => m.name.startsWith('Assessment watershed')) ?? byShare.find((m) => !reference(m.ref))
  return [...limited.slice(0, MAX_BASINS - 1), ...(general ? [general] : [])]
}
