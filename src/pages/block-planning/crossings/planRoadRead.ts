/**
 * Mapped streams under the project's designed roads: where each route crosses a Freshwater Atlas
 * stream, offered as candidates for one block. A road that is only designed has no road permit, PSCIS
 * record or structure to read, so only the stream layer is asked. The route's own register, exported
 * from the road designer, says more (`designerImport.ts`).
 *
 * DOM- and network-free: `fetch` and the geometry overlay are passed in.
 */
import { keepFields, readAcrossParts, wfsRead, type Fetch, type Shape } from '@/lib/forestry/wfsReads'
import type { PlanRoad } from '@/components/forestry/PlanBlockOffer'
import { MAX_CANDIDATES, type CrossingCandidate, type CrossingRead } from './candidates'
import {
  alongLineM,
  distanceM,
  distanceToPolygonsM,
  lineIntersections,
  lineParts,
  polygonParts,
  roundPoint,
} from './geometry'
import { CROSSING_LAYERS, mappedGradient, SAME_CROSSING_M, STREAM_READ_M, type CrossingOverlay } from './mappedRead'

const CAP = 5000
const { layer, label, fields, geometry: geometryName } = CROSSING_LAYERS.streams

export interface PlanRoadReadInput {
  roads: PlanRoad[]
  footprint: Shape
  block: string
  schedule: string
  shape: string
  signature: string
  fetch: Fetch
  signal?: AbortSignal
  overlay: Pick<CrossingOverlay, 'corridor'>
  readOn: string
  onProgress?: (stage: string) => void
}

export async function readPlanRoadStreams(input: PlanRoadReadInput): Promise<CrossingRead> {
  const { roads, footprint, fetch, signal, overlay, readOn } = input
  const area = overlay.corridor(
    roads.map((r) => r.geometry.coordinates),
    STREAM_READ_M,
  )
  if (!area) throw Error('The project’s roads have no length to read along.')
  let truncated = false
  const streams = (
    await readAcrossParts(
      area,
      async (filter, seen) => {
        const r = await wfsRead({
          fetch,
          signal,
          layer,
          filter,
          propertyName: [...fields, geometryName].join(','),
          sortBy: 'OBJECTID',
          cap: Math.max(1, CAP - seen),
        })
        truncated ||= r.truncated
        return r.features
      },
      geometryName,
      (f) => String(f.properties?.OBJECTID ?? f.id),
    )
  ).flatMap((f) => lineParts(f.geometry).map((line) => ({ line, props: keepFields(f.properties, fields) })))
  input.onProgress?.('Finding crossings…')

  const block = polygonParts(footprint)
  const candidates: CrossingCandidate[] = []
  for (const road of roads) {
    const line = road.geometry.coordinates
    const found: { at: [number, number]; key: unknown }[] = []
    for (const stream of streams)
      for (const hit of lineIntersections(line, stream.line)) {
        const point = roundPoint(hit.point)
        const key = stream.props.BLUE_LINE_KEY
        // Two segments of one stream meet at a shared point: one crossing.
        if (found.some((f) => f.key === key && distanceM(f.at, point) <= SAME_CROSSING_M)) continue
        found.push({ at: point, key })
        const chainage = alongLineM(line, hit.a.index, hit.a.t)
        const along = alongLineM(stream.line, hit.b.index, hit.b.t)
        const name = typeof stream.props.GNIS_NAME === 'string' ? stream.props.GNIS_NAME.trim() : ''
        const down = stream.props.DOWNSTREAM_ROUTE_MEASURE
        const order = stream.props.STREAM_ORDER
        const gradient = mappedGradient(stream.line, along)
        const away = distanceToPolygonsM(point, block)
        const station = `${Math.floor(chainage / 1000)}+${String(Math.floor(chainage % 1000)).padStart(3, '0')}`
        const id = [road.project.slice(0, 60), road.name.slice(0, 60), key ?? stream.props.LINEAR_FEATURE_ID, station]
          .filter(Boolean)
          .join('/')
        const values: Record<string, string | number | boolean> = { road: road.name, station }
        if (typeof key === 'number') values.blue_line_key = key
        if (typeof order === 'number') values.stream_order = order
        if (gradient) values.mapped_gradient_percent = Math.round(gradient.percent * 10) / 10
        candidates.push({
          id: `plan-roads:${id}`,
          origin: 'designer',
          label: `${road.name} ${station} · ${name || 'unnamed stream'}`.slice(0, 200),
          point,
          role: away === 0 ? 'own' : 'unknown',
          road: { name: road.name.slice(0, 200), chainageM: Math.round(chainage) },
          stream: {
            ...(name ? { name } : {}),
            ...(typeof key === 'number' ? { blueLineKey: key } : {}),
            ...(typeof down === 'number' ? { measureM: Math.round((down + along) * 10) / 10 } : {}),
          },
          aliases: [{ source: 'designer', id, seenOn: readOn }],
          evidence: [
            {
              kind: 'stream',
              source: label,
              readOn,
              summary:
                `${road.name} (road project ${road.project}) crosses ${name || 'an unnamed stream'} at ${station}` +
                (typeof order === 'number' ? `, stream order ${order}` : '') +
                (gradient
                  ? `. Mapped gradient ${gradient.percent.toFixed(1)}% over ${Math.round(gradient.overM)} m`
                  : '') +
                '. No riparian class or structure is read here.',
              reference: `${road.name} ${station}`,
              values,
            },
          ],
          sightings: [],
          distanceM: Math.round(away),
        })
      }
  }
  candidates.sort((a, b) => a.distanceM - b.distanceM)
  return {
    block: input.block,
    schedule: input.schedule,
    shape: input.shape,
    footprint: input.signature,
    source: 'plan-roads',
    readOn,
    basis: `Freshwater Atlas streams along ${roads.map((r) => r.name).join(', ')}`.slice(0, 500),
    layers: [
      {
        id: 'streams',
        label,
        status: truncated ? 'truncated' : 'read',
        count: streams.length,
        ...(truncated ? { message: `More than ${CAP.toLocaleString()} records; the read stopped there.` } : {}),
      },
    ],
    candidates: candidates.slice(0, MAX_CANDIDATES),
  }
}
