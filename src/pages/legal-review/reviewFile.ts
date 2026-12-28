import { watershedRows } from '@/lib/legal/ground/watershedReview'
/**
 * The legal review tool's file (`pgmaps-legal-review/v1`): a list of cases, each a thing reviewed
 * against the law in one scope (a block, a stream crossing, a view, a road, the landscape), with an
 * optional shape for the map and its own review case (`ReviewCase`). The cases are the same cases
 * the block planner, visual quality and the road designer keep, so a case moves between tools by
 * its `ReviewCase` alone.
 *
 * Nothing here decides applicability: a case's scope only chooses which releases it starts with,
 * and every finding is the shared evaluator's. DOM- and network-free.
 */
import { pitEvidence, type PitPart } from './gravelPit'
import type { Geometry, MultiPolygon, Polygon } from 'geojson'
import { hashKey, shapeSignature } from '@/lib/geo/shapeSignature'
import { groundReadDate, groundReadServes, parseGroundRead, type GroundRead } from '@/lib/legal/ground/groundRecord'
import { assess } from '../../../packages/legal-rules/engine/evaluate'
import { releaseKey, type Pack } from '../../../packages/legal-rules/src/contract'
import { answeredInputs, caseFollowOns, caseInputs, type Measurement } from '@/lib/legal/review/measurements'
import type { LandscapeReview } from '@/lib/legal/review/landscapeSignals'
import { approvalReview } from '@/lib/legal/review/approvalRouting'
import { reviewOutcome } from '@/lib/legal/review/outcome'
import { findingCounts, questions } from '@/lib/legal/review/questions'
import { worklist } from '@/lib/legal/review/worklist'
import { parseReviewCase, type ReviewCase } from '@/lib/legal/review/reviewCase'
import { scenarioById, scenarioReview, SCENARIOS, type LegalScenario } from '@/lib/legal/scenarios/scenarios'
import {
  DEFAULT_ASSESSMENT_DATE,
  newReviewCase,
  REVIEW_SCOPES,
  scopeInstruments,
  type ReviewScopeId,
} from '@/lib/legal/review/scopes'

export const REVIEW_FILE_FORMAT = 'pgmaps-legal-review/v1'
export const ENTERED_IN = 'the legal review tool'
/** The most cases one file holds, and the most vertices a case's shape keeps. */
export const MAX_CASES = 500
export const MAX_SHAPE_VERTICES = 50_000

export interface LegalCase {
  id: string
  name: string
  scope: ReviewScopeId
  review: ReviewCase
  /** WGS84, for the map only: no rule reads it. */
  shape?: Geometry
  pitPart?: PitPart
  recordReferences?: Record<string, string>
  /** Project facts keyed by footprint, assessment date and question ID. */
  pitAnswers?: Record<string, string>
  note?: string
  /** The example scenario the case was loaded from (`@/lib/legal/scenarios`), when it was. */
  scenario?: string
  /**
   * The ground read on the case's shape (`@/lib/legal/ground`), on the reviewer's click, keyed to the
   * shape it was read for (`caseGroundKey`). Its offers answer nothing until the reviewer uses one.
   */
  groundRead?: GroundRead
}

/** The schedule a case's ground read is filed under: a case has one footprint, never schedules. */
export const CASE_SCHEDULE = 'case'

/** The part of a case's shape the ground can be read on: its polygons, or null for a point or line. */
export function caseFootprint(c: Pick<LegalCase, 'shape'>): Polygon | MultiPolygon | null {
  const g = c.shape
  if (!g) return null
  if (g.type === 'Polygon' || g.type === 'MultiPolygon') return g
  if (g.type === 'GeometryCollection') {
    const polygons = g.geometries.flatMap((x) =>
      x.type === 'Polygon' ? [x.coordinates] : x.type === 'MultiPolygon' ? x.coordinates : [],
    )
    return polygons.length ? { type: 'MultiPolygon', coordinates: polygons } : null
  }
  return null
}

/** A decision can cover a line or point as well as an area. */
export function approvalFootprintOf({ shape }: Pick<LegalCase, 'shape'>) {
  if (!shape) return 'no-shape'
  return shape.type === 'GeometryCollection' ? hashKey(JSON.stringify(shape)) : shapeSignature(shape)
}

