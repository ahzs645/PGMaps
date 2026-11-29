/**
 * "On this ground": the record of one read of the legal instruments mapped on a block's footprint
 * (`groundRead.ts`), kept with the plan per block and schedule and keyed to the footprint it was
 * read for. It is DataBC's answer and the catalogue's reach, never a finding: it never answers a
 * review fact, never enters the rule evaluation, `usePlanAnalysis` or a check's key.
 *
 * Parsed by hand and tolerantly: a plan without reads opens as before, and a read that does not
 * parse, or names a block or schedule the plan no longer has, is left out, never repaired (one
 * click reads it again).
 *
 * DOM- and network-free.
 */
import { bool, int, list, object, oneOf, optional, text, type JsonObject } from '@/lib/jsonGuards'
import { entryOf, shapeOf, type Block, type Plan } from '../plan'
import { shapeSignature } from '../records'
import type { LayerDating } from '@/lib/legal/groundAsOf'
import { groundLayer } from '@/lib/legal/groundInstruments'

export const READ_STATUSES = ['read', 'failed', 'truncated'] as const
export type ReadStatus = (typeof READ_STATUSES)[number]

/** At most this many features an instrument keeps (`groundRead.ts` reads no more a layer). */
export const MAX_GROUND_FEATURES = 500
/** At most this many openings a precedent read keeps (`precedent.ts`). */
export const MAX_PRECEDENT_OPENINGS = 1000

/**
 * A mapped overlap smaller than this, in hectares (100 m²), is read as two drawn boundaries meeting,
 * not as ground of that kind in the block: the back-test of 27 November 2026 found private parcels
 * touching harvested blocks by 1–6 m², candidate old forest areas by 10–30 m², a designated use area
 * by 9 m² and precedent openings touching an instrument by 0.2–66 m². The same screen everywhere a
 * ground read measures area: *On this ground* (`groundRead.ts`), its precedent (`precedent.ts`) and
 * the land status candidates (`landCandidates.ts`). It is a screen, not a survey: a sliver is named
 * where it was found, never dropped silently.
 */
export const SLIVER_HA = 0.01

/** A feature that touches the footprint by less than `SLIVER_HA`: named, never counted as on the block. */
export interface GroundSliver {
  id: string
  name: string
  /** The area shared with the footprint, in square metres, rounded. */
  overlapM2: number
}

/**
 * A line or point layer's measure: its length (lines) or count (points) inside the footprint and
 * within `metres` of it, inside included. An area layer has none.
 */
export interface NearMeasure {
  metres: number
  insideM?: number
  nearM?: number
  insideCount?: number
  nearCount?: number
}

export interface GroundFeature {
  /** DataBC's identifier as it prints: the Crown lands file, the RAN file, the UWR unit. */
  id: string
  /** What the feature is, as DataBC names it. */
  name: string
  /** The other attributes kept, each "label: value" as DataBC gives it. */
  details: string[]
  /** What a document request quotes. */
  identifiers: { label: string; value: string }[]
  /** The area shared with the footprint; 0 for a line or point, which `near` measures instead. */
  overlapHa: number
  sharePercent: number
  near?: NearMeasure
  /** The layer's effective or legalisation date for this feature, where the layer has one. */
  effective?: string
}

export interface GroundInstrumentRead {
  /** A catalogue instrument id (`groundInstruments.ts`). */
  instrument: string
  status: ReadStatus
  message?: string
  features: GroundFeature[]
  /** The footprint its features cover, ground two of them share counted once. */
  coveredHa: number
  /** For a line or point layer: what lies inside and near the footprint, a length two records share counted once. */
  near?: NearMeasure
  /** Area features touching the footprint by less than `SLIVER_HA`; absent in reads made before they were kept apart. */
  slivers?: GroundSliver[]
}

/**
 * A context layer read on the footprint (treaty land, Indian reserves): what lies under the block,
 * with no instrument and no reach cell. The land status review offers its shares as candidates.
 */
export interface GroundContextRead {
  /** A catalogue layer id with `context` set. */
  layer: string
  status: ReadStatus
  message?: string
  features: GroundFeature[]
  /** The footprint its features cover, ground two of them share counted once. */
  coveredHa: number
  /** Features touching the footprint by less than `SLIVER_HA`; absent in reads made before they were kept apart. */
  slivers?: GroundSliver[]
}

