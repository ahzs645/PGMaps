/**
 * The block plan (`pgmaps-block-plan/v2`): what a planner makes in `/dev/forestry/block-planning`.
 *
 * - The **area** is the Objective C reporting unit (historic district and natural disturbance
 *   sub-unit), the projection's first year and where the inventory came from.
 * - The **baseline** is what already happened: harvests and stand-replacing disturbances every
 *   schedule shares. It is evidence with a date and a source, never a block.
 * - **Blocks** are the proponent's cutblocks: an identity and one or more shapes. A second shape
 *   is a reconfigured version of the same block, chosen per schedule.
 * - **Schedules** say when each block is cut (or that it is not), and which shape. A schedule may
 *   follow another one shifted by a number of years ("deferred ten years"); its own entries then
 *   override the followed schedule block by block.
 * - **Reviews** are kept per block, independent of the year shown on the map; a block's stream
 *   crossings each keep their own review, per block and schedule (`crossings/`).
 *
 * DOM- and network-free. Parsed by hand (`src/lib/jsonGuards.ts`): a file that does not read is
 * refused with the field named, never repaired.
 */
import { evaluateTreatments, parseStand, parseTreatments, type StandObservation, type Treatment } from './standDynamics'
import { parseDocumentTitle, withDocumentTitle } from '@/lib/documentTitle'
import type { MultiPolygon, Polygon, Position } from 'geojson'
import { bool, int, list, object, oneOf, optional, text, type JsonObject } from '@/lib/jsonGuards'
import type {
  BoardCheckRecord,
  OldForestChoices,
  OldForestPoolUnit,
  OldForestRecord,
  OldForestYear,
  PlanChecks,
} from './records'
import { CORRIDOR_KINDS, OLD_FOREST_EXCLUDED_KINDS } from './records'
import {
  REPRESENTATION_BREAKDOWNS,
  type OldForestRepresentation,
  type RepresentationRow,
} from './oldForest/representation'
import type { FactSet } from '../../../packages/legal-rules/src/contract'
import { districts, table } from '../forest-patches/project'
import { groundReadServes, parseGroundRead, parseGroundReads, type GroundRead } from './ground/record'
import { parseCrossings, type CrossingRecord } from './crossings/record'
import { parseCrossingReads, type CrossingRead } from './crossings/candidates'
import { parseAcquisition, type Acquisition } from './acquire/record'
import {
  parseMackenzieChoices,
  parseMackenzieRecord,
  type MackenzieOldForestChoices,
} from './oldForest/mackenzieRecord'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import { z } from 'zod'
import { historySchema, type HistoryEntry } from './review/history'
import { parseApprovalCase } from '@/lib/legal/review/approvalCase'
export type { ReviewCase } from '@/lib/legal/review/reviewCase'

export const PLAN_FORMAT = 'pgmaps-block-plan/v2'
export const YEAR_RANGE = [1600, 2250] as const
export const START_YEAR_RANGE = [1800, 2200] as const
/** Five-year periods over fifty years, the horizon the patch calculation reports. */
export const PERIOD_STEP_YEARS = 5
export const PERIOD_COUNT = 11

export const disturbanceKinds = ['harvest', 'fire', 'insect', 'other', 'unspecified'] as const
export type DisturbanceKind = (typeof disturbanceKinds)[number]
export const disturbanceKindLabels: Record<DisturbanceKind, string> = {
  harvest: 'Harvest',
  fire: 'Wildfire',
  insect: 'Insect',
  other: 'Other stand-replacing',
  unspecified: 'Not stated',
}
export const yearBases = ['editor-default', 'source-attribute', 'plan-entry'] as const
export type YearBasis = (typeof yearBases)[number]
export const yearBasisLabels: Record<YearBasis, string> = {
  'editor-default': 'Year assumed: the source gave none',
  'source-attribute': 'Year from the source',
  'plan-entry': 'Year entered in the plan',
}

export type Shape = Polygon | MultiPolygon

export interface Area {
  /** Historic forest district, or '' before the planner chooses one. */
  district: string
  /** Natural disturbance sub-unit (Table 7), or '' before the planner chooses one. */
  ndu: string
  startYear: number
  /** Where the inventory and disturbance history came from, and what they cover. */
  source: string
  /** The inventory's own date, when the planner has it (YYYY-MM-DD). */
  snapshotDate?: string
  /** Plan, tenure and order versions the planner relied on, for the reviewer to check. */
  applicabilityEvidence?: string
  /**
   * The reporting unit's boundary, supplied by the planner: the order's Map 1 sub-unit within the
   * historic district. Past disturbances read from DataBC are clipped to it.
   */
  unit?: { source: string; geometry: Shape }
  /**
   * With a unit: `whole` (the default) builds patches from disturbances inside the unit and beyond it,
   * classes each by its whole size and counts its young area inside; `clipped` cuts patches at the
   * boundary. Whole reproduced the Board's largest class for Prince George, Moist Interior - Mountain
   * within about a point in 2015 and 2018; clipped found none.
   */
  patchExtent?: 'whole' | 'clipped'
  /** The last DataBC read: from which year, how far past the unit, and when. */
  baselineRead?: { fromYear: number; marginMetres: number; readOn: string }
}

export interface Disturbance {
  id: string
  name: string
  kind: DisturbanceKind
  year: number
  yearBasis: YearBasis
  source?: string
  geometry: Shape
}

export interface BlockShape {
  canopyNote?: string
  id: string
  name: string
  geometry: Shape
}

export interface Block {
  id: string
  name: string
  /** The first shape is the block as proposed; the others are reconfigured versions. */
  shapes: BlockShape[]
  /** A block's dated inventory and optional user-supplied yield table, shared by its alternatives. */
  stand?: StandObservation
  source?: string
}

/** `year: null` means the block is not cut in this schedule. */
export interface ScheduleEntry {
  year: number | null
  /** A shape id of the block; absent means the block's first shape. */
  shape?: string
  /** Linked entries ending at the specified year. No early treatment resets patch age. */
  treatments?: Treatment[]
}