/** How a case's ground read is keyed: the case, and the signature of the footprint read. */
export function caseGroundKey(c: Pick<LegalCase, 'id' | 'shape'>) {
  const footprint = caseFootprint(c)
  return footprint ? { block: c.id, schedule: CASE_SCHEDULE, shape: c.id, signature: shapeSignature(footprint) } : null
}

/** How a case's ground read stands: none, current for the case's shape and date, or why it is not. */
export function caseGroundState(
  c: LegalCase,
): { kind: 'none' } | { kind: 'current'; read: GroundRead } | { kind: 'stale'; read: GroundRead; why: string } {
  const read = c.groundRead
  if (!read) return { kind: 'none' }
  const key = caseGroundKey(c)
  if (!key || read.footprint !== key.signature)
    return { kind: 'stale', read, why: 'The case’s shape changed since the ground was read. ' }
  if (!groundReadServes(read, c.review.date))
    return {
      kind: 'stale',
      read,
      why: `The ground was read for ${groundReadDate(read)}; this review is dated ${c.review.date}. `,
    }
  return { kind: 'current', read }
}

/** Keeps a ground read on its case; one read for another case or footprint is refused. */
export function saveCaseGroundRead(file: ReviewFile, read: GroundRead): ReviewFile {
  const c = file.cases.find((x) => x.id === read.block)
  const key = c && caseGroundKey(c)
  if (!c || !key || read.footprint !== key.signature || read.schedule !== CASE_SCHEDULE) return file
  return updateCase(file, c.id, { groundRead: read })
}

export interface ReviewFile {
  format: typeof REVIEW_FILE_FORMAT
  /** The title the summary prints; absent, it follows "Legal review". */
  title?: string
  cases: LegalCase[]
}

export const emptyReviewFile = (): ReviewFile => ({ format: REVIEW_FILE_FORMAT, cases: [] })

const SCOPE_IDS = Object.keys(REVIEW_SCOPES) as ReviewScopeId[]
const isScope = (v: unknown): v is ReviewScopeId => typeof v === 'string' && (SCOPE_IDS as string[]).includes(v)

/** A fresh id not used by any case in `file`. */
export function nextCaseId(file: ReviewFile): string {
  const used = new Set(file.cases.map((c) => c.id))
  for (let i = file.cases.length + 1; ; i++) if (!used.has(`case-${i}`)) return `case-${i}`
}

/** A new case in `scope`, starting on `date` with each instrument's release for it. */
export function addCase(
  file: ReviewFile,
  scope: ReviewScopeId,
  {
    name,
    date = DEFAULT_ASSESSMENT_DATE,
    library,
    shape,
  }: { name?: string; date?: string; library?: readonly Pack[]; shape?: Geometry } = {},
): { file: ReviewFile; id: string } {
  if (file.cases.length >= MAX_CASES) throw Error(`A review holds at most ${MAX_CASES} cases.`)
  const id = nextCaseId(file)
  const count = file.cases.filter((c) => c.scope === scope).length + 1
  const made: LegalCase = {
    id,
    name: name?.trim() || `${REVIEW_SCOPES[scope].label} ${count}`,
    scope,
    review: newReviewCase(scope, date, library),
    ...(shape ? { shape } : {}),
  }
  return { file: { ...file, cases: [...file.cases, made] }, id }
}

export const updateCase = (file: ReviewFile, id: string, change: Partial<Omit<LegalCase, 'id'>>): ReviewFile => ({
  ...file,
  cases: file.cases.map((c) => (c.id === id ? { ...c, ...change } : c)),
})

/**
 * A case from an example scenario on `date` (its own date by default): the scenario's scope, its
 * answers for the releases that date picks, its illustrative shape, and a note saying where its
 * answers come from.
 */
export function addScenarioCase(
  file: ReviewFile,
  scenario: LegalScenario,
  library: readonly Pack[],
  date = scenario.date,
): { file: ReviewFile; id: string; dropped: string[] } {
  if (file.cases.length >= MAX_CASES) throw Error(`A review holds at most ${MAX_CASES} cases.`)
  const id = nextCaseId(file)
  const { review, dropped } = scenarioReview(scenario, library, date)
  const made: LegalCase = {
    id,
    name: scenario.title.slice(0, 200),
    scope: scenario.scope,
    review,
    ...(scenario.shape ? { shape: scenario.shape } : {}),
    note: `Example scenario. ${scenario.provenance}`.slice(0, 4000),
    scenario: scenario.id,
  }
  return { file: { ...file, cases: [...file.cases, made] }, id, dropped }
}

