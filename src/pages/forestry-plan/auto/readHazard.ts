/**
 * Reads what BC Timber Sales' fire hazard form asks about the ground round a block (`form.ts`): the
 * province's post-harvest hazard rating, and how far communities, transmission lines and community
 * watersheds are. Slope and aspect come from the terrain passed in. Only a box round the block is sent.
 *
 * DOM- and network-free: `fetch` and the terrain are passed in.
 */
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import DistanceOp from 'jsts/org/locationtech/jts/operation/distance/DistanceOp.js'
import { area, intersection, reader, SQ_M_PER_HA, toAlbers, type Shape } from '@/lib/geo/albersOverlay'
import { ASPECTS, FAR_M, type Aspect, type HazardFacts } from '@/lib/forestry/fireHazard/form'
import type { ElevationSource } from '@/lib/forestry/terrain/terrain'
import { ringFilter, wfsPages, type Fetch, type RawFeature } from '@/lib/forestry/wfsReads'
import { polygonGridSamples, spacingForSampleBudget, terrainNormal } from '../../dev-forestry/visibility'
import { boxOf, boxRing, isShape, text } from './boxes'
import { LEAST_OVERLAP_HA } from './published'

const HAZARD_MAP =
  'https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/British_Columbia_Fuel_Hazard_Assessment_and_Abatement_-_View/FeatureServer/1/query'
/** The community map reaches a kilometre past ground with more than six buildings to the square kilometre. */
const COMMUNITY_EDGE_M = 1000

async function readRisk(block: Shape, own: Geometry, fetch: Fetch, signal?: AbortSignal) {
  const response = await fetch(
    `${HAZARD_MAP}?${new URLSearchParams({
      where: '1=1',
      geometry: boxOf([block], 0)
        .map((n) => n.toFixed(5))
        .join(','),
      geometryType: 'esriGeometryEnvelope',
      inSR: '4326',
      outSR: '4326',
      outFields: 'FIREHAZARD',
      geometryPrecision: '6',
      f: 'geojson',
    })}`,
    { signal },
  )
  const body = response.ok ? ((await response.json()) as { features?: RawFeature[] }) : {}
  if (!Array.isArray(body.features)) throw Error('The post-harvest hazard map could not be read.')
  const by = new Map<string, number>()
  for (const { geometry, properties } of body.features) {
    const rating = text(properties.FIREHAZARD)
    if (!isShape(geometry) || !rating) continue
    by.set(rating, (by.get(rating) ?? 0) + area(intersection(own, toAlbers(geometry))) / SQ_M_PER_HA)
  }
  return [...by]
    .map(([rating, ha]) => ({ rating, ha }))
    .filter((r) => r.ha >= LEAST_OVERLAP_HA)
    .sort((a, b) => b.ha - a.ha)
}

/** Two of JSTS's own methods its type file leaves out. */
type Whole = Geometry & { getBoundary(): Geometry; getCoordinates(): { x: number; y: number }[] }

/** The gap from the block to the nearest of some shapes, or null past the furthest band. */
function nearest(own: Geometry, shapes: Geometry[], edge = 0): number | null {
  if (!shapes.length) return null
  let least = Infinity
  for (const shape of shapes) {
    let gap = DistanceOp.distance(own, shape) as number
    // Inside the community map, how deep in the block reaches says how near the buildings are.
    if (edge && gap === 0) {
      const rim = (shape as Whole).getBoundary()
      for (const { x, y } of (own as Whole).getCoordinates()) {
        const point = reader.read({ type: 'Point', coordinates: [x, y] })
        if (DistanceOp.distance(point, shape) === 0) gap = Math.min(gap, -(DistanceOp.distance(point, rim) as number))
      }
    }
    least = Math.min(least, gap + edge)
  }
  return least > FAR_M ? null : Math.max(0, least)
}

const toGeometry = (g: RawFeature['geometry']) =>
  isShape(g) || g?.type === 'LineString' || g?.type === 'MultiLineString' ? [toAlbers(g)] : []