export interface Schedule {
  id: string
  name: string
  note?: string
  /** Follow another schedule moved by a number of years. Own entries override it per block. */
  follows?: { schedule: string; years: number }
  entries: Record<string, ScheduleEntry>
}

export interface RangeReview {
  block: string
  schedule: string
  shape: string
  footprint: string
  harvestYear: number | null
  reference?: string
  review: ReviewCase
  /** DataBC layers read against the footprint: candidates the reviewer weighs, never an answer. */
  mapped?: MappedEvidence
}

export const MAPPED_LAYERS = [
  'ada-sra',
  'range-tenure',
  'crown-grazing',
  'range-pasture',
  'range-improvement-lines',
  'range-improvement-points',
  'natural-barriers',
] as const
export type MappedLayerId = (typeof MAPPED_LAYERS)[number]
/**
 * Which list a mapped feature goes in: the order an ADA or SRA polygon belongs to; a range
 * tenure's spatial life cycle; a Tantalis grazing tenure's stage and type; a range pasture; a range
 * development's kind; or a natural range barrier's feature group.
 */
export const MAPPED_GROUPS = [
  'omineca-order',
  'robson-valley-order',
  'active',
  'pending',
  'retired',
  'lease',
  'section-15',
  'section-16',
  'section-17',
  'application',
  'reserve',
  'pasture',
  'fence',
  'gate',
  'cattleguard',
  'water-development',
  'corral',
  'crossing',
  'stock-trail',
  'barrier-topological',
  'barrier-vegetation',
  'barrier-water',
  'other',
] as const
export type MappedGroup = (typeof MAPPED_GROUPS)[number]

export interface MappedFeature {
  /** DataBC's identifier as it prints: the order polygon's id, the RAN file and block, the Crown lands file. */
  id: string
  /** What the feature is, as DataBC names it. */
  name: string
  group: MappedGroup
  /** The other attributes kept, each "label: value" as DataBC gives it. */
  details: string[]
  /** Areas: the overlap with the footprint. */
  overlapHa?: number
  /** Areas: the overlap as a percentage of the footprint. */
  sharePercent?: number
  /** Lines: metres within the layer's `marginM` of the footprint, inside included. */
  lengthM?: number
  /** Lines: metres inside the footprint. */
  insideLengthM?: number
  /** Points: how many of the record's points lie within the layer's `marginM`, inside included. */
  count?: number
  /** Points: how many lie inside the footprint. */
  insideCount?: number
}

export interface MappedLayer {
  layer: MappedLayerId
  /** Truncated: DataBC held more records than the read keeps, so the list is incomplete. */
  status: 'read' | 'failed' | 'truncated'
  message?: string
  features: MappedFeature[]
  /** The footprint each group covers, with overlapping features counted once. Areas only. */
  covered: { group: MappedGroup; ha: number }[]
  /** Lines and points: how far past the footprint's edge they are measured (`NEAR_FOOTPRINT_METRES`). */
  marginM?: number
  /** Lines: each group's length near and inside the footprint, shared stretches counted once. */
  lengths?: { group: MappedGroup; lengthM: number; insideLengthM: number }[]
  /** Points: each group's points near and inside the footprint. */
  counts?: { group: MappedGroup; count: number; insideCount: number }[]
}

export interface MappedEvidence {
  readOn: string
  /** The shape and footprint signature read; a different footprint makes the read out of date. */
  shape: string
  footprint: string
  footprintHa: number
  layers: MappedLayer[]
}

/** D.5(a): the old-forest recruitment strategy, which the order has submitted, approved and followed. */
export interface RecruitmentRecord {
  /** The recruitment analysis relied on: PGMaps does not model old forest yet. */
  analysis?: string
  strategy?: string
  submitted?: string
  approved?: string
  /** Who approved it: the minister's designate the order names. */
  approver?: string
  reference?: string
}

/** D.5(b): the young-forest patch rationale, which the order has submitted (no approval step). */
export interface RationaleRecord {
  submitted?: string
  reference?: string
}

/** The landscape-level review: the order's pack, the measured trend and the D.5 records. */
export interface LandscapeReview {
  /** The planner's draft D.5(b) rationale. */
  rationale?: string
  /** The Prince George order's case: applicability, determinations and D.1–D.4 claims. */
  review?: ReviewCase
  /** The later year of the five-year interval the trend is measured over. */
  trendYear?: number
  pathways?: { a?: RecruitmentRecord; b?: RationaleRecord }
}

export interface Plan {
  format: typeof PLAN_FORMAT
  /**
   * The title the summary prints (`src/lib/documentTitle.ts`). Absent, it follows "Block plan assessment"; stored only
   * when the planner typed one, so a plan without it writes and reads as before.
   */
  title?: string
  area: Area
  baseline: Disturbance[]
  blocks: Block[]
  schedules: Schedule[]
  /** The schedule a review reads its landscape figures from: the proposal under review. */
  reviewSchedule: string
  reviews: Record<string, ReviewCase>
  history?: HistoryEntry[]
  /** Grazing and silviculture evidence for one footprint and harvest entry in a schedule. */
  rangeReviews?: RangeReview[]
  landscape: LandscapeReview
  /** Mapped riparian zones, as read (`riparian.ts`). */
  zones?: { source: string; layer: unknown }
  /** Rule pack releases the reviews use that are not built in, so the file opens anywhere. */
  packs: unknown[]
  /** The planning index's weights, by indicator (`planningIndex.ts`). Absent: equal weights. */
  indexWeights?: Record<string, number>
  /** The reviewer's choices for Objectives A and B (`oldForest/`). Absent: not assessed. */
  oldForest?: OldForestChoices
  /** The reviewer's choices for the Mackenzie order's old forest (`oldForest/mackenzie.ts`). Absent: not assessed. */
  mackenzieOldForest?: MackenzieOldForestChoices
  /** Calculations kept with the plan, each keyed to its inputs (`records.ts`). */
  checks?: PlanChecks
  /** "On this ground": the instruments read on a block's footprint, per block and schedule (`ground/`). */
  groundReads?: GroundRead[]
  /**
   * Stream crossings, each with its own review over the crossing releases, per block and schedule
   * and keyed to the footprint (`crossings/`). Absent in a plan that lists none.
   */
  crossings?: CrossingRecord[]
  /**
   * Crossings read from the road designer's register or DataBC's layers, per block, schedule and
   * source and keyed to the footprint, before the reviewer adds them (`crossings/candidates.ts`).
   * Absent in a plan with none.
   */
  crossingReads?: CrossingRead[]
  /**
   * Getting the records a review lacks: the identifiers a request quotes, each request's status and
   * what came back, as the reviewer's transcription (`acquire/`). Absent in a plan that has none.
   */
  acquisition?: Acquisition
}