/** Every example scenario as one review, each on its own date. */
export function scenarioReviewFile(library: readonly Pack[]): ReviewFile {
  let file: ReviewFile = { format: REVIEW_FILE_FORMAT, title: 'Example scenarios', cases: [] }
  for (const s of SCENARIOS) file = addScenarioCase(file, s, library).file
  return file
}

/** The scenario a case came from, when the case still names one this build has. */
export const caseScenario = (c: LegalCase | undefined) => (c?.scenario ? scenarioById(c.scenario) : undefined)

export const removeCase = (file: ReviewFile, id: string): ReviewFile => ({
  ...file,
  cases: file.cases.filter((c) => c.id !== id),
})

const vertexCount = (g: Geometry): number => {
  if (g.type === 'GeometryCollection') return g.geometries.reduce((n, x) => n + vertexCount(x), 0)
  return JSON.stringify(g.coordinates).split('],[').length
}
const lonLatOk = (g: Geometry): boolean => {
  const walk = (v: unknown): boolean =>
    Array.isArray(v) && typeof v[0] === 'number'
      ? Number.isFinite(v[0]) &&
        Number.isFinite(v[1]) &&
        Math.abs(v[0] as number) <= 180 &&
        Math.abs(v[1] as number) <= 90
      : Array.isArray(v) && v.every(walk)
  return g.type === 'GeometryCollection' ? g.geometries.every(lonLatOk) : walk(g.coordinates)
}
const SHAPE_TYPES = new Set(['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'])

/** A shape kept only when it is WGS84 coordinates of a supported type, within the vertex limit. */
export function readShape(raw: unknown): Geometry | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const g = raw as Geometry
  if (!SHAPE_TYPES.has(g.type) || !('coordinates' in g)) return undefined
  if (!lonLatOk(g) || vertexCount(g) > MAX_SHAPE_VERTICES) return undefined
  return g
}

/**
 * Cases from a GeoJSON file, one a feature, all in `scope`: named by the feature's `name`
 * property when it has one. A feature without a readable WGS84 geometry is left out and counted.
 */
export function importCases(
  file: ReviewFile,
  data: unknown,
  scope: ReviewScopeId,
  options: { date?: string; library?: readonly Pack[] } = {},
): { file: ReviewFile; added: string[]; skipped: number } {
  const d = data as { type?: string; features?: unknown[]; geometry?: unknown; properties?: Record<string, unknown> }
  const features =
    d?.type === 'FeatureCollection' && Array.isArray(d.features)
      ? d.features
      : d?.type === 'Feature'
        ? [d]
        : d && typeof d === 'object' && 'coordinates' in d
          ? [{ type: 'Feature', geometry: d, properties: {} }]
          : null
  if (!features) throw Error('This is not a GeoJSON feature, feature collection or geometry.')
  let next = file
  const added: string[] = []
  let skipped = 0
  for (const raw of features) {
    const f = raw as { geometry?: unknown; properties?: Record<string, unknown> | null }
    const shape = readShape(f?.geometry)
    if (!shape) {
      skipped++
      continue
    }
    const name = typeof f.properties?.name === 'string' ? f.properties.name : undefined
    const made = addCase(next, scope, { ...options, name, shape })
    next = made.file
    added.push(made.id)
  }
  return { file: next, added, skipped }
}

function savedStrings(value: unknown, maxLength: number): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] =>
        entry[0].length <= 500 && typeof entry[1] === 'string' && entry[1].length <= maxLength,
    ),
  )
}