export interface PrecedentOpening {
  openingId: number
  mapLabel?: string
  forestFileId?: string
  fileType?: string
  cuttingPermit?: string
  cutBlock?: string
  category?: string
  status?: string
  grossHa?: number
  /** The harvest's start (`DISTURBANCE_START_DATE`), else its first denudation's completion. */
  harvested?: string
  /** Each denudation as RESULTS gives it: disturbance, silviculture system, completed. */
  denudation: string[]
  sitePrep: string[]
  planting: string[]
  /** Whether a completed planting is recorded; `null` when the planting reads failed. */
  planted: boolean | null
  standards: string[]
  /** Whether any standards unit declares free growing; `null` when the standards read failed. */
  freeGrowing: boolean | null
  /**
   * Whether a standards unit carries no regeneration obligation (`REGEN_OBLIGATION_IND` N: post-harvest
   * stocking for an intermediate cut or selection system, FPPR s. 44(4)). Absent when the standards
   * read failed, and in reads made before it was kept.
   */
  noRegenObligation?: boolean
  /** Whether a standards unit is under an approved variation (`VARIANCE_IND` Y). Absent as above. */
  variance?: boolean
}

/** A Forest Tenures cut block marked exempt from a silviculture prescription (`SP_EXEMPT_IND` Y). */
export interface PrecedentCutBlock {
  /** `CUT_BLOCK_SKEY`. */
  key: number
  forestFileId?: string
  timberMark?: string
  cuttingPermit?: string
  cutBlock?: string
  status?: string
  lifeCycle?: string
  openingId?: number
  harvested?: string
  grossHa?: number
}

/** An Agricultural Land Commission application or notice of intent, as the layer gives it; never the applicant. */
export interface PrecedentAlrApplication {
  id: number
  kind: 'application' | 'notice of intent'
  received?: string
  applicationClass?: string
  components?: string
  localGovernment?: string
}

export interface PrecedentRow {
  instrument: string
  /** The date openings are counted from: the earliest of its features' dates. */
  since?: string
  /** Whether the layer gives a date at all. */
  dated: boolean
  /** Openings harvested on or after the date (or all, without one), inside the instrument and the radius. */
  openings: number[]
  /** Openings inside it and the radius harvested before its date, left out. */
  earlier: number
  /**
   * Openings that touch it only by a sliver (less than `SLIVER_HA` with each of its features),
   * left out and counted; absent in reads made before they were.
   */
  touching?: number
  /** Exempt cut blocks inside it and the radius from its date (`CUT_BLOCK_SKEY`); absent before they were read. */
  exemptBlocks?: number[]
  exemptEarlier?: number
  /** Exempt cut blocks touching it only by a sliver, left out; absent when none, or in reads made before. */
  exemptTouching?: number
  /** ALR applications and notices of intent inside it and the radius (the ALR row only). */
  alrApplications?: number[]
  /** ALR applications and notices touching it only by a sliver, left out; absent when none, or in reads made before. */
  alrTouching?: number
}

export interface GroundPrecedent {
  status: ReadStatus
  message?: string
  radiusM: number
  /** The RESULTS layers joined by opening; a failed join prints "Not read", never none. */
  joins: {
    standards: ReadStatus
    planting: ReadStatus
    activities: ReadStatus
    /** Absent in reads made before these were read. */
    exemptBlocks?: ReadStatus
    alrApplications?: ReadStatus
    alrNotices?: ReadStatus
  }
  openings: PrecedentOpening[]
  rows: PrecedentRow[]
  exemptBlocks?: PrecedentCutBlock[]
  alrApplications?: PrecedentAlrApplication[]
}

export interface GroundRead {
  block: string
  schedule: string
  /** The shape and its signature read; a different footprint makes the read out of date. */
  shape: string
  footprint: string
  readOn: string
  footprintHa: number
  /** The catalogue version the reach came from. */
  catalogue: string
  instruments: GroundInstrumentRead[]
  /** Context layers read on the footprint; absent in a read made before they were. */
  context?: GroundContextRead[]
  precedent?: GroundPrecedent
  /**
   * The ground as it stood on an earlier date (`groundAsOf.ts`): the date, and for each layer how it
   * was dated and what was left off. Absent: the read is today's map.
   */
  asOf?: GroundReadAsOf
}