/** The unit the patch calculation counts within, or none: the plan's unit unless patches are cut at it. */
export const countingUnit = (plan: Pick<Plan, 'area'>) =>
  plan.area.unit && plan.area.patchExtent !== 'clipped' ? plan.area.unit.geometry : undefined

export const periodYears = (start: number) =>
  Array.from({ length: PERIOD_COUNT }, (_, i) => start + i * PERIOD_STEP_YEARS)

// ---------------------------------------------------------------------------------------------
// Making plans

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

function rectangle(west: number, south: number, width: number, height: number): Polygon {
  return {
    type: 'Polygon',
    coordinates: [
      [
        [west, south],
        [west + width, south],
        [west + width, south + height],
        [west, south + height],
        [west, south],
      ],
    ],
  }
}

/** The synthetic teaching landscape: two past openings, one block, cut now or ten years later. */
export function samplePlan(): Plan {
  const plan = emptyPlan(2026)
  return {
    ...plan,
    area: {
      district: 'Prince George',
      ndu: 'Moist Interior - Mountain',
      startYear: 2026,
      source: 'Synthetic demonstration near Prince George. Reporting unit chosen for illustration.',
    },
    baseline: [
      {
        id: 'opening-a',
        name: 'Opening A',
        kind: 'harvest',
        year: 2011,
        yearBasis: 'plan-entry',
        geometry: rectangle(-122.78, 53.99, 0.009, 0.005),
      },
      {
        id: 'opening-b',
        name: 'Opening B',
        kind: 'harvest',
        year: 2021,
        yearBasis: 'plan-entry',
        geometry: rectangle(-122.755, 53.991, 0.009, 0.005),
      },
    ],
    blocks: [
      {
        id: 'block-1',
        name: 'Block 1',
        stand: {
          year: 2026,
          age: 70,
          source: 'Prince George · Synthetic inventory and yield curve',
          curve: [
            { age: 0, volume: 0 },
            { age: 20, volume: 18 },
            { age: 40, volume: 108 },
            { age: 60, volume: 214 },
            { age: 80, volume: 286 },
            { age: 100, volume: 326 },
            { age: 120, volume: 340 },
          ],
          history: [
            { year: 1956, note: 'Stand established' },
            { year: 2026, note: 'Sample inventory' },
          ],
        },
        shapes: [{ id: 'shape-1', name: 'As proposed', geometry: rectangle(-122.7701, 53.99, 0.009, 0.005) }],
      },
    ],
    schedules: [
      { id: 'none', name: 'No further harvest', entries: {} },
      { id: 'proposed', name: 'Proposed', entries: { 'block-1': { year: 2026 } } },
      { id: 'deferred', name: 'Deferred 10 years', follows: { schedule: 'proposed', years: 10 }, entries: {} },
    ],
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

/** The engine's footprint ids, so a calculated patch can be traced to what the planner named. */
export const baselineFootprintId = (id: string) => 'd:' + id
export const blockFootprintId = (id: string) => 'b:' + id

/** A footprint id from the engine as the planner named it. */
export function footprintName(plan: Plan, id: string) {
  if (id.startsWith('d:')) return plan.baseline.find((d) => d.id === id.slice(2))?.name ?? id
  if (id.startsWith('b:')) return plan.blocks.find((b) => b.id === id.slice(2))?.name ?? id
  return id
}

// ---------------------------------------------------------------------------------------------
// Parsing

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

const optionalText = (source: JsonObject, key: string, label: string, max = 20_000) =>
  optional(source, key, (v) => {
    if (typeof v !== 'string' || v.length > max) throw Error(`${label} must be text of at most ${max} characters.`)
    return v
  })

function uniqueIds<T extends { id: string }>(items: T[], label: string) {
  const seen = new Set<string>()
  for (const item of items) {
    if (seen.has(item.id)) throw Error(`${label} ${item.id} appears twice.`)
    seen.add(item.id)
  }
  return items
}

const num = (v: unknown, label: string, min = 0, max = 1e9) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max)
    throw Error(`${label} must be a number from ${min} to ${max}.`)
  return v
}
const numOrNull = (v: unknown, label: string, min = 0, max = 1e9) => (v === null ? null : num(v, label, min, max))
const day = (v: unknown, label: string) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw Error(`${label} must be YYYY-MM-DD.`)
  return v
}

function parseOldForestChoices(value: unknown): OldForestChoices {
  const o = object(value, 'oldForest')
  return {
    district: oneOf(o.district, 'oldForest.district', districts),
    unit: text(o.unit, 'oldForest.unit', 10),
    countNonLegalOgmas: bool(o.countNonLegalOgmas, 'oldForest.countNonLegalOgmas'),
    countParks: bool(o.countParks, 'oldForest.countParks'),
    interiorMethod: oneOf(o.interiorMethod, 'oldForest.interiorMethod', ['2005', '2004'] as const),
    cflbEnteredHa: optional(o, 'cflbEnteredHa', (v) => num(v, 'oldForest.cflbEnteredHa', 1, 10_000_000)),
    cflbSource: optionalText(o, 'cflbSource', 'oldForest.cflbSource', 2000),
    retentionAreas: uniqueIds(
      list(o.retentionAreas ?? [], 'oldForest.retentionAreas', 5000).map((r, i) => {
        const a = object(r, `retention area ${i + 1}`)
        return {
          id: text(a.id, `retention area ${i + 1} id`),
          name: text(a.name, `retention area ${i + 1} name`, 500),
          reference: text(a.reference ?? '', `retention area ${i + 1} reference`, 2000),
          geometry: parseShape(a.geometry, `retention area ${i + 1}`),
        }
      }),
      'Retention area',
    ),
    // D.4 and D.2 are present only when the reviewer chose them, so older plans read exactly as before.
    ...(o.younger === undefined ? {} : { younger: parseYoungerChoice(o.younger) }),
    ...(o.pooledWith === undefined ? {} : { pooledWith: parsePooledWith(o.pooledWith, o) }),
  }
}