/** A saved file read back tolerantly, with a note for everything left out. */
export function parseReviewFile(raw: unknown): { file: ReviewFile; notes: string[] } {
  if (!raw || typeof raw !== 'object') throw Error('This is not a legal review file.')
  const value = raw as Record<string, unknown>
  if (value.format !== REVIEW_FILE_FORMAT) throw Error(`This is not a ${REVIEW_FILE_FORMAT} file.`)
  if (!Array.isArray(value.cases)) throw Error('The file has no cases.')
  const notes: string[] = []
  const cases: LegalCase[] = []
  const ids = new Set<string>()
  value.cases.slice(0, MAX_CASES).forEach((rawCase, i) => {
    const c = rawCase as Record<string, unknown>
    const review = parseReviewCase(c?.review)
    const label = typeof c?.name === 'string' && c.name ? c.name : `Case ${i + 1}`
    if (!review || !isScope(c?.scope) || typeof c.id !== 'string' || ids.has(c.id)) {
      notes.push(`${label} could not be read and is left out.`)
      return
    }
    ids.add(c.id)
    const shape = c.shape === undefined ? undefined : readShape(c.shape)
    if (c.shape !== undefined && !shape) notes.push(`${label}'s shape could not be read; the case is kept without it.`)
    let groundRead: GroundRead | undefined
    if (c.groundRead !== undefined && shape)
      try {
        groundRead = parseGroundRead(c.groundRead, `${label}'s ground read`)
        if (groundRead.block !== c.id) throw Error('it belongs to another case')
      } catch {
        groundRead = undefined
        notes.push(`${label}'s ground read could not be read and is left out; read the ground again.`)
      }
    cases.push({
      id: c.id,
      name: label.slice(0, 200),
      scope: c.scope,
      review,
      ...(shape ? { shape } : {}),
      ...(typeof c.note === 'string' && c.note ? { note: c.note.slice(0, 4000) } : {}),
      ...(typeof c.scenario === 'string' && scenarioById(c.scenario) ? { scenario: c.scenario } : {}),
      ...(c.pitPart === 'pit' || c.pitPart === 'access' ? { pitPart: c.pitPart } : {}),
      ...(c.recordReferences ? { recordReferences: savedStrings(c.recordReferences, 2000) } : {}),
      ...(c.pitAnswers ? { pitAnswers: savedStrings(c.pitAnswers, 200) } : {}),
      ...(groundRead ? { groundRead } : {}),
    })
  })
  if (value.cases.length > MAX_CASES) notes.push(`Only the first ${MAX_CASES} cases were read.`)
  const title = typeof value.title === 'string' && value.title.trim() ? value.title.slice(0, 200) : undefined
  return { file: { format: REVIEW_FILE_FORMAT, ...(title ? { title } : {}), cases }, notes }
}

/** The releases a case uses, from the library: one per instrument its scope reviews. */
export function casePacks(c: LegalCase, library: readonly Pack[]): Pack[] {
  // Older pit and access files contain the block or road defaults. Keep their saved answers, but
  // never treat a forestry release as an assessment of the gravel project.
  if (c.pitPart) return []
  const instruments = scopeInstruments(c.scope)
  return library.filter((p) => instruments.includes(p.id) && c.review.selected.includes(releaseKey(p)))
}

export function caseScopeLabel(c: Pick<LegalCase, 'scope' | 'pitPart'>): string {
  if (c.pitPart === 'pit') return 'Gravel extraction review'
  if (c.pitPart === 'access') return 'Mine access review'
  return REVIEW_SCOPES[c.scope].label
}

/** A case evaluated as its review shows it: the shared evaluator's assessment, or why it could not run. */
export function assessCase(
  c: LegalCase,
  library: readonly Pack[],
  measurements: Measurement[] = [],
  measures: readonly string[] = [],
): { assessment: ReturnType<typeof assess> } | { error: string } {
  if (c.pitPart) return { error: 'This footprint uses the pit and access evidence review.' }
  const packs = casePacks(c, library)
  try {
    return {
      assessment: assess(
        c.review.date,
        packs,
        caseInputs(packs, c.review, measurements, { measures, enteredIn: ENTERED_IN }),
      ),
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'The case could not be evaluated.' }
  }
}

/**
 * The landscape case a case's exception claims may cite (`landscapeSignals`): a landscape case in the
 * file on the same shape (made by *Add a landscape case here*), the latest reviewed if there are
 * several. Never a landscape case on another shape, whose figures are another landscape's.
 */
export function landscapeOf(file: ReviewFile, c: LegalCase, library: readonly Pack[]): LandscapeReview | undefined {
  if (c.scope === 'landscape') return undefined
  const own = caseFootprint(c)
  if (!own) return undefined
  const signature = shapeSignature(own)
  const match = file.cases
    .filter((x) => x.scope === 'landscape' && x.id !== c.id)
    .filter((x) => {
      const footprint = caseFootprint(x)
      return !!footprint && shapeSignature(footprint) === signature
    })
    .sort((a, b) => b.review.date.localeCompare(a.review.date))[0]
  return match
    ? {
        name: `Landscape case “${match.name}”`,
        review: match.review,
        packs: casePacks(match, library),
        measures: [],
        enteredIn: ENTERED_IN,
      }
    : undefined
}