export interface GroundLayerAsOf {
  layer: string
  dating: LayerDating
  later: string[]
  ended: number
  superseded: number
  /** Absent in a read made before it was counted. */
  amendedSince?: number
  undated: number
  /**
   * Plans kept on the block whose amendment in effect by the date maps no unit on it, each with that
   * amendment. Absent where the plans were not read whole: a read made before they were, or one whose
   * plan read failed.
   */
  unmapped?: string[]
}

export interface GroundReadAsOf {
  date: string
  layers: GroundLayerAsOf[]
}

/** The date a read shows the ground on: the date it was read for, else the day it was read. */
export const groundReadDate = (read: Pick<GroundRead, 'asOf' | 'readOn'>) => read.asOf?.date ?? read.readOn

/**
 * Whether a read shows the ground on a review's date: one read for that date, or a read of today's
 * map when the review is dated that day or later. A read of today's map does not speak for an
 * earlier date, and one read for a date speaks for that date only.
 */
export const groundReadServes = (read: Pick<GroundRead, 'asOf' | 'readOn'>, date: string) =>
  read.asOf ? read.asOf.date === date : date >= read.readOn

/** The date to read the ground for a review dated `date`, read on `today`: the review's date when it is earlier. */
export const groundReadFor = (date: string, today: string) => (date < today ? date : undefined)

/**
 * What a read made for an earlier date says about its layers (`groundAsOf.ts`), one line for how
 * each layer was dated and one for each layer that left records off the block or kept undated ones.
 * Empty for a read of today's map.
 */
export function asOfLines(read: Pick<GroundRead, 'asOf'>, title: (layer: string) => string): string[] {
  if (!read.asOf) return []
  const { date, layers } = read.asOf
  const names = (dating: LayerDating) =>
    layers
      .filter((l) => l.dating === dating)
      .map((l) => title(l.layer))
      .join(', ')
  const kinds = [
    ['as-it-stood', 'Read as it stood, ended records with their dates'],
    [
      'today-dated',
      `Today's records only, left off where they began after ${date}; one cancelled or replaced since is not held`,
    ],
    ['today', "Today's map, not dated: nothing in these layers says what was there then"],
  ] as const
  return [
    `Read as the ground stood on ${date}, where each layer's dates allow`,
    ...kinds.flatMap(([dating, what]) => (names(dating) ? [`${what}: ${names(dating)}`] : [])),
    ...layers.flatMap((l) => {
      const parts = [
        l.later.length ? `left off the block, made or amended after ${date}: ${l.later.join(', ')}` : '',
        l.ended ? `${l.ended} ended before it` : '',
        l.superseded ? `${l.superseded} replaced by a later amendment by then` : '',
        l.amendedSince ? `${l.amendedSince} from amendments made after it` : '',
        l.unmapped?.length
          ? `kept, though an amendment in effect by then maps no unit here and may have taken the block out (the layer holds some amendments only in part, so the plan decides): ${l.unmapped.join('; ')}`
          : '',
        l.unmapped === undefined && groundLayer(l.layer)?.asOf?.latest
          ? 'later amendments of the plans not checked, so one in effect by then that maps no unit here is not shown'
          : '',
        l.undated
          ? `${l.undated} kept whose dates do not say whether ${l.undated === 1 ? 'it' : 'they'} held then`
          : '',
      ].filter(Boolean)
      return parts.length ? [`${title(l.layer)}: ${parts.join('; ')}`] : []
    }),
  ]
}

/**
 * What a read's slivers say, one line per instrument or context layer that has any, for the panel
 * and the printed summary: the features touching the block by less than `SLIVER_HA`, read as two
 * boundaries meeting rather than ground of that kind on the block.
 */
