/** Portable parts of the block planner used to make a plan in Field. The web
 * planner exposes these through plan, edits and exports as before. Keeping
 * the full review and legal readers out of this module is intentional. */
import type { Feature, FeatureCollection, Position } from 'geojson'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import { GPX_TYPE, shapesGpx } from '@/lib/forestry/shapesGpx'
import { list, object } from '@/lib/jsonGuards'
import { evaluateTreatments } from './standDynamics'
import type { Block, BlockShape, Plan, Schedule, ScheduleEntry, Shape } from './plan'

export const PLAN_FORMAT = 'pgmaps-block-plan/v2'
/** Five-year periods over fifty years, the horizon the patch calculation reports. */
export const PERIOD_STEP_YEARS = 5
export const PERIOD_COUNT = 11

export const periodYears = (start: number) =>
  Array.from({ length: PERIOD_COUNT }, (_, i) => start + i * PERIOD_STEP_YEARS)

export function emptyPlan(startYear = new Date().getFullYear()): Plan {
  return {
    format: PLAN_FORMAT,
    area: { district: '', ndu: '', startYear, source: 'Inventory and disturbance history not yet stated.' },
    baseline: [],
    blocks: [],
    schedules: [
      { id: 'none', name: 'No further harvest', entries: {} },
      { id: 'proposed', name: 'Proposed', entries: {} },
    ],
    reviewSchedule: 'proposed',
    reviews: {},
    landscape: {},
    packs: [],
  }
}

/** A short id not used by any of `taken`: `prefix-1`, `prefix-2`, … */
export function nextId(prefix: string, taken: Iterable<string>) {
  const used = new Set(taken)
  let n = 1
  while (used.has(`${prefix}-${n}`)) n++
  return `${prefix}-${n}`
}

// ---------------------------------------------------------------------------------------------
// Reading schedules

/**
 * When and in which shape `block` is cut under `schedule`. A followed schedule's year moves by
 * its offset; a block it does not cut stays uncut. A cycle of follows is refused by the parser,
 * and guarded here as well.
 */
export function requestedEntry(plan: Plan, scheduleId: string, blockId: string, seen: string[] = []): ScheduleEntry {
  const schedule = plan.schedules.find((s) => s.id === scheduleId)
  if (!schedule || seen.includes(scheduleId)) return { year: null }
  const own = schedule.entries[blockId]
  if (own) return own
  if (!schedule.follows) return { year: null }
  const base = requestedEntry(plan, schedule.follows.schedule, blockId, [...seen, scheduleId])
  return base.year === null ? base : { ...base, year: base.year + schedule.follows.years }
}

export const standWindow = (plan: Plan) => ({
  first: plan.area.startYear,
  last: plan.area.startYear + PERIOD_STEP_YEARS * (PERIOD_COUNT - 1),
})

/** The effective stand-replacing harvest used by the map, engine, reviews and exports. */
export function entryOf(plan: Plan, scheduleId: string, blockId: string): ScheduleEntry {
  const entry = requestedEntry(plan, scheduleId, blockId)
  if (!entry.treatments || entry.year === null) return entry
  const stand = plan.blocks.find((b) => b.id === blockId)?.stand
  const run = evaluateTreatments(standWindow(plan), stand, entry.year, entry.treatments)
  return run.reason ? { ...entry, year: null } : entry
}

/** Whether a block's entry in a schedule is its own, or read through the schedule it follows. */
export function entryIsOwn(plan: Plan, scheduleId: string, blockId: string) {
  return Boolean(plan.schedules.find((s) => s.id === scheduleId)?.entries[blockId])
}

export function shapeOf(block: Block, entry: ScheduleEntry): BlockShape {
  return block.shapes.find((s) => s.id === entry.shape) ?? block.shapes[0]
}

/** The harvests a schedule adds to the baseline, in block order. */
export function scheduleHarvests(plan: Plan, scheduleId: string) {
  return plan.blocks.flatMap((block) => {
    const entry = entryOf(plan, scheduleId, block.id)
    if (entry.year === null) return []
    const shape = shapeOf(block, entry)
    return [{ block, shape, year: entry.year }]
  })
}

const IN_BC = { west: -140, east: -114, south: 48, north: 61 }

function ring(value: unknown, label: string): Position[] {
  const points = list(value, label, 100_000, 4)
  for (const p of points) {
    if (
      !Array.isArray(p) ||
      p.length < 2 ||
      !Number.isFinite(p[0]) ||
      !Number.isFinite(p[1]) ||
      p[0] < IN_BC.west ||
      p[0] > IN_BC.east ||
      p[1] < IN_BC.south ||
      p[1] > IN_BC.north
    )
      throw Error(`${label} must hold WGS84 longitude and latitude pairs inside British Columbia.`)
  }
  const first = points[0] as number[],
    last = points.at(-1) as number[]
  if (first[0] !== last[0] || first[1] !== last[1]) throw Error(`${label} must be closed.`)
  return points as Position[]
}

export function parseShape(value: unknown, label: string): Shape {
  const g = object(value, label)
  if (g.type === 'Polygon')
    return {
      type: 'Polygon',
      coordinates: list(g.coordinates, label, 1000, 1).map((r, i) => ring(r, `${label} ring ${i + 1}`)),
    }
  if (g.type === 'MultiPolygon')
    return {
      type: 'MultiPolygon',
      coordinates: list(g.coordinates, label, 10_000, 1).map((poly, j) =>
        list(poly, `${label} part ${j + 1}`, 1000, 1).map((r, i) => ring(r, `${label} part ${j + 1} ring ${i + 1}`)),
      ),
    }
  throw Error(`${label} must be a Polygon or MultiPolygon.`)
}

