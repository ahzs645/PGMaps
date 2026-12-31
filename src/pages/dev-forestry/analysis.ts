import intersect from '@turf/intersect'
/**
 * Finite-budget screening analysis. Cumulative figures use ONE landform ledger,
 * ONE set of surface weights and mutually exclusive alteration contributions.
 * Per-block visibility grids are descriptive; their areas must not be added to
 * reconstruct the cumulative result (overlapping blocks are not additive).
 */
import { reviewLandformDesign } from './landformDesign'
import { traceSightlineProfile } from './sightlineProfile'
import { buildCanopyGrid, type CanopyStand, type CanopySource } from './canopy'
import { assessmentMaskSampler, parseMasks } from './assessmentMasks'
import { parseRasters, rasterSampler } from '@/lib/forestry/terrain/localRaster'
import {
  demResolutionMeters,
  lngLatToMercator,
  mercatorToLngLat,
  type Bounds,
  type ElevationSource,
} from '@/lib/forestry/terrain/terrain'
import { activeLandform, alterationWeight, canonicalInput, unionContributions } from './integrity'
import { greenUpReading } from './greenUp'
import {
  DEFAULT_SIGHTLINE_OPTIONS,
  haversineMeters,
  lineLengthMeters,
  polygonAreaMeters,
  polygonBounds,
  pointInPolygon,
  polygonGridSamples,
  preparePolygons,
  sampleAlongLine,
  spacingForSampleBudget,
  terrainNormal,
  testSightline,
  apparentSolidAngle,
  type CorridorStation,
  type GroundPoint,
  type GridSample,
  type PolygonGeometry,
  type Vector3,
} from './visibility'