const STEP_M = 25
/** How steep the steepest third is, and which way the block faces, over bare ground. */
export function lieOfTheLand(block: Shape, ground: ElevationSource): Pick<HazardFacts, 'slope' | 'aspect'> {
  const slopes: { slope: number; east: number; north: number }[] = []
  for (const { lng, lat } of polygonGridSamples(block, spacingForSampleBudget(block, 300, STEP_M))) {
    const [x, y, up] = terrainNormal(ground, lng, lat, STEP_M)
    if (!(up > 0)) continue
    // The normal leans downhill, so the way the ground faces.
    const [east, north] = [x / up, y / up]
    slopes.push({ slope: 100 * Math.hypot(east, north), east, north })
  }
  if (slopes.length < 5) return {}
  slopes.sort((a, b) => b.slope - a.slope)
  const third = slopes.slice(0, Math.ceil(slopes.length / 3))
  const mean = (of: typeof slopes, by: (s: (typeof slopes)[number]) => number) =>
    of.reduce((n, s) => n + by(s), 0) / of.length
  const [east, north, all] = [mean(slopes, (s) => s.east), mean(slopes, (s) => s.north), mean(slopes, (s) => s.slope)]
  const aspect: Aspect =
    all < 5
      ? 'level'
      : (100 * Math.hypot(east, north)) / all < 0.5
        ? 'mixed'
        : ASPECTS[(Math.round((Math.atan2(east, north) * 180) / Math.PI / 45) + 8) % 8]
  return { slope: mean(third, (s) => s.slope), aspect }
}

export async function readHazard(
  block: Shape,
  {
    fetch,
    signal,
    terrain,
  }: {
    fetch: Fetch
    signal?: AbortSignal
    terrain: (points: { lng: number; lat: number }[], signal?: AbortSignal) => Promise<ElevationSource>
  },
  fail: (why: string) => void,
): Promise<HazardFacts> {
  const own = toAlbers(block)
  const facts: HazardFacts = {}
  const tryTo = async (why: string, read: () => Promise<void>) => {
    try {
      await read()
    } catch {
      signal?.throwIfAborted()
      fail(why)
    }
  }
  const near = async (layer: string, metres: number, id: string) =>
    (
      await wfsPages({
        fetch,
        signal,
        layer: 'pub:' + layer,
        filter: ringFilter('SHAPE', boxRing([block], metres)),
        propertyName: 'SHAPE,' + id,
        sortBy: id,
        cap: 1000,
      })
    ).flatMap((f) => toGeometry(f.geometry))
  await Promise.all([
    tryTo('The post-harvest hazard map did not answer.', async () => {
      facts.risk = await readRisk(block, own, fetch, signal)
    }),
    tryTo('Distances to communities were not read.', async () => {
      const layer = 'WHSE_LAND_AND_NATURAL_RESOURCE.PROT_WUI_ELIGIBLE_BUFFER_SP'
      facts.community = nearest(own, await near(layer, FAR_M - COMMUNITY_EDGE_M, 'OBJECTID'), COMMUNITY_EDGE_M)
    }),
    tryTo('Distances to transmission lines were not read.', async () => {
      facts.hydro = nearest(own, await near('WHSE_BASEMAPPING.GBA_TRANSMISSION_LINES_SP', FAR_M, 'OBJECTID'))
    }),
    tryTo('Distances to community watersheds were not read.', async () => {
      facts.watershed = nearest(own, await near('WHSE_WATER_MANAGEMENT.WLS_COMMUNITY_WS_PUB_SVW', FAR_M, 'OBJECTID'))
    }),
    tryTo('Terrain was unavailable, so slope and aspect were not measured.', async () => {
      const points = boxRing([block], 2 * STEP_M).map(([lng, lat]) => ({ lng, lat }))
      Object.assign(facts, lieOfTheLand(block, await terrain(points, signal)))
    }),
  ])
  return facts
}