export function sliverLines(
  read: GroundRead,
  label: (instrument: string) => string,
  layerTitle: (layer: string) => string,
) {
  const line = (what: string, slivers: GroundSliver[] | undefined) =>
    slivers?.length
      ? [
          `${what}: ${slivers.map((s) => `${s.id} (${s.overlapM2} m²)`).join(', ')} ${slivers.length === 1 ? 'touches' : 'touch'} the block by less than ${Math.round(SLIVER_HA * 10_000)} m², read as the boundaries meeting, not as ground of that kind on the block`,
        ]
      : []
  return [
    ...read.instruments.flatMap((r) => line(label(r.instrument), r.slivers)),
    ...(read.context ?? []).flatMap((c) => line(layerTitle(c.layer), c.slivers)),
  ]
}

const ID = 200
const num = (v: unknown, at: string, max = 1e9) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > max) throw Error(`${at} must be a number.`)
  return v
}
const day = (v: unknown, at: string) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw Error(`${at} must be YYYY-MM-DD.`)
  return v
}
const optText = (o: JsonObject, key: string, at: string, max = 500) =>
  optional(o, key, (v) => text(v, `${at} ${key}`, max))
const texts = (v: unknown, at: string, max = 40) => list(v, at, max).map((s) => text(s, at, 2000))
const triState = (v: unknown, at: string) => (v === null ? null : bool(v, at))
const optNum = (o: JsonObject, key: string, at: string, max = 1e9) =>
  optional(o, key, (v) => num(v, `${at} ${key}`, max))
const ids = (v: unknown, at: string, max = MAX_PRECEDENT_OPENINGS) =>
  list(v, at, max).map((n) => int(n, at, 0, Number.MAX_SAFE_INTEGER))

function nearMeasure(value: unknown, at: string): NearMeasure {
  const o = object(value, at)
  const out: NearMeasure = { metres: num(o.metres, `${at} metres`, 1000) }
  for (const key of ['insideM', 'nearM', 'insideCount', 'nearCount'] as const) {
    const v = optNum(o, key, at)
    if (v !== undefined) out[key] = v
  }
  return out
}

function feature(value: unknown, at: string): GroundFeature {
  const o = object(value, at)
  return {
    id: text(o.id, `${at} id`, ID),
    name: text(o.name, `${at} name`, 500),
    details: texts(o.details, `${at} details`, 20),
    identifiers: list(o.identifiers, `${at} identifiers`, 10).map((x, i) => {
      const r = object(x, `${at} identifier ${i + 1}`)
      return { label: text(r.label, `${at} identifier label`), value: text(r.value, `${at} identifier value`, 500) }
    }),
    overlapHa: num(o.overlapHa, `${at} overlapHa`),
    sharePercent: num(o.sharePercent, `${at} sharePercent`, 100),
    near: optional(o, 'near', (v) => nearMeasure(v, `${at} near`)),
    effective: optional(o, 'effective', (v) => day(v, `${at} effective`)),
  }
}

function slivers(o: JsonObject, at: string): { slivers?: GroundSliver[] } {
  if (o.slivers === undefined) return {}
  return {
    slivers: list(o.slivers, `${at} slivers`, MAX_GROUND_FEATURES).map((x, i) => {
      const r = object(x, `${at} sliver ${i + 1}`)
      return {
        id: text(r.id, `${at} sliver id`, ID),
        name: text(r.name, `${at} sliver name`, 500),
        overlapM2: num(r.overlapM2, `${at} sliver overlapM2`, SLIVER_HA * 10_000),
      }
    }),
  }
}

function instrumentRead(value: unknown, at: string): GroundInstrumentRead {
  const o = object(value, at)
  return {
    instrument: text(o.instrument, `${at} instrument`, 50),
    status: oneOf(o.status, `${at} status`, READ_STATUSES),
    message: optText(o, 'message', at, 2000),
    features: list(o.features, `${at} features`, MAX_GROUND_FEATURES).map((f, i) =>
      feature(f, `${at} feature ${i + 1}`),
    ),
    coveredHa: num(o.coveredHa, `${at} coveredHa`),
    near: optional(o, 'near', (v) => nearMeasure(v, `${at} near`)),
    ...slivers(o, at),
  }
}