/** D.4 as the reviewer left it: the age may still be blank and the benefit empty while it is being written. */
function parseYoungerChoice(value: unknown): NonNullable<OldForestChoices['younger']> {
  const y = object(value, 'oldForest.younger')
  if (typeof y.benefit !== 'string' || y.benefit.length > 20_000)
    throw Error('oldForest.younger.benefit must be text of at most 20000 characters.')
  const fromAge = optional(y, 'fromAge', (v) => int(v, 'oldForest.younger.fromAge', 1, 1000))
  return fromAge === undefined ? { benefit: y.benefit } : { fromAge, benefit: y.benefit }
}

/** D.2's pooled units: each named once, never the chosen unit itself. */
function parsePooledWith(value: unknown, choices: JsonObject): NonNullable<OldForestChoices['pooledWith']> {
  const pooled = list(value, 'oldForest.pooledWith', 47).map((v, i) => {
    const label = `oldForest.pooledWith ${i + 1}`
    const u = object(v, label)
    const cflbEnteredHa = optional(u, 'cflbEnteredHa', (x) => num(x, `${label} cflbEnteredHa`, 1, 10_000_000))
    const cflbSource = optionalText(u, 'cflbSource', `${label} cflbSource`, 2000)
    return {
      district: oneOf(u.district, `${label} district`, districts),
      unit: text(u.unit, `${label} unit`, 10),
      ...(cflbEnteredHa === undefined ? {} : { cflbEnteredHa }),
      ...(cflbSource ? { cflbSource } : {}),
    }
  })
  const keys = [`${choices.district}|${choices.unit}`, ...pooled.map((u) => `${u.district}|${u.unit}`)]
  if (new Set(keys).size !== keys.length) throw Error('oldForest.pooledWith names a unit twice.')
  return pooled
}

function parseOldForestCounts(value: unknown, label: string): OldForestRecord['counts'] {
  const counts = object(value, label)
  return {
    stands: int(counts.stands, `${label}.stands`, 0, 1e7),
    ogmas: int(counts.ogmas, `${label}.ogmas`, 0, 1e7),
    parks: int(counts.parks, `${label}.parks`, 0, 1e7),
    retention: int(counts.retention, `${label}.retention`, 0, 1e7),
    corridors: int(counts.corridors, `${label}.corridors`, 0, 1e7),
  }
}

function parseOldForestSchedules(value: unknown, label: string): OldForestRecord['schedules'] {
  return list(value, `${label}.schedules`, 50).map((s, i) => {
    const o = object(s, `${label} schedule ${i + 1}`)
    return {
      schedule: text(o.schedule, `${label} schedule ${i + 1}`),
      years: list(o.years, `${label} schedule ${i + 1} years`, 50).map((y, j) =>
        parseOldForestYear(y, `${label} schedule ${i + 1} year ${j + 1}`),
      ),
    }
  })
}

const optionalRepresentation = (o: JsonObject, label: string) => {
  const r = optional(o, 'representation', (v) => parseRepresentation(v, `${label} representation`))
  return r ? { representation: r } : {}
}

/** D.3's summary of a kept record; absent in records made before it. */
function parseRepresentation(value: unknown, label: string): OldForestRepresentation {
  const o = object(value, label)
  const row = (v: unknown, at: string): RepresentationRow => {
    const r = object(v, at)
    return {
      key: text(r.key, `${at} key`, 60),
      cflbHa: num(r.cflbHa, `${at} cflbHa`),
      oldHa: num(r.oldHa, `${at} oldHa`),
      nonPineOldHa: num(r.nonPineOldHa, `${at} nonPineOldHa`),
    }
  }
  return {
    schedule: text(o.schedule, `${label} schedule`),
    years: list(o.years, `${label} years`, 50).map((y, i) => {
      const at = `${label} year ${i + 1}`
      const yo = object(y, at)
      const by = object(yo.by, `${at} by`)
      return {
        year: int(yo.year, `${at} year`, ...YEAR_RANGE),
        interiorHa: numOrNull(yo.interiorHa, `${at} interiorHa`),
        interiorNonPineHa: numOrNull(yo.interiorNonPineHa, `${at} interiorNonPineHa`),
        by: Object.fromEntries(
          REPRESENTATION_BREAKDOWNS.map((b) => [
            b,
            list(by[b], `${at} ${b}`, 500).map((r, j) => row(r, `${at} ${b} row ${j + 1}`)),
          ]),
        ) as OldForestRepresentation['years'][number]['by'],
      }
    }),
  }
}

