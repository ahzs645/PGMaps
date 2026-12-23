import { reachClass, type StreamReach } from './reachClass'
import { sampleSurfaceGrid, type Coordinate, type GridBounds, type ToLonLat } from './surfaceGrid'
import { gridContacts } from './terrainScreen'
import { passageComponents, screenStream, type ReachHydrology } from './streamScreen'
import { streamStatus, type StreamAssessment } from './streamClass'

/** Per proposal, independent of the design-surface drainage run and the optimizer's inner loop. */
export const CORRIDOR_CELLS = 65536
export const PIPE_STATION_TOLERANCE_M = 15
export interface ScreeningOptions {
  resolutionM: number
  settings?: { bufferM: number; streamThresholdHa: number; workingResolutionM?: number }
}
interface StreamFeature {
  id: string
  kind: string
  geometry: { coordinates: unknown }
  streamAssessment?: StreamAssessment
  streamReach?: StreamReach
  reachHydrology?: ReachHydrology
}
interface Intersection {
  featureId: string
  kind: string
  name: string
  chainage: number
  coordinate: Coordinate
}
interface Pipe {
  sourceFeatureId?: string
  kind?: string
  chainage: number
  diameterM: number
  lengthM?: number
  inletInvertM?: number | null
  outletInvertM?: number | null
  shape?: string
  barrels?: number
}
export function screenIntersections(
  features: readonly StreamFeature[],
  intersections: readonly Intersection[],
  pipes: readonly Pipe[] = [],
) {
  const streams = intersections.filter((c) => c.kind === 'stream')
  const reaches = new Map(features.filter((f) => f.kind === 'stream').map((f) => [f.id, f]))
  const matches = (p: Pipe, c: Intersection) =>
    p.kind !== 'cross-drain' &&
    p.sourceFeatureId === c.featureId &&
    Math.abs(p.chainage - c.chainage) <= PIPE_STATION_TOLERANCE_M
  return streams.map((c) => {
    const feature = reaches.get(c.featureId)
    const assessment = feature?.streamAssessment
    const candidates = pipes.filter((p) => matches(p, c))
    const pipe =
      candidates.length === 1 && streams.filter((s) => matches(candidates[0], s)).length === 1
        ? candidates[0]
        : undefined
    const diameterM =
      pipe && (!pipe.shape || pipe.shape === 'round') && (pipe.barrels ?? 1) === 1 ? pipe.diameterM : undefined
    const reading = screenStream({ assessment, reach: feature?.reachHydrology, diameterM })
    const lengthM = diameterM && !reading.excluded ? pipe?.lengthM : undefined
    const slopePercent =
      lengthM && pipe?.inletInvertM != null && pipe.outletInvertM != null
        ? Math.round((((pipe.inletInvertM - pipe.outletInvertM) * 100) / lengthM) * 1e9) / 1e9
        : null
    const components = passageComponents({ ratio: reading.widthRatio, lengthM, slopePercent })
    const passage = reading.excluded
      ? 'verify drainage'
      : reading.fish === 'absent-assessed'
        ? 'check absence evidence'
        : reading.fish === 'unresolved'
          ? 'fish status unknown'
          : 'fish passage review'
    return {
      ...c,
      ...reading,
      riparian: feature ? reachClass(feature, reading) : undefined,
      passage,
      lengthM,
      slopePercent,
      components,
      diameterM,
      upstreamAreaHa: feature?.reachHydrology?.upstreamAreaHa,
      reviewedClass: assessment?.reviewedClass,
      status: streamStatus(assessment, feature?.geometry.coordinates),
    }
  })
}

export interface CorridorInput {
  features: readonly StreamFeature[]
  intersections: readonly Intersection[]
  pipes?: readonly Pipe[]
  line: Coordinate[]
  toLonLat: ToLonLat
  terrain: { elevationAt: (lon: number, lat: number) => number }
  options: ScreeningOptions
}
function screenGround({ line, toLonLat, terrain, options }: CorridorInput) {
  const { resolutionM, settings } = options
  const buffer = settings?.bufferM ?? 250
  const cellM = Math.max(1, resolutionM, settings?.workingResolutionM ?? 0)
  const thresholdHa = settings?.streamThresholdHa ?? 1
  if (!(buffer > 0 && resolutionM > 0 && Number.isFinite(buffer + cellM)) || line.length < 2)
    throw Error('Check terrain resolution, route and drainage buffer.')
  const bounds: GridBounds = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of line) {
    bounds[0] = Math.min(bounds[0], x - buffer)
    bounds[1] = Math.min(bounds[1], y - buffer)
    bounds[2] = Math.max(bounds[2], x + buffer)
    bounds[3] = Math.max(bounds[3], y + buffer)
  }
  if (!bounds.every(Number.isFinite)) throw Error('Check the alignment coordinates.')
  const grid = sampleSurfaceGrid(terrain, bounds, toLonLat, { cellM, maxCells: CORRIDOR_CELLS })
  const { contacts, ...result } = gridContacts(grid, line, thresholdHa)
  return {
    ...result,
    contacts: contacts.map(({ xy, ...c }) => ({ ...c, coordinate: toLonLat(xy) })),
  }
}

export function screenCorridor(input: CorridorInput) {
  const mapped = screenIntersections(input.features, input.intersections, input.pipes)
  const hasStreams = input.features.some((f) => f.kind === 'stream')
  let ground: ReturnType<typeof screenGround> | undefined
  let error: string | undefined
  try {
    ground = screenGround(input)
  } catch (e) {
    error = e instanceof Error ? e.message : 'Terrain screening failed.'
  }
  return { mapped, hasStreams, ground, error }
}
export type CorridorScreen = ReturnType<typeof screenCorridor>

export function screeningSummary(report: CorridorScreen) {
  const { mapped, ground, hasStreams } = report
  const passage = mapped.filter((r) => !r.excluded && r.fish !== 'absent-assessed')
  const narrow = mapped.filter((r) => r.constriction === 'high' || r.constriction === 'moderate')
  const steep = mapped.filter((r) => r.slopePercent != null && (r.slopePercent < 0 || r.components.slope))
  const long = mapped.filter((r) => r.components.length)
  const count = (n: number, label: string) => n + ' ' + label + (n === 1 ? '' : 's')
  const limited = ground?.contacts.some((c) => c.limited)
  const groundText = ground
    ? count(ground.contacts.length, 'terrain contact') +
      (ground.gaps || ground.missing ? ' (gaps)' : limited ? ' (edge limited)' : '')
    : 'terrain unavailable'
  return [
    hasStreams ? count(mapped.length, 'mapped crossing') : 'no mapped streams loaded',
    groundText,
    ...(passage.length ? [count(passage.length, 'fish review')] : []),
    ...(steep.length ? [count(steep.length, 'pipe slope') + ' to check'] : []),
    ...(long.length ? [count(long.length, 'long pipe')] : []),
    ...(narrow.length ? [count(narrow.length, 'possible constriction')] : []),
  ].join(' · ')
}