function contextRead(value: unknown, at: string): GroundContextRead {
  const o = object(value, at)
  return {
    layer: text(o.layer, `${at} layer`, 50),
    status: oneOf(o.status, `${at} status`, READ_STATUSES),
    message: optText(o, 'message', at, 2000),
    features: list(o.features, `${at} features`, MAX_GROUND_FEATURES).map((f, i) =>
      feature(f, `${at} feature ${i + 1}`),
    ),
    coveredHa: num(o.coveredHa, `${at} coveredHa`),
    ...slivers(o, at),
  }
}

function opening(value: unknown, at: string): PrecedentOpening {
  const o = object(value, at)
  const out: PrecedentOpening = {
    openingId: int(o.openingId, `${at} openingId`, 0, Number.MAX_SAFE_INTEGER),
    denudation: texts(o.denudation, `${at} denudation`),
    sitePrep: texts(o.sitePrep, `${at} sitePrep`),
    planting: texts(o.planting, `${at} planting`),
    planted: triState(o.planted, `${at} planted`),
    standards: texts(o.standards, `${at} standards`),
    freeGrowing: triState(o.freeGrowing, `${at} freeGrowing`),
  }
  for (const key of [
    'mapLabel',
    'forestFileId',
    'fileType',
    'cuttingPermit',
    'cutBlock',
    'category',
    'status',
  ] as const) {
    const v = optText(o, key, at, 100)
    if (v !== undefined) out[key] = v
  }
  const gross = optional(o, 'grossHa', (v) => num(v, `${at} grossHa`))
  if (gross !== undefined) out.grossHa = gross
  const harvested = optional(o, 'harvested', (v) => day(v, `${at} harvested`))
  if (harvested !== undefined) out.harvested = harvested
  const noRegen = optional(o, 'noRegenObligation', (v) => bool(v, `${at} noRegenObligation`))
  if (noRegen !== undefined) out.noRegenObligation = noRegen
  const variance = optional(o, 'variance', (v) => bool(v, `${at} variance`))
  if (variance !== undefined) out.variance = variance
  return out
}

function cutBlock(value: unknown, at: string): PrecedentCutBlock {
  const o = object(value, at)
  const out: PrecedentCutBlock = { key: int(o.key, `${at} key`, 0, Number.MAX_SAFE_INTEGER) }
  for (const key of ['forestFileId', 'timberMark', 'cuttingPermit', 'cutBlock', 'status', 'lifeCycle'] as const) {
    const v = optText(o, key, at, 100)
    if (v !== undefined) out[key] = v
  }
  const opening = optional(o, 'openingId', (v) => int(v, `${at} openingId`, 0, Number.MAX_SAFE_INTEGER))
  if (opening !== undefined) out.openingId = opening
  const harvested = optional(o, 'harvested', (v) => day(v, `${at} harvested`))
  if (harvested !== undefined) out.harvested = harvested
  const gross = optNum(o, 'grossHa', at)
  if (gross !== undefined) out.grossHa = gross
  return out
}

function alrApplication(value: unknown, at: string): PrecedentAlrApplication {
  const o = object(value, at)
  const out: PrecedentAlrApplication = {
    id: int(o.id, `${at} id`, 0, Number.MAX_SAFE_INTEGER),
    kind: oneOf(o.kind, `${at} kind`, ['application', 'notice of intent'] as const),
  }
  const received = optional(o, 'received', (v) => day(v, `${at} received`))
  if (received !== undefined) out.received = received
  for (const key of ['applicationClass', 'components', 'localGovernment'] as const) {
    const v = optText(o, key, at, 300)
    if (v !== undefined) out[key] = v
  }
  return out
}