/**
 * A case as the review's *To do* order lists it (`worklist`): what is raised, what applies, what is
 * open, what is settled, with its standing (`reviewOutcome`). The printed summary reads this, so it
 * says what the review says.
 */
export function caseWorklist(c: LegalCase, library: readonly Pack[]) {
  const result = assessCase(c, library)
  if ('error' in result) return result
  const releases = result.assessment.releases
  const packs = releases.map((r) => r.pack)
  const { follows } = caseFollowOns(packs, answeredInputs(packs, c.review, [], { measures: [] }), [])
  const asked = new Map(
    releases.map((r) => [
      releaseKey(r.pack),
      questions(
        r.pack,
        r.facts,
        r.findings,
        new Set(),
        new Set(follows.filter((f) => f.pack.id === r.pack.id).map((f) => f.fact.id)),
      ),
    ]),
  )
  const list = worklist(c.review, releases, asked, scopeInstruments(c.scope))
  return { releases, list, outcome: reviewOutcome(list, c.review.date) }
}

export interface CaseSummary {
  id: string
  name: string
  scope: ReviewScopeId
  date: string
  pitPart?: PitPart
  recordsNeeded?: number
  /** Rules raised for review, rules waiting on an answer, and rules settled (not triggered or not applying). */
  raised: number
  /** Raised rules that only say a law or objective reaches the case (`ruleRoles.ts`), apart from `raised`. */
  applies: number
  open: number
  settled: number
  /** Rules whose release does not cover the case's date: not assessed, never "not applying". */
  notAssessed: number
  error?: string
}

/** Each case's counts across its releases, as the review's own summary lines count them. */
export function summarize(file: ReviewFile, library: readonly Pack[]): CaseSummary[] {
  return file.cases.map((c) => {
    const base = { id: c.id, name: c.name, scope: c.scope, date: c.review.date }
    const totals = { raised: 0, applies: 0, open: 0, settled: 0, notAssessed: 0 }
    if (c.pitPart) return { ...base, ...totals, pitPart: c.pitPart, recordsNeeded: pitEvidence(c).outstanding }
    const result = assessCase(c, library)
    if ('error' in result) return { ...base, ...totals, error: result.error }
    for (const release of result.assessment.releases) {
      const counts = findingCounts(release.findings, release.pack.id)
      totals.raised += counts.review
      totals.applies += counts.applies
      totals.open += counts.open
      totals.settled += counts.clear + counts.notApplicable
      totals.notAssessed += counts.outsideDates
    }
    return { ...base, ...totals }
  })
}

/**
 * Snapshot each footprint with its evidence screens, or the selected forestry releases' assessment.
 */
export function caseWatersheds(c: LegalCase) {
  const ground = caseGroundState(c)
  return !c.pitPart && ground.kind === 'current' ? watershedRows(ground.read, c.review.date) : []
}

export function reviewRecord(file: ReviewFile, library: readonly Pack[], made: string) {
  return {
    format: 'pgmaps-legal-review-record/v1',
    made,
    title: file.title ?? 'Legal review',
    bindingDecision: false,
    cases: file.cases.map((c) => {
      const base = {
        id: c.id,
        name: c.name,
        scope: c.scope,
        ...(c.shape ? { shape: c.shape } : {}),
        ...(c.note ? { note: c.note } : {}),
        ...(c.scenario ? { scenario: c.scenario } : {}),
        ...(c.groundRead ? { groundRead: c.groundRead, watershedChecks: caseWatersheds(c) } : {}),
      }
      if (c.pitPart)
        return {
          ...base,
          pitPart: c.pitPart,
          assessmentDate: c.review.date,
          evidenceReview: pitEvidence(c),
        }
      const result = assessCase(c, library)
      return {
        ...base,
        ...(c.review.approval
          ? {
              approval: c.review.approval,
              approvalPathway: approvalReview(c.review.approval, c.review.date, approvalFootprintOf(c)),
            }
          : {}),
        ...('error' in result ? { error: result.error } : { assessment: result.assessment }),
      }
    }),
  }
}
