import type { AccessReviewInput } from './accessReview'
import { runCableCoverage, type CoverScreen } from './cableCoverageRun'
import { volumeFromStands } from './cableVolume'
import { resolveConstraint } from './constraints'
import { runCooperatively } from './cooperative'
import { distance } from './engine'
import { LANDING_JOIN_M, resolveLandings } from './extractionLandings'
import {
  DEFAULT_EXTRACTION_SETTINGS,
  extractionGridFor,
  extractionOnGrid,
  prepareExtractionGrid,
  X_COVERED,
  maskPolygons,
  keepWithinBudget,
  type ExtractionGrid,
  type ExtractionResult,
} from './extractionReach'
import { groundTrendTerrain } from './groundTrend'
import type { HarvestPlanning } from './harvestPlanning'
import { DEFAULT_LANDING_OPTIONS, screenLandingSites, type LandingCandidate } from './landingSites'
import { DEFAULT_SKID_CELL_M, type SkidRoad } from './skidReach'
import type { Coordinate } from './types'

export interface ServiceInput {
  search: AccessReviewInput & { harvestBlock: GeoJSON.Polygon }
  plan: HarvestPlanning
  screen: CoverScreen
  signal?: AbortSignal
}
export interface HarvestService {
  totalHa: number
  servedHa: number
  servedM3: number | null
  additionalM3: number | null
  lostHa: number
  met: boolean
  mask: Uint8Array
}

export function measureService(
  cells: Int32Array,
  cellHa: number,
  states: Uint8Array[],
  density: Float32Array,
  plan: HarvestPlanning,
  baseline?: Uint8Array,
): HarvestService {
  const mask = new Uint8Array(density.length)
  let served = 0,
    volume = 0,
    gain = 0,
    lost = 0
  for (const i of cells) {
    if (states.some((state) => state[i] === X_COVERED)) {
      mask[i] = 1
      served++
      volume += density[i] * cellHa
      if (!baseline?.[i]) gain += density[i] * cellHa
    } else if (baseline?.[i]) lost++
  }
  const servedHa = served * cellHa
  const value =
    plan.targetUnit === 'ha' ? servedHa : plan.targetUnit === 'percent' ? (100 * served) / cells.length : volume
  return {
    mask,
    servedHa,
    totalHa: cells.length * cellHa,
    servedM3: Number.isFinite(volume) ? volume : null,
    additionalM3: Number.isFinite(gain) ? gain : null,
    lostHa: lost * cellHa,
    met: value + 1e-8 >= plan.target,
  }
}

export async function harvestGrid({ search, plan, signal }: ServiceInput, roads: SkidRoad[]) {
  const { context, harvestBlock, terrain, resolutionM } = search
  const eg = await runCooperatively(
    prepareExtractionGrid({
      block: harvestBlock,
      roads,
      ground: groundTrendTerrain(terrain, search.options.groundWindowM ?? 0),
      ...search.gridAt(search.starts[0].landing),
      barriers: context.flatMap((f) =>
        f.kind === 'stream' && f.geometry.type === 'LineString' ? [f.geometry.coordinates as Coordinate[]] : [],
      ),
      areas: context.flatMap((f) =>
        f.kind === 'avoid' && f.geometry.type === 'Polygon' && resolveConstraint(f).blocked
          ? [{ polygon: f.geometry, treatment: 'no-extraction' as const }]
          : [],
      ),
      cellM: Math.max(DEFAULT_SKID_CELL_M, resolutionM),
      offBlockM: 0,
      settings: {
        ...DEFAULT_EXTRACTION_SETTINGS,
        machine: plan.machine === 'mixed' ? 'skidder' : plan.machine,
        winchFrom: 'none',
      },
    }),
    { signal },
  )
  const stands = plan.areas.map((area) => {
    const feature = context.find((f) => f.id === area.id && f.kind === 'harvest')
    if (!feature || feature.geometry.type !== 'Polygon')
      throw Error('A timber volume area is missing. Reselect the inventory polygons.')
    return { geometry: feature.geometry, volumePerHa: area.density }
  })
  const density = volumeFromStands(
    eg,
    [...stands, { geometry: harvestBlock, volumePerHa: plan.density }],
    'Harvest plan',
  ).perHa
  return { eg, density }
}

export function findDecks({ search, plan }: ServiceInput, eg: ExtractionGrid, roadId: string, toward: Coordinate) {
  const { widthM, lengthM, maxMeanSlopePercent } = plan
  const screen = screenLandingSites(
    eg.sg,
    eg.sg.roads.filter((r) => r.road.id === roadId),
    search.context,
    { ...DEFAULT_LANDING_OPTIONS, widthM, lengthM, maxMeanSlopePercent },
  )
  return screen.candidates
    .filter((c) => c.insideBlock)
    .sort((a, b) => distance(a.centre, toward) - distance(b.centre, toward))
}

export async function serveDecks(
  { plan, screen, search, signal }: ServiceInput,
  { eg, density }: Awaited<ReturnType<typeof harvestGrid>>,
  decks: LandingCandidate[],
  baseline?: Uint8Array,
) {
  const { sg } = eg
  const placed = resolveLandings(
    sg,
    decks.map((d, i) => ({
      id: 'deck-' + i,
      name: 'Deck ' + (i + 1),
      status: 'proposed',
      yarder: 'either',
      source: 'site',
      coordinates: [d.centre],
    })),
  )
  if (
    placed.landings.length !== decks.length ||
    placed.landings.some((l) => l.roadDistanceM === null || l.roadDistanceM > LANDING_JOIN_M)
  )
    throw Error('Move the deck centre within ' + LANDING_JOIN_M + ' m of the truck road and onto the block grid.')
  const grid = { ...eg, landings: placed.landings }
  let ground: ExtractionResult | undefined
  const states: Uint8Array[] = []
  if (plan.machine !== 'cable') {
    ground = await runCooperatively(extractionOnGrid(grid), { signal })
    states.push(ground.state.states)
  }
  if (plan.machine === 'mixed' || plan.machine === 'cable') {
    const cable = extractionGridFor(grid, { ...grid.settings, machine: 'cable' })
    states.push(
      (
        await runCableCoverage({ eg: cable, terrain: search.terrain, compare: false, barriersStop: true }, screen, {
          signal,
        })
      ).after.state.states,
    )
  }
  const service = measureService(sg.blockCells, sg.grid.cellM ** 2 / 10000, states, density, plan, baseline)
  const unserved = keepWithinBudget(
    maskPolygons(sg, (i) => !!sg.block[i] && !service.mask[i]).map((polygon) => ({
      vertices: polygon.reduce((n, ring) => n + ring.length, 0),
      feature: {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: polygon.map((ring) => ring.map((p) => sg.toLonLat(p))) },
        properties: { kind: 'extraction-class', fill: true, color: '#dc2626', label: 'Unserved or unknown' },
      },
    })),
  )
  return { service, unserved, ground }
}