/** Fewest landform-grid cells a proposed opening may cover and still have its share of the landform measured. */
export const MIN_LEDGER_CELLS_PER_PROPOSAL = 8
import { VIEWING_ZONES, vegHeightForSlope, viewingZoneFor } from './vqo'
import { standingPoint } from './viewpointStand'
import type {
  AlterationBreakdown,
  AnalysisInput,
  AnalysisProgress,
  AnalysisResult,
  TargetRole,
  TargetVisibility,
  InventoryEvidence,
  RunGap,
} from './types'
export const MAX_TOTAL_SIGHTLINES = 250_000
/** The largest sample points per polygon the run accepts from Simulation settings (its input's maximum). */
export const MAX_SAMPLE_BUDGET = 20_000
export type TerrainInfo = { tileCount: number; missingTileCount: number; resolutionMeters: number }
export type AnalysisContext = {
  vegetation?: InventoryEvidence
  /**
   * VRI non-vegetated ground (BCLCS level 1 `N`: rock, water, ice) from the same read as the treed
   * ground: what the perspective denominator leaves out by default.
   */
  nonVegetatedGround?: PolygonGeometry[]
  inspection?: { targetId: string; sampleIndex: number; stationIndex: number }
}
export type PreparedTarget = {
  id: string
  name: string
  role: TargetRole
  geometry: PolygonGeometry
  spacingMeters: number
  areaMeters: number
  inRange: boolean
  alterationWeight: number
  recovered: boolean
  siteDisturbance: boolean
  /** A partial cut: seen and sampled, but not counted as cleared ground (its Table 6 equivalent is added later). */
  partialCut?: boolean
  /**
   * How much the sightline ceiling (`MAX_TOTAL_SIGHTLINES`) widened this polygon's spacing, where it did. While it
   * binds, a larger sample budget is coarsened straight back, so the run must not advise raising it.
   */
  sightlineCapCoarsening?: number
}
/** The finest grid spacing the terrain supports: no budget samples a polygon closer than this. */
function minimumSpacingMeters(input: AnalysisInput, stations: CorridorStation[]) {
  return Math.max(5, demResolutionMeters(stations[0]?.lat ?? 0, input.settings.demZoom) * 0.75)
}
function capCoarsened(target: PreparedTarget, factor: number): PreparedTarget {
  return {
    ...target,
    spacingMeters: target.spacingMeters * factor,
    sightlineCapCoarsening: (target.sightlineCapCoarsening ?? 1) * factor,
  }
}
function validate(input: AnalysisInput) {
  canonicalInput(input)
  parseMasks(input.masks)
  parseRasters(input.localRasters)
  if (!Number.isInteger(input.assessmentYear) || input.assessmentYear < 1900 || input.assessmentYear > 2200)
    throw new Error('Set a valid assessment year.')
  for (const key of [
    'observerHeightMeters',
    'stationSpacingMeters',
    'maxViewDistanceMeters',
    'sampleBudget',
    'greenUpAgeYears',
  ] as const)
    if (!(input.settings[key] > 0)) throw new Error(`${key} must be positive.`)
  const stationsAt = input.settings.stationsAt
  if (stationsAt !== undefined && stationsAt !== 'eye' && stationsAt !== 'pullout')
    throw new Error('Choose where a viewpoint stood at puts its stations.')
  if (input.settings.sampleBudget > 100_000 || input.targets.length > 3000)
    throw new Error('This scenario exceeds the browser analysis limits. Split it into smaller assessments.')
  if (new Set(input.targets.map((t) => t.id)).size !== input.targets.length)
    throw new Error('Duplicate target IDs. Re-import the scene before analysis.')
  const eye = input.viewpoint.eyeElevationMeters
  if (eye !== undefined && !(Math.abs(eye) < 10_000)) throw new Error('The surveyed eye elevation is not a height.')
  const height = input.viewpoint.eyeHeightMeters
  if (height !== undefined && !(height > 0 && height < 10_000))
    throw new Error("The stand's eye height is not a height above the ground.")
  for (const point of input.viewpoint.coordinates)
    if (point.length !== 2 || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 85)
      throw new Error('The viewpoint must use WGS84 longitude and latitude.')
  for (const target of input.targets)
    for (const value of [target.clearcutPercent, target.recoveryPercent, target.fieldGreenUp?.greenedUpPercent])
      if (value != null && (value < 0 || value > 100))
        throw new Error('Clearcut and recovery percentages must be in [0, 100].')
}
export function buildStations(input: AnalysisInput): CorridorStation[] {
  const coordinates = input.viewpoint.coordinates
  if (!coordinates.length) return []
  if (input.viewpoint.mode === 'spot' || coordinates.length === 1)
    return [{ lng: coordinates[0][0], lat: coordinates[0][1], distanceAlongMeters: 0 }]
  // Calculation 2: a pullout stood at is assessed from where the eye stands, as the handbook
  // assesses from the viewpoint; calculation 1 (absent) keeps the pullout's own two ends.
  if (input.settings.stationsAt === 'eye') {
    const eye = standingPoint(input.viewpoint)
    if (eye) return [{ lng: eye.lng, lat: eye.lat, distanceAlongMeters: 0 }]
  }
  return sampleAlongLine(coordinates, Math.max(10, input.settings.stationSpacingMeters))
}
export function prepareTargets(input: AnalysisInput, stations: CorridorStation[]): PreparedTarget[] {
  const landform = activeLandform(input.targets, input.activeLandformId)
  const minimum = minimumSpacingMeters(input, stations)
  let targets = input.targets
    .filter((t) => t.role !== 'landscape' || t.id === landform?.id)
    .map((target): PreparedTarget => {
      const bounds = polygonBounds(target.geometry),
        areaMeters = polygonAreaMeters(target.geometry)
      if (!(areaMeters > 0)) throw new Error(`${target.name} has no measurable polygon area.`)
      const nearest = stations.reduce(
        (best, p) =>
          Math.min(
            best,
            haversineMeters(p, {
              lng: Math.max(bounds[0], Math.min(bounds[2], p.lng)),
              lat: Math.max(bounds[1], Math.min(bounds[3], p.lat)),
            }),
          ),
        Infinity,
      )
      const weight = alterationWeight(target, input.assessmentYear, input.settings.greenUpAgeYears)
      return {
        id: target.id,
        name: target.name,
        role: target.role,
        geometry: target.geometry,
        areaMeters,
        spacingMeters: spacingForSampleBudget(target.geometry, input.settings.sampleBudget, minimum),
        inRange: nearest <= input.settings.maxViewDistanceMeters,
        alterationWeight: weight,
        recovered: target.role === 'harvested' && !target.siteDisturbance && weight === 0,
        siteDisturbance: target.siteDisturbance === true,
        partialCut: target.role === 'block' && target.harvestSystem === 'partial',
      }
    })
  const tier = (t: PreparedTarget) => (t.role !== 'harvested' ? 0 : t.recovered ? 2 : 1)
  const cost = (t: PreparedTarget) =>
    t.inRange ? Math.max(1, t.areaMeters / t.spacingMeters ** 2) * stations.length : 0
  if (targets.filter((t) => t.inRange).length * stations.length > MAX_TOTAL_SIGHTLINES)
    throw new Error('Too many polygons and stations even at one sample per polygon. Split this scenario.')
  let remaining = MAX_TOTAL_SIGHTLINES
  for (let current = 0; current < 3; current++) {
    const group = targets.filter((t) => tier(t) === current),
      floor = targets.filter((t) => tier(t) > current && t.inRange).length * stations.length
    const total = group.reduce((sum, t) => sum + cost(t), 0),
      allowance = Math.max(1, remaining - floor)
    const coarsen = total > allowance ? Math.sqrt(total / allowance) : 1
    if (coarsen > 1) targets = targets.map((t) => (tier(t) === current ? capCoarsened(t, coarsen) : t))
    remaining -= targets.filter((t) => tier(t) === current).reduce((sum, t) => sum + cost(t), 0)
  }
  return targets
}
export function analysisBounds(input: AnalysisInput, stations: CorridorStation[]): Bounds | null {
  const boxes = prepareTargets(input, stations)
    .filter((t) => t.inRange)
    .map((t) => polygonBounds(t.geometry))
  for (const station of stations) boxes.push([station.lng, station.lat, station.lng, station.lat])
  if (!boxes.length) return null
  return [
    Math.min(...boxes.map((b) => b[0])),
    Math.min(...boxes.map((b) => b[1])),
    Math.max(...boxes.map((b) => b[2])),
    Math.max(...boxes.map((b) => b[3])),
  ]
}
const zero = () => ({ existing: 0, proposed: 0, disturbance: 0 })
function asPercent(denominator: number, sum: ReturnType<typeof zero>): AlterationBreakdown | null {
  if (!(denominator > 0)) return null
  const existingPercent = (sum.existing / denominator) * 100,
    proposedPercent = (sum.proposed / denominator) * 100,
    disturbancePercent = (sum.disturbance / denominator) * 100
  return {
    existingPercent,
    proposedPercent,
    disturbancePercent,
    cumulativePercent: existingPercent + proposedPercent + disturbancePercent,
  }
}
function containsBounds(outer: Bounds, inner: Bounds) {
  return outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3]
}
function bounded(geometry: PolygonGeometry) {
  const b = polygonBounds(geometry)
  return (p: { lng: number; lat: number }) =>
    p.lng >= b[0] && p.lng <= b[2] && p.lat >= b[1] && p.lat <= b[3] && pointInPolygon(geometry, p.lng, p.lat)
}
type Pass = {
  target: PreparedTarget
  grid: GridSample[]
  samples: GroundPoint[]
  areas: Float64Array
  normals: Vector3[]
  surface: GroundPoint[]
  matrix: Uint8Array
  any: Uint8Array
  bareEarth: Uint8Array
  distance: Float64Array
  visibleArea: Float64Array
}
/** How many under-resolved alterations the gap names before it counts the rest. */
const NAMED_UNDER_RESOLVED = 3
function namedList(names: string[]): string {
  const shown = names.slice(0, NAMED_UNDER_RESOLVED),
    more = names.length - shown.length
  if (more > 0) return `${shown.join(', ')} and ${more} more`
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : (shown[0] ?? '')
}
const hectares = (squareMeters: number) =>
  (squareMeters / 10_000).toFixed(squareMeters >= 100_000 ? 0 : 1).replace(/\.0$/, '')