/** D.4, D.2 and D.3 parts of a kept record; absent when not used, so older records read as before. */
function parseOldForestExtras(r: JsonObject): Pick<OldForestRecord, 'younger' | 'pool' | 'representation'> {
  const younger = optional(r, 'younger', (v) => {
    const y = object(v, 'checks.oldForest.younger')
    return {
      fromAge: int(y.fromAge, 'checks.oldForest.younger.fromAge', 1, 1000),
      benefit: text(y.benefit, 'checks.oldForest.younger.benefit', 20_000),
    }
  })
  const pool = optional(r, 'pool', (v) =>
    list(v, 'checks.oldForest.pool', 48, 2).map((u, i): OldForestPoolUnit => {
      const label = `checks.oldForest.pool ${i + 1}`
      const o = object(u, label)
      const cflbEnteredHa = optional(o, 'cflbEnteredHa', (x) => num(x, `${label} cflbEnteredHa`, 1, 10_000_000))
      return {
        district: oneOf(o.district, `${label} district`, districts),
        unit: text(o.unit, `${label} unit`, 10),
        source: text(o.source, `${label} source`, 2000),
        cflbProxyHa: num(o.cflbProxyHa, `${label} cflbProxyHa`),
        ...(cflbEnteredHa === undefined ? {} : { cflbEnteredHa }),
        gisFraction: numOrNull(o.gisFraction, `${label} gisFraction`, 0, 1),
        projectedYear: int(o.projectedYear, `${label} projectedYear`, ...YEAR_RANGE),
        counts: parseOldForestCounts(o.counts, `${label} counts`),
        schedules: parseOldForestSchedules(o.schedules, label),
        calibration2019:
          o.calibration2019 === null ? null : parseOldForestYear(o.calibration2019, `${label} calibration2019`),
        ...optionalRepresentation(o, label),
      }
    }),
  )
  return {
    ...(younger ? { younger } : {}),
    ...(pool ? { pool } : {}),
    ...optionalRepresentation(r, 'checks.oldForest'),
  }
}

function parseOldForestYear(value: unknown, label: string): OldForestYear {
  const y = object(value, label)
  return {
    year: int(y.year, `${label} year`, ...YEAR_RANGE),
    cflbHa: num(y.cflbHa, `${label} cflbHa`),
    requiredOldHa: num(y.requiredOldHa, `${label} requiredOldHa`),
    oldHa: num(y.oldHa, `${label} oldHa`),
    countedNotOldHa: num(y.countedNotOldHa, `${label} countedNotOldHa`),
    requiredNonPineHa: numOrNull(y.requiredNonPineHa, `${label} requiredNonPineHa`),
    nonPineOldHa: num(y.nonPineOldHa, `${label} nonPineOldHa`),
    unknownAgeHa: num(y.unknownAgeHa, `${label} unknownAgeHa`),
    requiredInteriorHa: num(y.requiredInteriorHa, `${label} requiredInteriorHa`),
    interiorHa: numOrNull(y.interiorHa, `${label} interiorHa`),
    ...parseYoungerYear(y, label),
  }
}

/** D.4's figures for a year, present only when it was on. */
function parseYoungerYear(y: JsonObject, label: string): Partial<OldForestYear> {
  if (y.d4OldSupplyHa === undefined) return {}
  return {
    d4OldSupplyHa: num(y.d4OldSupplyHa, `${label} d4OldSupplyHa`),
    d4OldHa: num(y.d4OldHa, `${label} d4OldHa`),
    d4InteriorSupplyHa: numOrNull(y.d4InteriorSupplyHa, `${label} d4InteriorSupplyHa`),
    d4InteriorHa: numOrNull(y.d4InteriorHa, `${label} d4InteriorHa`),
  }
}

function parseChecks(value: unknown): PlanChecks {
  const c = object(value, 'checks')
  return {
    board: optional(c, 'board', (v): BoardCheckRecord => {
      const b = object(v, 'checks.board')
      return {
        ranOn: day(b.ranOn, 'checks.board.ranOn'),
        key: text(b.key, 'checks.board.key', 40),
        firesLeftOut: optional(b, 'firesLeftOut', (v) => int(v, 'checks.board.firesLeftOut', 0, 1e7)),
        years: list(b.years, 'checks.board.years', 10).map((y, i) => {
          const o = object(y, `checks.board year ${i + 1}`)
          return {
            year: int(o.year, `checks.board year ${i + 1}`, ...YEAR_RANGE),
            shares: list(o.shares, `checks.board year ${i + 1} shares`, 10).map((s) =>
              numOrNull(s, `checks.board year ${i + 1} share`, 0, 100),
            ),
            unclassifiedHa: optional(o, 'unclassifiedHa', (v) => num(v, 'Unclassified hectares')),
            totalHa: num(o.totalHa, `checks.board year ${i + 1} totalHa`),
          }
        }),
      }
    }),
    oldForest: optional(c, 'oldForest', (v): OldForestRecord => {
      const r = object(v, 'checks.oldForest')
      const counts = object(r.counts, 'checks.oldForest.counts')
      return {
        ranOn: day(r.ranOn, 'checks.oldForest.ranOn'),
        readOn: day(r.readOn, 'checks.oldForest.readOn'),
        key: text(r.key, 'checks.oldForest.key', 40),
        district: oneOf(r.district, 'checks.oldForest.district', districts),
        unit: text(r.unit, 'checks.oldForest.unit', 10),
        source: text(r.source, 'checks.oldForest.source', 2000),
        cflbProxyHa: num(r.cflbProxyHa, 'checks.oldForest.cflbProxyHa'),
        gisFraction: numOrNull(r.gisFraction, 'checks.oldForest.gisFraction', 0, 1),
        projectedYear: int(r.projectedYear, 'checks.oldForest.projectedYear', ...YEAR_RANGE),
        counts: {
          stands: int(counts.stands, 'checks.oldForest.counts.stands', 0, 1e7),
          ogmas: int(counts.ogmas, 'checks.oldForest.counts.ogmas', 0, 1e7),
          parks: int(counts.parks, 'checks.oldForest.counts.parks', 0, 1e7),
          retention: int(counts.retention, 'checks.oldForest.counts.retention', 0, 1e7),
          corridors: int(counts.corridors, 'checks.oldForest.counts.corridors', 0, 1e7),
        },
        excluded: optional(r, 'excluded', (v) =>
          list(v, 'checks.oldForest.excluded', OLD_FOREST_EXCLUDED_KINDS.length).map((e, i) => {
            const o = object(e, `checks.oldForest.excluded ${i + 1}`)
            return {
              kind: oneOf(o.kind, `checks.oldForest.excluded ${i + 1} kind`, OLD_FOREST_EXCLUDED_KINDS),
              records: int(o.records, `checks.oldForest.excluded ${i + 1} records`, 0, 1e7),
              grossHa: num(o.grossHa, `checks.oldForest.excluded ${i + 1} grossHa`),
              cflbHa: num(o.cflbHa, `checks.oldForest.excluded ${i + 1} cflbHa`),
            }
          }),
        ),
        corridorKinds: optional(r, 'corridorKinds', (v) => {
          const o = object(v, 'checks.oldForest.corridorKinds')
          return Object.fromEntries(
            CORRIDOR_KINDS.flatMap((k) =>
              o[k] === undefined ? [] : [[k, int(o[k], `checks.oldForest.corridorKinds.${k}`, 0, 1e7)]],
            ),
          )
        }),
        schedules: list(r.schedules, 'checks.oldForest.schedules', 50).map((s, i) => {
          const o = object(s, `checks.oldForest schedule ${i + 1}`)
          return {
            schedule: text(o.schedule, `checks.oldForest schedule ${i + 1}`),
            years: list(o.years, `checks.oldForest schedule ${i + 1} years`, 50).map((y, j) =>
              parseOldForestYear(y, `checks.oldForest schedule ${i + 1} year ${j + 1}`),
            ),
          }
        }),
        calibration2019:
          r.calibration2019 === null ? null : parseOldForestYear(r.calibration2019, 'checks.oldForest.calibration2019'),
        ...parseOldForestExtras(r),
      }
    }),
    mackenzieOldForest: optional(c, 'mackenzieOldForest', parseMackenzieRecord),
  }
}