/** A new block is cut at the first projection year in the schedule under review. */
export function addBlock(plan: Plan, name: string, geometry: Shape): { plan: Plan; id: string } {
  const id = nextId(
    'block',
    plan.blocks.map((b) => b.id),
  )
  const block = {
    id,
    name: name.trim() || `Block ${plan.blocks.length + 1}`,
    shapes: [{ id: 'shape-1', name: 'As proposed', geometry }],
  }
  const schedules = plan.schedules.map((s) =>
    s.id === plan.reviewSchedule ? { ...s, entries: { ...s.entries, [id]: { year: plan.area.startYear } } } : s,
  )
  return { plan: { ...plan, blocks: [...plan.blocks, block], schedules }, id }
}

export function setStand(plan: Plan, id: string, stand: Block['stand']): Plan {
  return { ...plan, blocks: plan.blocks.map((b) => (b.id === id ? { ...b, stand } : b)) }
}

export function renameBlock(plan: Plan, id: string, name: string): Plan {
  if (!name.trim()) return plan
  return { ...plan, blocks: plan.blocks.map((b) => (b.id === id ? { ...b, name: name.trim() } : b)) }
}

/**
 * Sets a block's own entry in a schedule. `undefined` clears it, so a schedule that follows
 * another reads the block through it again.
 */
export function setEntry(plan: Plan, scheduleId: string, blockId: string, entry: ScheduleEntry | undefined): Plan {
  return {
    ...plan,
    schedules: plan.schedules.map((s) => {
      if (s.id !== scheduleId) return s
      const entries = { ...s.entries }
      if (entry) entries[blockId] = entry.shape || entry.treatments ? entry : { year: entry.year }
      else delete entries[blockId]
      return { ...s, entries }
    }),
  }
}

export type NewSchedule =
  | { kind: 'empty'; name: string }
  | { kind: 'copy'; name: string; from: string }
  | { kind: 'follow'; name: string; from: string; years: number }

export function addSchedule(plan: Plan, spec: NewSchedule): { plan: Plan; id: string } {
  const id = nextId(
    'schedule',
    plan.schedules.map((s) => s.id),
  )
  const name = spec.name.trim() || `Schedule ${plan.schedules.length + 1}`
  let schedule: Schedule
  if (spec.kind === 'follow') schedule = { id, name, follows: { schedule: spec.from, years: spec.years }, entries: {} }
  else if (spec.kind === 'copy')
    schedule = {
      id,
      name,
      entries: Object.fromEntries(
        plan.blocks
          .map((b) => [b.id, requestedEntry(plan, spec.from, b.id)] as const)
          .filter(([, e]) => e.year !== null),
      ),
    }
  else schedule = { id, name, entries: {} }
  return { plan: { ...plan, schedules: [...plan.schedules, schedule] }, id }
}

export function blocksGeoJson(plan: Plan): FeatureCollection {
  const blocks: Feature[] = plan.blocks.flatMap((block) =>
    block.shapes.map((shape) => ({
      type: 'Feature',
      geometry: shape.geometry,
      properties: {
        layer: 'block',
        block: block.name,
        shape: shape.name,
        ...(plan.sales ? { timber_sale: plan.sales.find((s) => s.id === block.sale)?.name ?? null } : {}),
        gross_ha: Math.round(blockAreaHa(shape.geometry) * 100) / 100,
        ...Object.fromEntries(
          plan.schedules.map((s) => {
            const entry = entryOf(plan, s.id, block.id)
            const cut = entry.year !== null && (entry.shape ?? block.shapes[0].id) === shape.id
            return [`cut_${s.name}`, cut ? entry.year : null]
          }),
        ),
      },
    })),
  )
  const baseline: Feature[] = plan.baseline.map((d) => ({
    type: 'Feature',
    geometry: d.geometry,
    properties: {
      layer: 'baseline',
      name: d.name,
      kind: d.kind,
      year: d.year,
      year_basis: d.yearBasis,
      source: d.source ?? null,
    },
  }))
  return { type: 'FeatureCollection', features: [...blocks, ...baseline] }
}

export const blockFiles = {
  plan: {
    id: 'plan',
    label: 'Plan file',
    description: 'The plan, to reopen in the block planner and keep working.',
    fileName: 'block-plan.json',
    type: { mime: 'application/json', extension: 'json', description: 'Block plan' },
    needsResult: false,
  },
  geojson: {
    id: 'geojson',
    label: 'Blocks and baseline (GeoJSON)',
    description: 'Each block shape with the year each schedule cuts it, and each past disturbance, in WGS84.',
    fileName: 'block-plan.geojson',
    type: { mime: 'application/geo+json', extension: 'geojson', description: 'GeoJSON' },
    needsResult: false,
  },
  gpx: {
    id: 'gpx',
    label: 'Boundaries for a GPS (GPX)',
    description:
      'Each block boundary as a track, for a GPS or a phone map app. A walked GPX opens here as a block too.',
    fileName: 'block-plan.gpx',
    type: GPX_TYPE,
    needsResult: false,
  },
} as const

export function blockFile(plan: Plan, kind: keyof typeof blockFiles): string {
  if (kind === 'gpx')
    return shapesGpx(
      plan.blocks.flatMap((block) =>
        block.shapes.map((shape) => ({
          name: block.shapes.length > 1 ? `${block.name} · ${shape.name}` : block.name,
          note: `${blockAreaHa(shape.geometry).toFixed(1)} ha gross`,
          geometry: shape.geometry,
        })),
      ),
      'Block plan',
    )
  return JSON.stringify(kind === 'plan' ? plan : blocksGeoJson(plan), null, 2)
}