/**
 * What the `under-resolved` gap tells the reviewer: which alterations, and the one change that would resolve them.
 * The landform's ledger has about `sampleBudget` cells, so an alteration with area A inside a landform of area L
 * gets about budget × A / L of them; the advice is worked from A inside the landform, never the alteration's whole
 * area, and never suggests a budget the sightline ceiling, the terrain's finest spacing or the setting's maximum
 * would undo.
 */
function underResolvedText(
  input: AnalysisInput,
  stations: CorridorStation[],
  land: Pass,
  flagged: Pass[],
  insideArea: (pass: Pass) => number,
  prepared: PreparedTarget[],
): string {
  const names = flagged.map((p) => p.target.name),
    one = flagged.length === 1
  const head = `${one ? `An alteration (${namedList(names)}) covers` : `${flagged.length} alterations (${namedList(names)}) cover`} fewer than ${MIN_LEDGER_CELLS_PER_PROPOSAL} cells of the landform's shared grid, so ${one ? 'its' : 'their'} share would move in whole-cell steps.`
  const tail = 'before exporting numerical fields.'
  const inRange = prepared.filter((t) => t.inRange)
  const atLimit = (reached: boolean) =>
    `${head} The run ${reached ? 'reached' : 'would reach'} its limit of ${MAX_TOTAL_SIGHTLINES.toLocaleString('en-CA')} sightlines with ${inRange.length.toLocaleString('en-CA')} polygons in range of the viewpoint${stations.length > 1 ? ` across ${stations.length} stations` : ''}, ${reached ? "so it coarsened the landform's grid and more sample points per polygon would be coarsened straight back" : 'and would coarsen the grid straight back'}. Remove the polygons that are not part of the assessment, or delineate a tighter landform, ${tail}`
  if ((land.target.sightlineCapCoarsening ?? 1) > 1) return atLimit(true)
  const minimum = minimumSpacingMeters(input, stations),
    budget = input.settings.sampleBudget
  const finest = `${head} The landform's grid is already at the finest spacing the terrain supports (about ${Math.round(minimum)} m), so more sample points per polygon would not refine it. Choose a finer terrain zoom (Simulation settings), or delineate a tighter landform, ${tail}`
  if (Math.sqrt(land.target.areaMeters / budget) <= minimum) return finest
  const sized = flagged.map((pass) => ({ pass, inside: Math.max(1, insideArea(pass)) }))
  const smallest = sized.reduce((a, b) => (b.inside < a.inside ? b : a))
  const name = smallest.pass.target.name,
    whole = smallest.pass.target.areaMeters
  const clipped =
    smallest.inside < whole * 0.9
      ? ` Only about ${hectares(smallest.inside)} ha of ${name}'s ${hectares(whole)} ha lies in the landform.`
      : ''
  let needed = Math.ceil((land.target.areaMeters * MIN_LEDGER_CELLS_PER_PROPOSAL * 1.3) / smallest.inside / 500) * 500
  // The estimate is a mean; an alteration still short of cells at or under it is thin, so ask for more than now.
  if (needed <= budget) needed = Math.ceil((budget * 2) / 500) * 500
  if (needed > MAX_SAMPLE_BUDGET)
    return `${head}${clipped} Resolving ${name} would take about ${needed.toLocaleString('en-CA')} sample points per polygon, past the setting's ${MAX_SAMPLE_BUDGET.toLocaleString('en-CA')} maximum. Delineate a tighter landform, or remove ${name} if it is not part of the assessment, ${tail}`
  if (Math.sqrt(land.target.areaMeters / needed) < minimum) return finest
  // The sightlines the first tier (the landform and the blocks) would take at that budget, with every other polygon
  // in range at one sample: past the ceiling, the grid would be coarsened straight back.
  const cost =
    inRange.reduce(
      (n, t) =>
        n +
        (t.role === 'harvested'
          ? 1
          : Math.max(1, t.areaMeters / Math.max(minimum, Math.sqrt(t.areaMeters / needed)) ** 2)),
      0,
    ) * stations.length
  if (cost > MAX_TOTAL_SIGHTLINES) return atLimit(false)
  return `${head}${clipped} Raise the sample points per polygon to about ${needed.toLocaleString('en-CA')} (Simulation settings), or delineate a tighter landform, ${tail}`
}
export function computeAnalysis(
  source: ElevationSource,
  input: AnalysisInput,
  terrain: TerrainInfo,
  onProgress?: (p: AnalysisProgress) => void,
  canopyStands: CanopyStand[] = [],
  forestedGround: PolygonGeometry[] = [],
  context: AnalysisContext = {},
): AnalysisResult {
  const start = Date.now()
  validate(input)
  const inputSignature = canonicalInput(input),
    stations = buildStations(input)
  if (!stations.length) throw new Error('Place a viewpoint before running an analysis.')
  // The eye height every station of this viewpoint stands at: the stand's own (a view's height above
  // the ground) where it has one, else the scene's. Every sightline, solid angle, profile and the
  // result's settings read this one figure, so a sheet's camera and its sightline figure agree.
  const eyeHeightMeters = input.viewpoint.eyeHeightMeters ?? input.settings.observerHeightMeters
  // A surveyed eye elevation stands every station's eye there: its ground becomes the surveyed
  // elevation less the eye height, so every sightline, solid angle and profile reads the same eye,
  // and the terrain model's own ground is kept beside it for the summary.
  const surveyedEye = input.viewpoint.eyeElevationMeters
  const stationPoints = stations.map((s) => {
    const ground = source.elevationAt(s.lng, s.lat)
    return surveyedEye === undefined
      ? { ...s, groundElevationMeters: ground }
      : {
          ...s,
          groundElevationMeters: surveyedEye - eyeHeightMeters,
          terrainGroundElevationMeters: ground,
        }
  })
  let prepared = prepareTargets(input, stations)
  let grids: GridSample[][] = []
  for (let attempt = 0; attempt < 8; attempt++) {
    grids = prepared.map((t) =>
      t.inRange || t.role === 'landscape' ? polygonGridSamples(t.geometry, t.spacingMeters) : [],
    )
    const actual = grids.reduce((n, grid, i) => n + (prepared[i].inRange ? grid.length * stations.length : 0), 0)
    if (actual <= MAX_TOTAL_SIGHTLINES) break
    if (attempt === 7) throw new Error('The geometry cannot fit the sightline budget. Use fewer polygons or stations.')
    const factor = Math.sqrt(actual / MAX_TOTAL_SIGHTLINES) * 1.05
    prepared = prepared.map((t) => capCoarsened(t, factor))
  }
  const bounds = analysisBounds(input, stations)
  // Partial-opening fractions do not locate leave patches. Do not silently clear their entire canopy.
  const masks = input.masks ?? [],
    maskAt = assessmentMaskSampler(masks)
  const localCanopy = input.localRasters?.find((r) => r.kind === 'canopy')
  const cleared = preparePolygons(
    prepared
      .filter((t) => (t.role === 'block' && !t.partialCut) || (t.role === 'harvested' && t.alterationWeight >= 1))
      .map((t) => t.geometry),
  )
  const inventoryCanopy =
    input.settings.screeningEnabled && canopyStands.length && bounds
      ? buildCanopyGrid(canopyStands, bounds, [], { minCrownClosurePercent: input.settings.minCrownClosurePercent })
      : null
  const baseCanopy: CanopySource | null =
    input.settings.screeningEnabled && localCanopy ? rasterSampler(localCanopy) : inventoryCanopy
  // VRI stands run over roads, beaches and shores, so the timber right round the eye is cleared:
  // without it, 20 of 44 study views saw no landform at all (docs/forestry-visual-quality.md).
  const nearEye = eyeClearing(
    stations,
    input.settings.screeningEnabled ? (input.settings.screeningEyeClearingMeters ?? 50) : 0,
  )
  const canopy: CanopySource | null = baseCanopy
    ? {
        // Called at every step of every sightline. Every test below only ever clears timber to 0, so
        // ground the stand leaves bare is answered before them, and the eye's clearing before the masks.
        heightAtMercator(x, y) {
          const height = baseCanopy.heightAtMercator(x, y)
          if (height === 0 || nearEye(x, y)) return 0
          const [lng, lat] = mercatorToLngLat(x, y),
            m = maskAt(lng, lat)
          if (m.excludeGreen) return 0
          if (!m.retained && !m.excludeAlteration && cleared.contains(lng, lat)) return 0
          return height
        },
      }
    : null
  const options = {
    ...DEFAULT_SIGHTLINE_OPTIONS,
    observerHeightMeters: eyeHeightMeters,
    targetOffsetMeters: input.settings.targetOffsetMeters,
    maxDistanceMeters: input.settings.maxViewDistanceMeters,
    stepMeters: Math.max(5, terrain.resolutionMeters * 0.9),
  }
  let completed = 0,
    lastProgress = 0,
    unknownSightlines = 0
  const total = grids.reduce((n, grid, i) => n + (prepared[i].inRange ? grid.length * stations.length : 0), 0)
  const passes: Pass[] = prepared.map((target, targetIndex) => {
    const grid = grids[targetIndex],
      represented = grid.reduce((n, p) => n + p.areaMeters, 0)
    const areas = Float64Array.from(grid.map((p) => (p.areaMeters / represented) * target.areaMeters))
    const samples = grid.map((p) => ({
      lng: p.lng,
      lat: p.lat,
      groundElevationMeters: source.elevationAt(p.lng, p.lat),
    }))
    const normals = samples.map((p) =>
      target.inRange
        ? terrainNormal(source, p.lng, p.lat, Math.max(5, terrain.resolutionMeters))
        : ([NaN, NaN, NaN] as Vector3),
    )
    const surface = samples.map((p) => {
      if (target.role !== 'landscape' || !canopy) return p
      const xy = lngLatToMercator(p.lng, p.lat)
      // The landform denominator is the visible canopy envelope, not invisible forest floor.
      return { ...p, groundElevationMeters: p.groundElevationMeters + canopy.heightAtMercator(xy[0], xy[1]) }
    })
    const matrix = new Uint8Array(grid.length * stations.length),
      any = new Uint8Array(grid.length),
      bareEarth = new Uint8Array(grid.length),
      distance = new Float64Array(grid.length).fill(-1),
      visibleArea = new Float64Array(stations.length)
    if (target.inRange)
      for (let s = 0; s < stations.length; s++) {
        for (let p = 0; p < grid.length; p++) {
          const sight = testSightline(
            source,
            stationPoints[s],
            surface[p],
            target.role === 'landscape' ? { ...options, targetOffsetMeters: 0 } : options,
            canopy ?? undefined,
          )
          // 3: hidden only by standing timber (the bare ground is in line of sight). Readers that know only 1 and 2
          // read it as hidden, as before.
          const code = sight.status === 'unknown' ? 2 : sight.visible ? 1 : sight.occludedBy === 'canopy' ? 3 : 0
          matrix[s * grid.length + p] = code
          if (code === 1 || sight.occludedBy === 'canopy') bareEarth[p] = 1
          if (code === 1) {
            any[p] = 1
            visibleArea[s] += areas[p]
            distance[p] = distance[p] < 0 ? sight.distanceMeters : Math.min(distance[p], sight.distanceMeters)
          } else if (code === 2) {
            unknownSightlines++
            if (any[p] !== 1) any[p] = 2
          }
        }
        completed += grid.length
        if (onProgress && Date.now() - lastProgress > 80) {
          lastProgress = Date.now()
          onProgress({ phase: 'sightlines', completed, total })
        }
      }
    return { target, grid, samples, surface, normals, areas, matrix, any, bareEarth, distance, visibleArea }
  })
  onProgress?.({ phase: 'sightlines', completed: total, total })
  const land = passes.find((p) => p.target.role === 'landscape')
  const inLand = land ? bounded(land.target.geometry) : () => false
  const openings = prepared
    .filter((t) => t.role === 'harvested' && !t.siteDisturbance && t.alterationWeight > 0)
    .map((t) => ({ weight: t.alterationWeight, contains: bounded(t.geometry), id: t.id }))
  const proposals = prepared
    .filter((t) => t.role === 'block' && !t.partialCut)
    .map((t) => ({ contains: bounded(t.geometry), id: t.id }))
  const roads = prepared
    .filter((t) => t.siteDisturbance && t.alterationWeight > 0)
    .map((t) => ({ contains: bounded(t.geometry), id: t.id }))
  const treed = forestedGround.map(bounded)
  const nonVegetated = (context.nonVegetatedGround ?? []).map(bounded)
  const perspectiveRule = input.settings.perspectiveDenominator ?? 'non-vegetated-out'
  const privateOut = input.settings.privateLandOutOfDenominator === true
  // Supplied forest alterations, including access roads, remain in the assessable
  // land base after clearing. The operator must exclude natural non-forest ground.
  const historicForest = prepared.filter((t) => t.role !== 'landscape').map((t) => bounded(t.geometry))
  const vegetation = context.vegetation?.status ?? (forestedGround.length ? 'complete' : 'unavailable')
  const inventoryCoversLand =
    !!land &&
    (!context.vegetation?.bounds || containsBounds(context.vegetation.bounds, polygonBounds(land.target.geometry)))
  const verifiedGreen = !!input.settings.greenAreaConfirmed || (vegetation === 'complete' && inventoryCoversLand)
  const greenBasis = input.settings.greenAreaConfirmed
    ? 'confirmed-landform'
    : verifiedGreen
      ? 'inventory-and-openings'
      : 'unverified-whole-landform'
  const hits = new Map<string, number>()
  const ledger =
    land?.samples.map((sample) => {
      const mask = maskAt(sample.lng, sample.lat)
      const existing =
        mask.excludeAlteration || mask.excludeGreen || mask.retained ? [] : openings.filter((o) => o.contains(sample))
      const proposed =
        mask.excludeAlteration || mask.excludeGreen || mask.retained ? [] : proposals.filter((o) => o.contains(sample))
      const disturbance =
        mask.excludeAlteration || mask.excludeGreen || mask.retained ? [] : roads.filter((o) => o.contains(sample))
      for (const item of [...existing, ...proposed, ...disturbance]) hits.set(item.id, (hits.get(item.id) ?? 0) + 1)
      // In the landform at all: natural non-green ground never is, private land only while it counts.
      const assessable = !mask.excludeGreen && !(privateOut && mask.privateLand)
      const kept = (onBasis: () => boolean) =>
        assessable &&
        (!verifiedGreen ||
          input.settings.greenAreaConfirmed ||
          (mask.forceGreen && !(privateOut && mask.privateLand)) ||
          onBasis() ||
          historicForest.some((contains) => contains(sample)))
      const green = kept(() => treed.some((contains) => contains(sample)))
      return {
        ...unionContributions(
          existing.map((o) => o.weight),
          proposed.length > 0,
          disturbance.length > 0,
        ),
        // The planimetric figure's 1998 "green (forested)" portion.
        green,
        // The perspective figure's: net of non-vegetated ground by default, or the same as `green`.
        perspectiveGreen:
          perspectiveRule === 'non-treed-out' ? green : kept(() => !nonVegetated.some((contains) => contains(sample))),
      }
    }) ?? []
  let greenArea = 0
  const plan = zero()
  ledger.forEach((cell, i) => {
    if (!cell.green) return
    const area = land!.areas[i]
    greenArea += area
    plan.existing += area * cell.existing
    plan.proposed += area * cell.proposed
    plan.disturbance += area * cell.disturbance
  })
  let unknownStationCount = 0
  const perspectiveByStation = stationPoints.map((station, s) => {
    if (!land) return null
    if (!Number.isFinite(station.groundElevationMeters)) {
      unknownStationCount++
      return null
    }
    let denominator = 0,
      missing = false
    const sum = zero()
    ledger.forEach((cell, i) => {
      if (!cell.perspectiveGreen) return
      const visible = land.matrix[s * ledger.length + i]
      if (visible === 2) {
        missing = true
        return
      }
      if (visible !== 1) return
      if (!land.normals[i].every(Number.isFinite)) {
        missing = true
        return
      }
      const angle = apparentSolidAngle({ ...station, eyeHeightMeters }, land.surface[i], land.areas[i], land.normals[i])
      denominator += angle
      sum.existing += angle * cell.existing
      sum.proposed += angle * cell.proposed
      sum.disturbance += angle * cell.disturbance
    })
    if (missing) {
      unknownStationCount++
      return null
    }
    return asPercent(denominator, sum)
  })
  let largestVisibleAreaStationIndex = 0,
    maxGround = -1
  for (let s = 0; s < stations.length; s++) {
    const area = passes.filter((p) => p.target.role === 'block').reduce((n, p) => n + p.visibleArea[s], 0)
    if (area > maxGround) {
      maxGround = area
      largestVisibleAreaStationIndex = s
    }
  }
  let assessmentStationIndex = largestVisibleAreaStationIndex,
    maxRatio = -1
  perspectiveByStation.forEach((p, s) => {
    if (p && p.cumulativePercent > maxRatio) {
      maxRatio = p.cumulativePercent
      assessmentStationIndex = s
    }
  })
  const targets: TargetVisibility[] = passes.map((pass) => {
    const n = pass.grid.length,
      positions = new Float64Array(n * 2),
      elevations = new Float64Array(n)
    const angles = new Float64Array(stations.length),
      newAngles = new Float64Array(stations.length),
      totalAngles = new Float64Array(stations.length)
    const zone = Object.fromEntries(VIEWING_ZONES.map((z) => [z.id, 0]))
    let visibleArea = 0,
      unknownArea = 0,
      areaInside = 0,
      newAreaInside = 0,
      slopeArea = 0,
      slopes = 0,
      heights = 0,
      nearest: number | null = null,
      farthest: number | null = null
    for (let i = 0; i < n; i++) {
      const point = pass.samples[i],
        area = pass.areas[i],
        normal = pass.normals[i]
      positions[i * 2] = point.lng
      positions[i * 2 + 1] = point.lat
      elevations[i] = point.groundElevationMeters
      const inside = inLand(point),
        previous = openings.reduce(
          (best, opening) => (opening.contains(point) ? Math.max(best, opening.weight) : best),
          0,
        )
      if (inside) {
        areaInside += area
        newAreaInside += area * (pass.target.role === 'block' ? 1 - previous : 1)
      }
      if (normal.every(Number.isFinite) && normal[2] > 0) {
        const slope = (Math.hypot(normal[0], normal[1]) / normal[2]) * 100
        slopes += slope * area
        heights += vegHeightForSlope(slope) * area
        slopeArea += area
      }
      if (pass.any[i] === 1) {
        visibleArea += area
        const d = pass.distance[i]
        zone[viewingZoneFor(d).id] += area
        nearest = nearest === null ? d : Math.min(nearest, d)
        farthest = farthest === null ? d : Math.max(farthest, d)
      }
      if (pass.any[i] === 2) unknownArea += area
      for (let s = 0; s < stations.length; s++) {
        const angle = apparentSolidAngle({ ...stationPoints[s], eyeHeightMeters }, pass.surface[i], area, normal)
        totalAngles[s] += angle
        if (pass.matrix[s * n + i] === 1) {
          angles[s] += angle
          if (inside) newAngles[s] += angle * (pass.target.role === 'block' ? 1 - previous : 1)
        }
      }
    }
    return {
      targetId: pass.target.id,
      role: pass.target.role,
      positions,
      elevations,
      anyVisible: pass.any,
      anyBareEarthVisible: pass.bareEarth,
      visibleByStation: pass.matrix,
      visibleDistances: pass.distance,
      sampleCount: n,
      sampleAreaMeters: n ? pass.target.areaMeters / n : 0,
      areaMeters: pass.target.areaMeters,
      visibleAreaMeters: visibleArea,
      visiblePercent: (100 * visibleArea) / pass.target.areaMeters,
      unknownPercent: (100 * unknownArea) / pass.target.areaMeters,
      apparentSolidAngle: totalAngles[assessmentStationIndex],
      visibleApparentSolidAngle: angles[assessmentStationIndex],
      apparentVisiblePercent:
        totalAngles[assessmentStationIndex] > 0
          ? (100 * angles[assessmentStationIndex]) / totalAngles[assessmentStationIndex]
          : 0,
      visibleAreaByZone: zone,
      nearestVisibleDistanceMeters: nearest,
      farthestVisibleDistanceMeters: farthest,
      meanSlopePercent: slopeArea ? slopes / slopeArea : null,
      vegHeightMeters: slopeArea ? heights / slopeArea : null,
      forestedAreaMeters: pass.target.role === 'landscape' && verifiedGreen ? greenArea : null,
      areaInsideLandformMeters: land ? areaInside : null,
      newAreaInsideLandformMeters: land ? newAreaInside : null,
      visibleApparentSolidAngleNew: newAngles[assessmentStationIndex],
      visibleApparentSolidAngleByStation: angles,
      visibleApparentSolidAngleNewByStation: newAngles,
      alterationWeight: pass.target.alterationWeight,
      recovered: pass.target.recovered,
      siteDisturbance: pass.target.siteDisturbance,
      outOfRange: !pass.target.inRange,
      stations: stationPoints.map((s, index) => ({
        ...s,
        visiblePercent: (100 * pass.visibleArea[index]) / pass.target.areaMeters,
        unknownPercent:
          (100 * pass.grid.reduce((area, _, i) => area + (pass.matrix[index * n + i] === 2 ? pass.areas[i] : 0), 0)) /
          pass.target.areaMeters,
      })),
    }
  })
  // A proposal's share of the landform moves in whole shared-grid cells, so one
  // covering only a few of them reads 0% or several percent with nothing in
  // between: a 12 ha opening on Tabor Mountain at the default budget read 0%
  // (preservation) one run and 3.9% the next. Proposals need enough cells to be
  // measured; existing openings keep the looser test, since the inventory is
  // full of small old ones that would otherwise block every run.
  const underResolvedTargetIds = land
    ? passes
        .filter((p) => {
          if (
            p.target.role === 'landscape' ||
            p.target.partialCut ||
            !(p.target.role === 'block' || p.target.alterationWeight > 0) ||
            !p.samples.some((sample) => {
              const m = maskAt(sample.lng, sample.lat)
              return (
                inLand(sample) && !m.excludeGreen && !m.excludeAlteration && !(p.target.role === 'block' && m.retained)
              )
            })
          )
            return false
          const cells = hits.get(p.target.id) ?? 0
          return p.target.role === 'block' ? cells < MIN_LEDGER_CELLS_PER_PROPOSAL : cells === 0
        })
        .map((p) => p.target.id)
    : []
  let existingInventory = input.harvestInventory?.status ?? 'not-requested'
  if (
    land &&
    input.harvestInventory?.bounds &&
    !containsBounds(input.harvestInventory.bounds, polygonBounds(land.target.geometry))
  )
    existingInventory = 'partial'
  // The source's coverage and the reviewer's assumption are kept apart: ticking the assumption over a complete read
  // leaves the read complete, so the outputs can say which of the two the figure rests on (`runExistingBasis`).
  const existingAssumed = input.settings.existingDisturbanceConfirmed === true
  const existingReady = existingAssumed || existingInventory === 'complete'
  const warnings: string[] = []
  // Why the figures are withheld, each with the part of the page that supplies it (`runFigures.ts`).
  const gaps: RunGap[] = []
  if (!land)
    gaps.push({
      id: 'no-landform',
      text: 'No active landform: choose or draw the landform the run is measured against.',
      editor: 'landform',
    })
  if (!verifiedGreen) {
    const text =
      'Green-area coverage is unverified. Whole-landform ratios are provisional and are not inserted into the FS1252 numerical fields.'
    warnings.push(text)
    gaps.push({ id: 'green-area', text, editor: 'run' })
  }
  if (!existingReady) {
    const text =
      'Existing disturbance coverage has not been confirmed. A missing inventory is not zero existing alteration.'
    warnings.push(text)
    gaps.push({
      id: 'existing-disturbance',
      text:
        existingInventory === 'partial'
          ? 'Existing disturbance coverage has not been confirmed: the harvest inventory read does not cover the whole landform. Look up existing openings again, or confirm the included features.'
          : existingInventory === 'unavailable'
            ? 'Existing disturbance coverage has not been confirmed: the harvest inventory could not be read. Look up existing openings again, or confirm the included features.'
            : 'Existing disturbance coverage has not been confirmed: look up existing openings, or confirm the included features. A missing inventory is not zero existing alteration.',
      editor: 'run',
      action: 'lookup-inventory',
    })
  }
  if (unknownSightlines || unknownStationCount) {
    const text =
      'Some terrain/surface sightlines are unknown. Unknown is not screened or visible; no complete worst-case result can be asserted.'
    warnings.push(text)
    if (unknownStationCount) gaps.push({ id: 'unknown-sightlines', text, editor: 'run' })
  }
  if (terrain.missingTileCount) warnings.push(`${terrain.missingTileCount} DEM tiles did not load.`)
  // A surveyed eye under the terrain model's ground starts every sightline inside that ground, so the run sees
  // nothing (Marblehead VP4: a lake-level eye on a shore the 12 m model reads 3-12 m higher), while the road view's
  // camera, inside the terrain mesh, looks through it.
  const buriedEye =
    surveyedEye === undefined
      ? 0
      : Math.max(
          0,
          ...stationPoints.map(
            (s) => ('terrainGroundElevationMeters' in s ? s.terrainGroundElevationMeters : -Infinity) - surveyedEye,
          ),
        )
  if (buriedEye > 0)
    warnings.push(
      `The surveyed eye elevation (${surveyedEye!.toFixed(1)} m) is up to ${buriedEye.toFixed(1)} m below the terrain model's ground at the viewpoint, so its sightlines start inside that ground and what they hide is the model, not the view. Check the elevation, or stand the eye on the model's ground.`,
    )
  if (underResolvedTargetIds.length && land) {
    const text = underResolvedText(
      input,
      stations,
      land,
      passes.filter((p) => underResolvedTargetIds.includes(p.target.id)),
      // The area of an alteration that counts in the landform's ledger, from the alteration's own samples: a block
      // that only clips the landform's edge has far less there than its whole area.
      (p) =>
        p.samples.reduce((sum, sample, i) => {
          const m = maskAt(sample.lng, sample.lat)
          return inLand(sample) && !m.excludeGreen && !m.excludeAlteration && !(p.target.role === 'block' && m.retained)
            ? sum + p.areas[i]
            : sum
        }, 0),
      prepared,
    )
    warnings.push(text)
    gaps.push({ id: 'under-resolved', text, editor: 'run' })
  }
  if (input.settings.screeningEnabled && (!canopy || (!localCanopy && vegetation !== 'complete'))) {
    const text = 'Requested vegetation screening is incomplete; the numerical assessment is provisional.'
    warnings.push(text)
    gaps.push({ id: 'screening-incomplete', text, editor: 'run' })
  }
  const missedMasks = land
    ? masks.filter((m) => {
        const overlap = intersect(
          { type: 'Feature', properties: {}, geometry: land.target.geometry },
          { type: 'Feature', properties: {}, geometry: m.geometry },
        )
        return (
          overlap &&
          polygonAreaMeters(overlap.geometry) > 0 &&
          land.samples.filter((p) => pointInPolygon(m.geometry, p.lng, p.lat)).length < MIN_LEDGER_CELLS_PER_PROPOSAL
        )
      })
    : []
  if (missedMasks.length) {
    const text = `Assessment masks represented by fewer than eight shared-grid cells: ${missedMasks.map((m) => m.name).join(', ')}. Increase sampling before using these figures.`
    warnings.push(text)
    gaps.push({ id: 'masks-under-sampled', text, editor: 'run' })
  }
  if (masks.some((m) => m.kind === 'retained'))
    warnings.push(
      'Retained patches are removed geometrically from proposed alteration. No second Table 5 retention credit is applied.',
    )
  const partialScreening =
    !!canopy && prepared.some((t) => t.role === 'harvested' && t.alterationWeight > 0 && t.alterationWeight < 1)
  if (partialScreening) {
    const text =
      'Partial-opening fractions do not locate retained patches; retained canopy is not geometrically resolved.'
    warnings.push(text)
    if (input.settings.screeningEnabled)
      gaps.push({ id: 'screening-incomplete', text: `${text} Screened figures are withheld.`, editor: 'run' })
  }
  warnings.push(
    'Apparent-area integration is a screening approximation, not a calibrated photographic measurement. Grid spacing is not the native accuracy of the elevation source.',
  )
  if (prepared.some((t) => t.role === 'harvested' && !t.siteDisturbance)) {
    // A complete, dated field check overrides the model (`greenUp.ts`); say how many did.
    const fieldChecked = input.targets.filter(
      (t) =>
        t.role === 'harvested' &&
        !t.siteDisturbance &&
        greenUpReading(t, input.assessmentYear, input.settings.greenUpAgeYears).used === 'field',
    ).length
    warnings.push(
      fieldChecked
        ? `Recovery of ${fieldChecked} existing opening${fieldChecked === 1 ? '' : 's'} is field-confirmed (dated and signed); the rest use an explicit percentage where supplied, otherwise the stated green-up-age planning assumption, which is modelled, not observed.`
        : 'Recovery uses an explicit percentage where supplied; otherwise the stated green-up-age planning assumption applies. Neither is an automatic field observation.',
    )
  }
  if (input.settings.targetOffsetMeters !== 0) {
    const text =
      'Target offset is not zero: the sightline target is not the cut surface. Numerical PDF fields are withheld.'
    warnings.push(text)
    gaps.push({ id: 'target-offset', text, editor: 'run' })
  }
  if (land && !(greenArea > 0)) {
    const text = 'No assessable green landform area is available as a denominator.'
    warnings.push(text)
    gaps.push({ id: 'no-green-area', text, editor: 'landform' })
  }
  if (land && !perspectiveByStation.some((value) => value !== null)) {
    const text = 'No selected station has a complete visible landform denominator.'
    warnings.push(text)
    gaps.push({ id: 'no-station-denominator', text, editor: 'viewpoint' })
  }
  // Screening that hides most of the landform the bare ground shows turns the ratio into noise
  // (one study view went 10.6% to 56.6%): withhold the screened figure.
  const screenedShare =
    input.settings.screeningEnabled && land ? screenedLandformShare(land.any, land.bareEarth, land.areas) : null
  const screeningCollapsed = screenedShare !== null && screenedShare < MIN_SCREENED_LANDFORM_SHARE
  if (screeningCollapsed) {
    const text = `Screening hides ${Math.round((1 - screenedShare!) * 100)}% of the landform the bare ground shows, so the screened figure is withheld. Turn screening off, or clear more timber round the eye.`
    warnings.push(text)
    gaps.push({ id: 'screening-collapsed', text, editor: 'run' })
  }
  const numericalReady =
    !screeningCollapsed &&
    input.settings.targetOffsetMeters === 0 &&
    !!land &&
    greenArea > 0 &&
    perspectiveByStation.some((value) => value !== null) &&
    verifiedGreen &&
    !!existingReady &&
    unknownStationCount === 0 &&
    underResolvedTargetIds.length === 0 &&
    missedMasks.length === 0 &&
    (!input.settings.screeningEnabled ||
      (!!canopy && (!!localCanopy || vegetation === 'complete') && !partialScreening))
  const inspection = context.inspection,
    inspectionPass = inspection ? passes.find((p) => p.target.id === inspection.targetId) : null
  const inspectionTarget = inspection && inspectionPass?.surface[inspection.sampleIndex],
    inspectionStation = inspection && stationPoints[inspection.stationIndex]
  return {
    ...(inspectionTarget && inspectionStation
      ? {
          sightlineProfile: traceSightlineProfile(
            source,
            inspectionStation,
            inspectionTarget,
            inspectionPass!.target.role === 'landscape' ? { ...options, targetOffsetMeters: 0 } : options,
            canopy ?? undefined,
          ),
        }
      : {}),
    landformDesign: reviewLandformDesign(
      source,
      land,
      passes.filter((p) => p.target.role === 'block'),
      stationPoints,
      eyeHeightMeters,
    ),
    // The eye height the run stood at, where a stand had its own (`AnalysisResult.settings`).
    settings:
      input.viewpoint.eyeHeightMeters === undefined
        ? { ...input.settings }
        : { ...input.settings, observerHeightMeters: eyeHeightMeters },
    stations: stationPoints,
    corridorLengthMeters: input.viewpoint.mode === 'corridor' ? lineLengthMeters(input.viewpoint.coordinates) : 0,
    assessmentStationIndex,
    largestVisibleAreaStationIndex,
    targets,
    perspectiveAlteration: perspectiveByStation[assessmentStationIndex],
    perspectiveByStation,
    planimetricAlteration: land ? asPercent(greenArea, plan) : null,
    landformAreaMeters: land?.target.areaMeters ?? null,
    landformForestedAreaMeters: land && verifiedGreen ? greenArea : null,
    recoveredOpeningCount: prepared.filter((t) => t.recovered).length,
    canopyCoverageFraction: inventoryCanopy?.coverageFraction() ?? null,
    canopyStandCount: inventoryCanopy ? canopyStands.length : 0,
    demTileCount: terrain.tileCount,
    demResolutionMeters: terrain.resolutionMeters,
    missingTileCount: terrain.missingTileCount,
    elapsedMs: Date.now() - start,
    inputSignature,
    inputSnapshot: JSON.parse(inputSignature) as AnalysisInput,
    activeLandformId: land?.target.id ?? null,
    actualSightlineCount: total,
    renderStands: canopyStands,
    quality: {
      terrain: unknownSightlines || unknownStationCount ? 'partial' : 'complete',
      vegetation,
      existingInventory,
      existingAssumed,
      greenBasis,
      unknownSightlines,
      unknownStationCount,
      underResolvedTargetIds,
      largestGroundCellPercent: land && greenArea > 0 ? (100 * Math.max(...land.areas)) / greenArea : null,
      numericalReady,
      warnings,
      gaps: numericalReady ? [] : gaps,
    },
  }
}