function parseArea(value: unknown): Area {
  const a = object(value, 'area')
  const district = typeof a.district === 'string' ? a.district : ''
  const ndu = typeof a.ndu === 'string' ? a.ndu : ''
  if (district && !districts.includes(district))
    throw Error(`area.district ${district} is not a historic district of the order.`)
  if (ndu && !table.targets.some((t) => t.ndu === ndu)) throw Error(`area.ndu ${ndu} has no Table 7 target.`)
  return {
    district,
    ndu,
    startYear: int(a.startYear, 'area.startYear', ...START_YEAR_RANGE),
    source: (() => {
      if (typeof a.source !== 'string' || a.source.length > 2000)
        throw Error('area.source must be text of at most 2000 characters.')
      return a.source
    })(),
    snapshotDate: optional(a, 'snapshotDate', (v) => {
      if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw Error('area.snapshotDate must be YYYY-MM-DD.')
      return v
    }),
    applicabilityEvidence: optionalText(a, 'applicabilityEvidence', 'area.applicabilityEvidence'),
    patchExtent: optional(a, 'patchExtent', (v) => oneOf(v, 'area.patchExtent', ['whole', 'clipped'] as const)),
    baselineRead: optional(a, 'baselineRead', (v) => {
      const r = object(v, 'area.baselineRead')
      if (typeof r.readOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.readOn))
        throw Error('area.baselineRead.readOn must be YYYY-MM-DD.')
      return {
        fromYear: int(r.fromYear, 'area.baselineRead.fromYear', ...YEAR_RANGE),
        marginMetres: int(r.marginMetres, 'area.baselineRead.marginMetres', 0, 50_000),
        readOn: r.readOn,
      }
    }),
    unit: optional(a, 'unit', (v) => {
      const u = object(v, 'area.unit')
      return {
        source: text(u.source, 'area.unit.source', 2000),
        geometry: parseShape(u.geometry, 'area.unit.geometry'),
      }
    }),
  }
}

function parseDisturbance(value: unknown, i: number): Disturbance {
  const label = `baseline ${i + 1}`
  const d = object(value, label)
  return {
    id: text(d.id, `${label} id`),
    name: text(d.name, `${label} name`),
    kind: oneOf(d.kind, `${label} kind`, disturbanceKinds),
    year: int(d.year, `${label} year`, ...YEAR_RANGE),
    yearBasis: oneOf(d.yearBasis, `${label} yearBasis`, yearBases),
    source: optionalText(d, 'source', `${label} source`, 2000),
    geometry: parseShape(d.geometry, `${label} geometry`),
  }
}

function parseBlock(value: unknown, i: number): Block {
  const label = `block ${i + 1}`
  const b = object(value, label)
  return {
    id: text(b.id, `${label} id`),
    name: text(b.name, `${label} name`),
    shapes: uniqueIds(
      list(b.shapes, `${label} shapes`, 20, 1).map((s, j) => {
        const shape = object(s, `${label} shape ${j + 1}`)
        return {
          id: text(shape.id, `${label} shape ${j + 1} id`),
          name: text(shape.name, `${label} shape ${j + 1} name`),
          canopyNote: optionalText(shape, 'canopyNote', label + ' canopy note'),
          geometry: parseShape(shape.geometry, `${label} shape ${j + 1} geometry`),
        }
      }),
      `${label} shape`,
    ),
    source: optionalText(b, 'source', `${label} source`, 2000),
    ...(b.stand === undefined ? {} : { stand: parseStand(b.stand, `${label} stand`) }),
  }
}

function parseSchedule(value: unknown, i: number, blocks: Block[]): Schedule {
  const label = `schedule ${i + 1}`
  const s = object(value, label)
  const entries: Record<string, ScheduleEntry> = {}
  for (const [blockId, raw] of Object.entries(object(s.entries ?? {}, `${label} entries`))) {
    const block = blocks.find((b) => b.id === blockId)
    if (!block) throw Error(`${label} names a block that is not in the plan: ${blockId}.`)
    const e = object(raw, `${label} entry for ${blockId}`)
    const year = e.year === null ? null : int(e.year, `${label} year for ${blockId}`, ...YEAR_RANGE)
    const shape = optional(e, 'shape', (v) => text(v, `${label} shape for ${blockId}`))
    if (shape !== undefined && !block.shapes.some((sh) => sh.id === shape))
      throw Error(`${label} names a shape ${shape} that block ${blockId} does not have.`)
    const entry: ScheduleEntry = shape === undefined ? { year } : { year, shape }
    if (e.treatments !== undefined) {
      if (year === null) throw Error(`${label} treatments for ${blockId} need a final year.`)
      entry.treatments = parseTreatments(e.treatments, `${label} for ${blockId}`)
    }
    entries[blockId] = entry
  }
  return {
    id: text(s.id, `${label} id`),
    name: text(s.name, `${label} name`),
    note: optionalText(s, 'note', `${label} note`, 2000),
    follows: optional(s, 'follows', (v) => {
      const f = object(v, `${label} follows`)
      return {
        schedule: text(f.schedule, `${label} follows.schedule`),
        years: int(f.years, `${label} follows.years`, -200, 200),
      }
    }),
    entries,
  }
}