function precedent(value: unknown, at: string): GroundPrecedent {
  const o = object(value, at)
  const j = object(o.joins, `${at} joins`)
  return {
    status: oneOf(o.status, `${at} status`, READ_STATUSES),
    message: optText(o, 'message', at, 2000),
    radiusM: num(o.radiusM, `${at} radiusM`, 100_000),
    joins: {
      standards: oneOf(j.standards, `${at} standards`, READ_STATUSES),
      planting: oneOf(j.planting, `${at} planting`, READ_STATUSES),
      activities: oneOf(j.activities, `${at} activities`, READ_STATUSES),
      ...Object.fromEntries(
        (['exemptBlocks', 'alrApplications', 'alrNotices'] as const).flatMap((k) => {
          const v = optional(j, k, (x) => oneOf(x, `${at} ${k}`, READ_STATUSES))
          return v === undefined ? [] : [[k, v]]
        }),
      ),
    },
    openings: list(o.openings, `${at} openings`, MAX_PRECEDENT_OPENINGS).map((x, i) =>
      opening(x, `${at} opening ${i + 1}`),
    ),
    rows: list(o.rows, `${at} rows`, 100).map((x, i) => {
      const r = object(x, `${at} row ${i + 1}`)
      return {
        instrument: text(r.instrument, `${at} row instrument`, 50),
        since: optional(r, 'since', (v) => day(v, `${at} row since`)),
        dated: bool(r.dated, `${at} row dated`),
        openings: list(r.openings, `${at} row openings`, MAX_PRECEDENT_OPENINGS).map((n) =>
          int(n, `${at} row opening`, 0, Number.MAX_SAFE_INTEGER),
        ),
        earlier: int(r.earlier, `${at} row earlier`, 0, MAX_PRECEDENT_OPENINGS),
        ...(r.touching !== undefined
          ? { touching: int(r.touching, `${at} row touching`, 0, MAX_PRECEDENT_OPENINGS) }
          : {}),
        ...(r.exemptBlocks !== undefined ? { exemptBlocks: ids(r.exemptBlocks, `${at} row exempt blocks`) } : {}),
        ...(r.exemptEarlier !== undefined
          ? { exemptEarlier: int(r.exemptEarlier, `${at} row exemptEarlier`, 0, MAX_PRECEDENT_OPENINGS) }
          : {}),
        ...(r.alrApplications !== undefined
          ? { alrApplications: ids(r.alrApplications, `${at} row ALR applications`) }
          : {}),
        ...Object.fromEntries(
          (['exemptTouching', 'alrTouching'] as const).flatMap((k) =>
            r[k] === undefined ? [] : [[k, int(r[k], `${at} row ${k}`, 0, MAX_PRECEDENT_OPENINGS)]],
          ),
        ),
      }
    }),
    ...(o.exemptBlocks !== undefined
      ? {
          exemptBlocks: list(o.exemptBlocks, `${at} exempt blocks`, MAX_PRECEDENT_OPENINGS).map((x, i) =>
            cutBlock(x, `${at} exempt block ${i + 1}`),
          ),
        }
      : {}),
    ...(o.alrApplications !== undefined
      ? {
          alrApplications: list(o.alrApplications, `${at} ALR applications`, MAX_PRECEDENT_OPENINGS).map((x, i) =>
            alrApplication(x, `${at} ALR application ${i + 1}`),
          ),
        }
      : {}),
  }
}

export function parseGroundRead(value: unknown, at = 'ground read'): GroundRead {
  const o = object(value, at)
  return {
    block: text(o.block, `${at} block`),
    schedule: text(o.schedule, `${at} schedule`),
    shape: text(o.shape, `${at} shape`),
    footprint: text(o.footprint, `${at} footprint`),
    readOn: day(o.readOn, `${at} readOn`),
    footprintHa: num(o.footprintHa, `${at} footprintHa`),
    catalogue: text(o.catalogue, `${at} catalogue`, 20),
    instruments: list(o.instruments, `${at} instruments`, 100).map((x, i) =>
      instrumentRead(x, `${at} instrument ${i + 1}`),
    ),
    ...(o.context !== undefined
      ? { context: list(o.context, `${at} context`, 20).map((x, i) => contextRead(x, `${at} context ${i + 1}`)) }
      : {}),
    precedent: optional(o, 'precedent', (v) => precedent(v, `${at} precedent`)),
    ...(o.asOf !== undefined ? { asOf: readAsOf(o.asOf, `${at} asOf`) } : {}),
  }
}