/** Least share of the bare-earth visible landform that screening may leave before its figure is withheld. */
export const MIN_SCREENED_LANDFORM_SHARE = 0.25

/** Visible landform area with screening over the area the bare ground shows, from any station. */
export function screenedLandformShare(any: Uint8Array, bareEarth: Uint8Array, areas: ArrayLike<number>): number | null {
  let screened = 0,
    bare = 0
  for (let i = 0; i < any.length; i++) {
    if (bareEarth[i]) bare += areas[i]
    if (any[i] === 1) screened += areas[i]
  }
  return bare > 0 ? screened / bare : null
}

/**
 * A test for Mercator points within `radiusMeters` of any station, hashed so a sightline's canopy
 * reads stay cheap. Always false for a radius of 0.
 */
export function eyeClearing(stations: ReadonlyArray<{ lng: number; lat: number }>, radiusMeters: number) {
  if (!(radiusMeters > 0) || !stations.length) return () => false
  const lat = stations[0].lat
  // Web Mercator units per metre at the stations' latitude.
  const r = radiusMeters / (40_075_016.686 * Math.cos((lat * Math.PI) / 180))
  const cells = new Map<string, Array<[number, number]>>()
  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity
  for (const station of stations) {
    const [x, y] = lngLatToMercator(station.lng, station.lat)
    const key = `${Math.floor(x / r)},${Math.floor(y / r)}`
    const list = cells.get(key) ?? []
    list.push([x, y])
    cells.set(key, list)
    west = Math.min(west, x)
    south = Math.min(south, y)
    east = Math.max(east, x)
    north = Math.max(north, y)
  }
  return (x: number, y: number) => {
    // Nearly every point a sightline reads is far from every station: no key to build for those.
    if (x < west - r || x > east + r || y < south - r || y > north + r) return false
    const cx = Math.floor(x / r),
      cy = Math.floor(y / r)
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cy - 1; j <= cy + 1; j++)
        for (const [sx, sy] of cells.get(`${i},${j}`) ?? []) if (Math.hypot(sx - x, sy - y) <= r) return true
    return false
  }
}