function checkFollows(schedules: Schedule[]) {
  for (const start of schedules) {
    const seen = [start.id]
    let next = start.follows?.schedule
    while (next) {
      if (seen.includes(next)) throw Error(`Schedule ${start.id} follows itself through ${seen.join(' → ')}.`)
      const followed = schedules.find((s) => s.id === next)
      if (!followed) throw Error(`Schedule ${seen.at(-1)} follows ${next}, which is not in the plan.`)
      seen.push(next)
      next = followed.follows?.schedule
    }
  }
}

/** At most this many features a layer keeps (`grazingEvidence.ts` reads no more). */
export const MAX_MAPPED_FEATURES = 500

const metres = (v: unknown, at: string) => num(v, at, 0, 1e9)
const whole = (v: unknown, at: string) => int(v, at, 0, 1e6)

/** A mapped feature's measure: an area's overlap, a line's length or a point's count, one of them whole. */
function mappedMeasure(o: JsonObject, at: string): Partial<MappedFeature> {
  const has = (...keys: string[]) => keys.map((k) => o[k] !== undefined)
  const [area, share] = has('overlapHa', 'sharePercent')
  const [length, inside] = has('lengthM', 'insideLengthM')
  const [count, insideCount] = has('count', 'insideCount')
  const kinds = [area || share, length || inside, count || insideCount].filter(Boolean).length
  if (kinds !== 1)
    throw Error(
      `${at} needs one measure: overlapHa and sharePercent, lengthM and insideLengthM, or count and insideCount.`,
    )
  if (area || share)
    return {
      overlapHa: num(o.overlapHa, `${at} overlapHa`, 0, 1e9),
      sharePercent: num(o.sharePercent, `${at} sharePercent`, 0, 100),
    }
  if (length || inside) {
    const near = metres(o.lengthM, `${at} lengthM`)
    const within = metres(o.insideLengthM, `${at} insideLengthM`)
    if (within > near + 1e-6) throw Error(`${at} insideLengthM cannot exceed lengthM.`)
    return { lengthM: near, insideLengthM: within }
  }
  const near = whole(o.count, `${at} count`)
  const within = whole(o.insideCount, `${at} insideCount`)
  if (within > near) throw Error(`${at} insideCount cannot exceed count.`)
  return { count: near, insideCount: within }
}

function parseMappedEvidence(value: unknown, label: string): MappedEvidence {
  const m = object(value, label)
  const ha = (v: unknown, at: string) => num(v, at, 0, 1e9)
  return {
    readOn: day(m.readOn, `${label} readOn`),
    shape: text(m.shape, `${label} shape`),
    footprint: text(m.footprint, `${label} footprint`),
    footprintHa: ha(m.footprintHa, `${label} footprintHa`),
    layers: list(m.layers, `${label} layers`, MAPPED_LAYERS.length).map((item, i) => {
      const at = `${label} layer ${i + 1}`
      const l = object(item, at)
      return {
        layer: oneOf(l.layer, `${at} layer`, MAPPED_LAYERS),
        status: oneOf(l.status, `${at} status`, ['read', 'failed', 'truncated'] as const),
        message: optionalText(l, 'message', `${at} message`, 2000),
        features: list(l.features, `${at} features`, MAX_MAPPED_FEATURES).map((f, j) => {
          const fat = `${at} feature ${j + 1}`
          const o = object(f, fat)
          return {
            id: text(o.id, `${fat} id`, 200),
            name: text(o.name, `${fat} name`, 500),
            group: oneOf(o.group, `${fat} group`, MAPPED_GROUPS),
            details: list(o.details, `${fat} details`, 20).map((d) => text(d, `${fat} detail`, 1000)),
            ...mappedMeasure(o, fat),
          }
        }),
        covered: list(l.covered, `${at} covered`, MAPPED_GROUPS.length).map((c, j) => {
          const o = object(c, `${at} covered ${j + 1}`)
          return {
            group: oneOf(o.group, `${at} covered ${j + 1} group`, MAPPED_GROUPS),
            ha: ha(o.ha, `${at} covered ${j + 1} ha`),
          }
        }),
        marginM: optional(l, 'marginM', (v) => num(v, `${at} marginM`, 0, 10_000)),
        lengths: optional(l, 'lengths', (v) =>
          list(v, `${at} lengths`, MAPPED_GROUPS.length).map((c, j) => {
            const o = object(c, `${at} lengths ${j + 1}`)
            return {
              group: oneOf(o.group, `${at} lengths ${j + 1} group`, MAPPED_GROUPS),
              lengthM: metres(o.lengthM, `${at} lengths ${j + 1} lengthM`),
              insideLengthM: metres(o.insideLengthM, `${at} lengths ${j + 1} insideLengthM`),
            }
          }),
        ),
        counts: optional(l, 'counts', (v) =>
          list(v, `${at} counts`, MAPPED_GROUPS.length).map((c, j) => {
            const o = object(c, `${at} counts ${j + 1}`)
            return {
              group: oneOf(o.group, `${at} counts ${j + 1} group`, MAPPED_GROUPS),
              count: whole(o.count, `${at} counts ${j + 1} count`),
              insideCount: whole(o.insideCount, `${at} counts ${j + 1} insideCount`),
            }
          }),
        ),
      }
    }),
  }
}

function parseReview(value: unknown, label: string): ReviewCase {
  const r = object(value, label)
  const selected = list(r.selected, `${label} releases`, 100).map((v) => text(v, `${label} release`))
  if (typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date))
    throw Error(`${label} date must be YYYY-MM-DD.`)
  const approval = parseApprovalCase(r.approval)
  return {
    selected,
    date: r.date,
    sets: object(r.sets ?? {}, `${label} facts`) as Record<string, FactSet>,
    ...(approval ? { approval } : {}),
  }
}