function readAsOf(value: unknown, at: string): GroundReadAsOf {
  const o = object(value, at)
  const count = (v: unknown, label: string) => {
    const n = num(v, label)
    if (!Number.isInteger(n) || n < 0) throw Error(`${label} must be a count.`)
    return n
  }
  return {
    date: day(o.date, `${at} date`),
    layers: list(o.layers, `${at} layers`, 60).map((x, i) => {
      const l = object(x, `${at} layer ${i + 1}`)
      return {
        layer: text(l.layer, `${at} layer ${i + 1} id`, 50),
        dating: oneOf(l.dating, `${at} layer ${i + 1} dating`, ['as-it-stood', 'today-dated', 'today'] as const),
        later: list(l.later, `${at} layer ${i + 1} later`, 500).map((v, j) =>
          text(v, `${at} layer ${i + 1} later ${j + 1}`, 200),
        ),
        ended: count(l.ended, `${at} layer ${i + 1} ended`),
        superseded: count(l.superseded, `${at} layer ${i + 1} superseded`),
        ...(l.amendedSince !== undefined
          ? { amendedSince: count(l.amendedSince, `${at} layer ${i + 1} amendedSince`) }
          : {}),
        undated: count(l.undated, `${at} layer ${i + 1} undated`),
        ...(l.unmapped !== undefined
          ? {
              unmapped: list(l.unmapped, `${at} layer ${i + 1} unmapped`, 200).map((v, j) =>
                text(v, `${at} layer ${i + 1} unmapped ${j + 1}`, 200),
              ),
            }
          : {}),
      }
    }),
  }
}

/**
 * The plan's reads, tolerantly: absent is none; an entry that does not parse, names a block or
 * schedule the plan does not have, or repeats a block and schedule, is left out.
 */
export function parseGroundReads(
  value: unknown,
  blocks: readonly { id: string }[],
  schedules: readonly { id: string }[],
): GroundRead[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) return undefined
  const kept: GroundRead[] = []
  for (const item of value) {
    let read: GroundRead
    try {
      read = parseGroundRead(item)
    } catch {
      continue
    }
    if (!blocks.some((b) => b.id === read.block) || !schedules.some((s) => s.id === read.schedule)) continue
    if (kept.some((r) => r.block === read.block && r.schedule === read.schedule)) continue
    kept.push(read)
  }
  return kept
}

/** The shape a block takes under a schedule, and its signature: what a read is keyed to. */
export function groundFootprint(plan: Plan, block: Block, schedule: string) {
  const shape = shapeOf(block, entryOf(plan, schedule, block.id))
  return { shape, signature: shapeSignature(shape.geometry) }
}

/** The read kept for a block and schedule, if any. */
export const groundReadOf = (plan: Plan, block: string, schedule: string) =>
  plan.groundReads?.find((r) => r.block === block && r.schedule === schedule)

/** Whether a read describes the block's footprint under its schedule as it stands now. */
export function groundReadCurrent(plan: Plan, read: GroundRead): boolean {
  const block = plan.blocks.find((b) => b.id === read.block)
  if (!block || !plan.schedules.some((s) => s.id === read.schedule)) return false
  const { shape, signature } = groundFootprint(plan, block, read.schedule)
  return read.shape === shape.id && read.footprint === signature
}

/** Keeps a read, replacing the block and schedule's earlier one. A read for other ground is refused. */
export function saveGroundRead(plan: Plan, read: GroundRead): Plan {
  if (!groundReadCurrent(plan, read)) return plan
  return {
    ...plan,
    groundReads: [
      ...(plan.groundReads ?? []).filter((r) => r.block !== read.block || r.schedule !== read.schedule),
      read,
    ],
  }
}

/** Instruments not read, grouped by the reason: one layer's failure is every instrument it holds. */
export function failedByReason(failed: GroundRead['instruments']) {
  const groups = new Map<string, string[]>()
  for (const r of failed) {
    const reason = r.message ?? 'The read failed.'
    groups.set(reason, [...(groups.get(reason) ?? []), r.instrument])
  }
  return [...groups].map(([reason, ids]) => ({ reason, ids }))
}

const whole = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })

/** A line or point measure as it prints: "320 m within 50 m (120 m inside)", "2 points within 100 m (1 inside)". */
export function nearText(n: NearMeasure): string {
  if (n.nearM !== undefined)
    return `${whole.format(n.nearM)} m within ${n.metres} m (${whole.format(n.insideM ?? 0)} m inside)`
  const count = n.nearCount ?? 0
  return `${count} ${count === 1 ? 'point' : 'points'} within ${n.metres} m (${n.insideCount ?? 0} inside)`
}