/** Reads a v2 plan. Fact sets inside reviews are checked against their packs by the caller. */
export function parsePlan(value: unknown): Plan {
  const p = object(value, 'plan')
  if (p.format !== PLAN_FORMAT) throw Error(`This is not a ${PLAN_FORMAT} file.`)
  const area = parseArea(p.area)
  const baseline = uniqueIds(list(p.baseline, 'baseline', 50_000).map(parseDisturbance), 'Baseline disturbance')
  const blocks = uniqueIds(list(p.blocks, 'blocks', 5_000).map(parseBlock), 'Block')
  const schedules = uniqueIds(
    list(p.schedules, 'schedules', 50, 1).map((s, i) => parseSchedule(s, i, blocks)),
    'Schedule',
  )
  checkFollows(schedules)
  const reviewSchedule = text(p.reviewSchedule, 'reviewSchedule')
  if (!schedules.some((s) => s.id === reviewSchedule))
    throw Error(`reviewSchedule ${reviewSchedule} is not in the plan.`)
  const reviews: Record<string, ReviewCase> = {}
  for (const [blockId, review] of Object.entries(object(p.reviews ?? {}, 'reviews'))) {
    if (!blocks.some((b) => b.id === blockId))
      throw Error(`A review names a block that is not in the plan: ${blockId}.`)
    reviews[blockId] = parseReview(review, `review of ${blockId}`)
  }
  const l = object(p.landscape ?? {}, 'landscape')
  const crossings = parseCrossings(p.crossings, blocks, schedules)
  const crossingReads = parseCrossingReads(p.crossingReads, blocks, schedules)
  const { acquisition } = parseAcquisition(p.acquisition, blocks, schedules)
  return {
    format: PLAN_FORMAT,
    ...withDocumentTitle('title', parseDocumentTitle(p.title)),
    area,
    baseline,
    blocks,
    schedules,
    reviewSchedule,
    reviews,
    history: optional(p, 'history', (value) => {
      const seen = new Set<string>()
      return list(value, 'history', 50000).map((item, i) => {
        const row = historySchema.parse(item)
        const review = parseReview(object(item, 'history').review, 'event ' + (i + 1))
        z.iso.date().parse(review.date)
        const id = JSON.stringify([row.block, row.schedule, row.context, row.phase])
        if (seen.has(id) || !blocks.some((b) => b.id === row.block) || !schedules.some((s) => s.id === row.schedule))
          throw Error('Duplicate or orphaned history event.')
        seen.add(id)
        const value = object(item, 'history').ground
        if (value !== undefined) {
          try {
            const ground = parseGroundRead(value)
            if (ground.block === row.block && ground.schedule === row.schedule && groundReadServes(ground, review.date))
              return { ...row, review, ground }
          } catch {
            // As for ordinary block reads, discard a malformed map response, keeping the review.
          }
        }
        return { ...row, review }
      })
    }),
    rangeReviews: optional(p, 'rangeReviews', (value) => {
      const seen = new Set<string>()
      return list(value, 'rangeReviews', blocks.length * schedules.length).map((item, index) => {
        const label = `Range review ${index + 1}`
        const r = object(item, label)
        const block = text(r.block, `${label} block`)
        const schedule = text(r.schedule, `${label} schedule`)
        if (!blocks.some((b) => b.id === block) || !schedules.some((s) => s.id === schedule))
          throw Error(`${label} names a block or schedule that is not in the plan.`)
        const key = JSON.stringify([block, schedule])
        if (seen.has(key)) throw Error(`${label} duplicates a block and schedule.`)
        seen.add(key)
        return {
          block,
          schedule,
          shape: text(r.shape, `${label} shape`),
          footprint: text(r.footprint, `${label} footprint`),
          harvestYear:
            r.harvestYear === null
              ? null
              : int(r.harvestYear, `${label} year`, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
          reference: optionalText(r, 'reference', `${label} references`, 20_000),
          review: parseReview(r.review, label),
          mapped: optional(r, 'mapped', (v) => parseMappedEvidence(v, `${label} mapped evidence`)),
        }
      })
    }),
    landscape: {
      rationale: optionalText(l, 'rationale', 'landscape.rationale', 100_000),
      review: optional(l, 'review', (v) => parseReview(v, 'landscape review')),
      trendYear: optional(l, 'trendYear', (v) => int(v, 'landscape.trendYear', ...YEAR_RANGE)),
      pathways: optional(l, 'pathways', (v) => {
        const w = object(v, 'landscape.pathways')
        const record = (key: 'a' | 'b', fields: string[]) =>
          optional(w, key, (r) => {
            const o = object(r, `landscape.pathways.${key}`)
            return Object.fromEntries(
              fields.flatMap((f) => {
                const value = optionalText(o, f, `landscape.pathways.${key}.${f}`, 100_000)
                return value === undefined ? [] : [[f, value]]
              }),
            )
          })
        return {
          a: record('a', ['analysis', 'strategy', 'submitted', 'approved', 'approver', 'reference']),
          b: record('b', ['submitted', 'reference']),
        }
      }),
    },
    zones: optional(p, 'zones', (v) => {
      const z = object(v, 'zones')
      return { source: text(z.source, 'zones.source', 2000), layer: z.layer }
    }),
    packs: list(p.packs ?? [], 'packs', 100),
    indexWeights: optional(p, 'indexWeights', (v) =>
      Object.fromEntries(
        Object.entries(object(v, 'indexWeights')).map(([k, w]) => [k, int(w, `indexWeights.${k}`, 0, 5)]),
      ),
    ),
    oldForest: optional(p, 'oldForest', parseOldForestChoices),
    mackenzieOldForest: optional(p, 'mackenzieOldForest', parseMackenzieChoices),
    checks: optional(p, 'checks', parseChecks),
    groundReads: parseGroundReads(p.groundReads, blocks, schedules),
    ...(crossings ? { crossings } : {}),
    ...(crossingReads ? { crossingReads } : {}),
    ...(acquisition ? { acquisition } : {}),
  }
}
