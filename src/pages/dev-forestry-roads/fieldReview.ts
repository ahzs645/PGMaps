/**
 * Field review: a road issued to a field crew with numbered checks, and the observations the crew
 * brings back (guide `docs/forestry-road-design/field-review.md`).
 *
 * An issue keeps its own copy of the fitted centreline, its chainages and the stations it printed,
 * so an observation can be read against the road the crew walked even after the designer has moved
 * it. An observation joins a check only by the check's label or id written in the returned file, or
 * by the designer's choice; a point near the road gets every plausible station (a switchback's legs
 * are separate candidates) and never a guessed one. Accepting an observation records it and the
 * station the designer confirmed; it never edits the road, a culvert or a ground horizon.
 *
 * Pure: no DOM or network access.
 */
import { emptyFieldText, type EmptyFields } from '@/lib/mapSheet/emptyFields'
import { centrelineSamples, positionAt } from './engine'
import {
  explicitIssues,
  fieldPlacemarkId,
  FIELD_CHECK_KINDS,
  FIELD_CHECK_NEAR_M,
  FIELD_PACK_TICK_M,
  FIELD_REVIEW_LIMITS,
  issuedPositionAt,
  metresBetween,
  namedCheck,
  round3,
  round7,
  stationCandidates,
  type FieldCheck,
  type FieldCheckKind,
  type FieldIssue,
  type FieldObservation,
  type FieldReviewState,
  type StationCandidate,
} from './fieldReviewRules'
import type { Alignment, Coordinate } from './types'

// The rules that need no road are `fieldReviewRules.ts`'s, exported here so every importer keeps this one module.
export {
  FIELD_CANDIDATE_SEPARATION_M,
  FIELD_CHECK_KINDS,
  FIELD_CHECK_NEAR_M,
  FIELD_MATCH_RADIUS_M,
  FIELD_MAX_CANDIDATES,
  FIELD_PACK_TICK_M,
  FIELD_REVIEW_LIMITS,
  issuedPositionAt,
  namedCheck,
  stationCandidates,
  type FieldCheck,
  type FieldCheckKind,
  type FieldIssue,
  type FieldObservation,
  type FieldObservationStatus,
  type FieldReviewState,
  type StationCandidate,
} from './fieldReviewRules'

/** The issued centreline is kept every this many metres, or coarser on a road past `centrelineVertices`. */
export const ISSUED_CENTRELINE_STEP_M = 2

/* ---------------------------------------------------------------- geometry */

/** A road's fitted centreline every `ISSUED_CENTRELINE_STEP_M`, with chainages; null if it does not compile. */
export function roadCentreline(
  alignment: Alignment,
): { line: Coordinate[]; chainages: number[]; length: number } | null {
  try {
    if (alignment.points.length < 2) return null
    const length = centrelineSamples(alignment, 1e9).length
    const step = Math.max(ISSUED_CENTRELINE_STEP_M, length / (FIELD_REVIEW_LIMITS.centrelineVertices - 1))
    const sampled = centrelineSamples(alignment, step)
    return {
      line: sampled.samples.map((s) => {
        const c = sampled.toCoordinate(s.x, s.y)
        return [round7(c[0]), round7(c[1])] as Coordinate
      }),
      chainages: sampled.samples.map((s) => round3(s.s)),
      length: sampled.length,
    }
  } catch {
    return null
  }
}

/* ------------------------------------------------------------------ issuing */

/** The next unused issue label: FR-01, FR-02… */
export function nextIssueLabel(state: FieldReviewState | undefined): string {
  const used = new Set((state?.issues ?? []).map((i) => i.label))
  for (let n = 1; ; n++) {
    const label = `FR-${String(n).padStart(2, '0')}`
    if (!used.has(label)) return label
  }
}

/** The next label of a kind among checks: C-01, C-02… */
export function nextCheckLabel(checks: readonly Pick<FieldCheck, 'label'>[], kind: FieldCheckKind): string {
  const prefix = FIELD_CHECK_KINDS[kind].prefix
  const used = new Set(checks.map((c) => c.label))
  for (let n = 1; ; n++) {
    const label = `${prefix}-${String(n).padStart(2, '0')}`
    if (!used.has(label)) return label
  }
}

export interface CheckDraft {
  kind: FieldCheckKind
  chainage: number
  endChainage?: number
  question?: string
  crossingId?: string
}

/** Check drafts for the crossing register's rows, in station order. */
export function crossingCheckDrafts(rows: readonly { id: string; chainage: number; name: string }[]): CheckDraft[] {
  return [...rows]
    .sort((a, b) => a.chainage - b.chainage)
    .map((row) => ({
      kind: 'crossing' as const,
      chainage: row.chainage,
      crossingId: row.id,
      question: `${row.name}: ${FIELD_CHECK_KINDS.crossing.question}`,
    }))
}

export interface IssueInput {
  alignment: Alignment
  label: string
  revision: string
  issuedOn: string
  terrain: FieldIssue['terrain']
  checks: readonly CheckDraft[]
  /** The station label of a chainage on this road, as the pack prints it. */
  station: (chainage: number) => string
  id?: () => string
}

/** An issued copy of the road and its checks. Throws when the road cannot be issued. */
export function issueRoad(input: IssueInput): FieldIssue {
  const { alignment } = input
  const id = input.id ?? (() => globalThis.crypto.randomUUID())
  const centreline = roadCentreline(alignment)
  if (!centreline) throw Error('The road needs at least two points before it can be issued.')
  if (input.checks.length > FIELD_REVIEW_LIMITS.checks)
    throw Error(`An issue takes at most ${FIELD_REVIEW_LIMITS.checks} checks.`)
  const checks: FieldCheck[] = []
  for (const draft of input.checks) {
    const chainage = Math.max(0, Math.min(centreline.length, draft.chainage))
    const end =
      draft.endChainage === undefined ? undefined : Math.max(chainage, Math.min(centreline.length, draft.endChainage))
    const label = nextCheckLabel(checks, draft.kind)
    const coordinate = positionAt(alignment, chainage).coordinate
    checks.push({
      id: id(),
      label,
      kind: draft.kind,
      chainage: round3(chainage),
      ...(end !== undefined && end > chainage ? { endChainage: round3(end) } : {}),
      station:
        end !== undefined && end > chainage
          ? `${input.station(chainage)} to ${input.station(end)}`
          : input.station(chainage),
      coordinate: [round7(coordinate[0]), round7(coordinate[1])],
      question: (draft.question ?? FIELD_CHECK_KINDS[draft.kind].question).slice(0, FIELD_REVIEW_LIMITS.text),
      ...(draft.crossingId ? { crossingId: draft.crossingId } : {}),
    })
  }
  const ticks: FieldIssue['ticks'] = []
  for (let s = 0; s <= centreline.length + 1e-6; s += FIELD_PACK_TICK_M)
    ticks.push({ chainage: s, label: input.station(s) })
  const active = alignment.verticalAlternatives?.length ? alignment.activeVerticalAlternativeId : undefined
  return {
    id: id(),
    label: input.label,
    roadId: alignment.id,
    roadName: alignment.name.slice(0, FIELD_REVIEW_LIMITS.name),
    ...(active ? { profileId: active } : {}),
    revision: input.revision.slice(0, 40),
    issuedOn: input.issuedOn,
    centreline: centreline.line,
    chainages: centreline.chainages,
    lengthM: round3(centreline.length),
    ticks,
    terrain: input.terrain,
    checks,
  }
}

/* -------------------------------------------------------------- field pack */

const xml = (value: string) =>
  value.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!)
const coords = (line: readonly Coordinate[]) => line.map(([x, y]) => `${x},${y}`).join(' ')
const data = (fields: Record<string, string | number>) =>
  `<ExtendedData>${Object.entries(fields)
    .map(([k, v]) => `<Data name="${xml(k)}"><value>${xml(String(v))}</value></Data>`)
    .join('')}</ExtendedData>`

/** The stretch of an issued centreline between two chainages. */
function issuedStretch(issue: FieldIssue, start: number, end: number): Coordinate[] {
  const inside = issue.centreline.filter((_, i) => issue.chainages[i] > start && issue.chainages[i] < end)
  return [issuedPositionAt(issue, start), ...inside, issuedPositionAt(issue, end)]
}

/**
 * The pack's KML: the issued centreline, its station ticks and one placemark per check. The issue and
 * check labels are in each placemark's name, where a crew sees them, and in its ExtendedData, where a
 * returned file keeps them. Observations go on a layer of their own with the check's label in the
 * name or a `check` attribute.
 */
export function fieldPackKml(
  issue: FieldIssue,
  /** What an empty revision prints (`RoadReportSettings.emptyFields`); absent is blank. */
  emptyFields?: EmptyFields,
): string {
  const revision = issue.revision || emptyFieldText(emptyFields, 'not recorded')
  const head = `${issue.label} · ${issue.roadName} · ${revision ? `Rev ${revision}` : 'Rev'} · ${issue.issuedOn}`
  const road = `<Placemark id="${xml(issue.label)}-centreline"><name>${xml(`${issue.label} ${issue.roadName}`)}</name><description>${xml(`Issued centreline. ${head}. Preliminary planning geometry, not for construction.`)}</description><styleUrl>#road</styleUrl>${data({ issue_id: issue.id, issue_label: issue.label, road: issue.roadName, revision: issue.revision, issued_on: issue.issuedOn })}<LineString><tessellate>1</tessellate><coordinates>${coords(issue.centreline)}</coordinates></LineString></Placemark>`
  const ticks = issue.ticks
    .map((t) => {
      const [x, y] = issuedPositionAt(issue, t.chainage)
      return `<Placemark><name>${xml(t.label)}</name><styleUrl>#tick</styleUrl><Point><coordinates>${x},${y}</coordinates></Point></Placemark>`
    })
    .join('')
  const checks = issue.checks
    .map((c) => {
      const fields = {
        issue_id: issue.id,
        issue_label: issue.label,
        check_id: c.id,
        check: c.label,
        kind: FIELD_CHECK_KINDS[c.kind].label,
        station: c.station,
        chainage_m: c.chainage,
        ...(c.endChainage !== undefined ? { end_chainage_m: c.endChainage } : {}),
      }
      const geometry =
        c.endChainage !== undefined
          ? `<LineString><tessellate>1</tessellate><coordinates>${coords(issuedStretch(issue, c.chainage, c.endChainage))}</coordinates></LineString>`
          : `<Point><coordinates>${c.coordinate[0]},${c.coordinate[1]}</coordinates></Point>`
      return `<Placemark id="${xml(`${issue.label}-${c.label}`)}"><name>${xml(`${c.label} ${FIELD_CHECK_KINDS[c.kind].label}`)}</name><description>${xml(`${c.station}. ${c.question} Record observations on your own layer with "${c.label}" in the name.`)}</description><styleUrl>#${c.endChainage !== undefined ? 'range' : 'check'}</styleUrl>${data(fields)}${geometry}</Placemark>`
    })
    .join('')
  const styles =
    '<Style id="road"><LineStyle><color>ff1f2fd8</color><width>4</width></LineStyle></Style>' +
    '<Style id="range"><LineStyle><color>ff00c8ff</color><width>8</width></LineStyle></Style>' +
    '<Style id="check"><IconStyle><color>ff00c8ff</color><scale>1.1</scale></IconStyle><LabelStyle><scale>1</scale></LabelStyle></Style>' +
    '<Style id="tick"><IconStyle><scale>0.5</scale></IconStyle><LabelStyle><scale>0.8</scale></LabelStyle></Style>'
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(head)}</name><description>${xml('Field review pack from PGMaps road design. Preliminary planning geometry, not for construction.')}</description>${styles}<Folder><name>Road</name>${road}</Folder><Folder><name>Stations</name>${ticks}</Folder><Folder><name>Checks</name>${checks}</Folder></Document></kml>\n`
}

/* ------------------------------------------------------------ observations */

/** FNV-1a, 32-bit, as hex: a short stable key, not a security hash. */
function hash(text: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

const NOTE_KEYS = /^(note|notes|comment|comments|remarks|result|observation)$/i
const OWN_KEYS = new Set(['name', 'description', 'source', 'kmlId', 'timestamp'])

type ObservationContent = Pick<FieldObservation, 'name' | 'note' | 'recordedAt' | 'coordinate' | 'attributes'>

function observationContent(o: ObservationContent): string {
  return JSON.stringify([o.name, o.note, o.coordinate, o.recordedAt ?? '', Object.entries(o.attributes).sort()])
}

/** Identity uses point content as well as the document-local KML ID, never the file name. */
function observationKey(kmlId: string, content: string): string {
  let h = 0xcbf29ce484222325n
  const key = JSON.stringify([kmlId, content])
  for (let i = 0; i < key.length; i++) {
    h = BigInt.asUintN(64, (h ^ BigInt(key.charCodeAt(i))) * 0x100000001b3n)
  }
  return `obs2:${h.toString(16).padStart(16, '0')}`
}

export interface ReadObservations {
  /** New observations, pending review. */
  added: FieldObservation[]
  /** Points already in the project (same key). */
  duplicates: number
  matched: FieldObservation[]
  /** Lines and polygons, which this release does not read as observations. */
  skipped: number
}

/** Points of a returned KML/KMZ, as pending observations. Features already held are counted, not added. */
export function readObservations(
  state: FieldReviewState | undefined,
  collection: GeoJSON.FeatureCollection,
  file: string,
): ReadObservations {
  const current = state ?? { issues: [], observations: [] }
  const held = new Map(current.observations.map((o) => [o.id, o]))
  const added: FieldObservation[] = [],
    matched: FieldObservation[] = []
  let duplicates = 0,
    skipped = 0
  for (const feature of collection.features) {
    if (feature.geometry?.type !== 'Point') {
      skipped++
      continue
    }
    const p = (feature.properties ?? {}) as Record<string, unknown>
    const name = (typeof p.name === 'string' ? p.name : '').slice(0, FIELD_REVIEW_LIMITS.name)
    const attributes: Record<string, string> = {}
    for (const [k, v] of Object.entries(p))
      if (!OWN_KEYS.has(k) && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'))
        if (Object.keys(attributes).length < FIELD_REVIEW_LIMITS.attributes)
          attributes[k.slice(0, 100)] = String(v).slice(0, FIELD_REVIEW_LIMITS.text)
    const noteParts = [
      typeof p.description === 'string' ? p.description : '',
      ...Object.entries(attributes)
        .filter(([k]) => NOTE_KEYS.test(k))
        .map(([, v]) => v),
    ].filter(Boolean)
    const note = [...new Set(noteParts)].join(' · ').slice(0, FIELD_REVIEW_LIMITS.text)
    const [x, y] = (feature.geometry as GeoJSON.Point).coordinates
    const recordedAt = typeof p.timestamp === 'string' ? p.timestamp : undefined
    const point: ObservationContent = {
      name,
      note,
      coordinate: [round7(x), round7(y)],
      ...(recordedAt !== undefined ? { recordedAt } : {}),
      attributes,
    }
    const content = observationContent(point)
    // Old Field exports used the UUID directly, including IDs starting with digits.
    const rawId = typeof p.kmlId === 'string' ? p.kmlId : ''
    const kmlId =
      attributes.obs_id && attributes.position && rawId === fieldPlacemarkId(attributes.obs_id)
        ? attributes.obs_id
        : rawId
    const key = observationKey(kmlId, content)
    // Allow an exact retry of a saved pre-upgrade return without trusting its unscoped key alone.
    const legacy = held.get(
      kmlId ? `kml:${kmlId}` : `obs:${hash(`${name}|${round7(x)}|${round7(y)}|${recordedAt ?? ''}`)}`,
    )
    if (held.has(key) || (legacy && observationContent(legacy) === content)) {
      matched.push(held.get(key) ?? legacy!)
      duplicates++
      continue
    }
    const named = namedCheck(current, { attributes, name, note })
    const observation: FieldObservation = {
      ...point,
      id: key,
      issueId:
        named?.issue.id ??
        (!explicitIssues(attributes).length && current.issues.length === 1 ? current.issues[0].id : null),
      checkId: named?.check?.id ?? null,
      match: named?.check ? 'file' : null,
      file: file.slice(0, FIELD_REVIEW_LIMITS.name),
      status: 'pending',
    }
    held.set(key, observation)
    added.push(observation)
  }
  if (current.observations.length + added.length > FIELD_REVIEW_LIMITS.observations)
    throw Error(`A project keeps at most ${FIELD_REVIEW_LIMITS.observations} field observations.`)
  return { added, matched, duplicates, skipped }
}

export interface ObservationReading {
  issue: FieldIssue | null
  check: FieldCheck | null
  /** Stations on the issued centreline, nearest first. */
  issued: StationCandidate[]
  /** Stations on the road as it stands, nearest first; empty when the road is gone or too far. */
  current: StationCandidate[]
  /** Issued checks near the point, nearest first, when none is matched. */
  nearChecks: { check: FieldCheck; distanceM: number }[]
  /** How far the point is from its matched check, metres. */
  fromCheckM: number | null
}

/** How an observation reads against its issue and the road as it stands. */
export function readObservation(
  state: FieldReviewState,
  observation: FieldObservation,
  road: { line: Coordinate[]; chainages: number[] } | null,
): ObservationReading {
  const issue = state.issues.find((i) => i.id === observation.issueId) ?? null
  const check = issue?.checks.find((c) => c.id === observation.checkId) ?? null
  const issued = issue ? stationCandidates(issue.centreline, issue.chainages, observation.coordinate) : []
  // With a matched check, the leg nearest the check's own station comes first.
  if (check) issued.sort((a, b) => Math.abs(a.chainage - check.chainage) - Math.abs(b.chainage - check.chainage))
  const current = road ? stationCandidates(road.line, road.chainages, observation.coordinate) : []
  const nearChecks = check
    ? []
    : (issue?.checks ?? [])
        .map((c) => ({ check: c, distanceM: round3(metresBetween(c.coordinate, observation.coordinate)) }))
        .filter((c) => c.distanceM <= FIELD_CHECK_NEAR_M)
        .sort((a, b) => a.distanceM - b.distanceM)
  return {
    issue,
    check,
    issued,
    current,
    nearChecks,
    fromCheckM: check ? round3(metresBetween(check.coordinate, observation.coordinate)) : null,
  }
}

/** The state with one observation changed; the rest and every issue kept as they are. */
export function withObservation(
  state: FieldReviewState,
  id: string,
  change: (o: FieldObservation) => FieldObservation,
): FieldReviewState {
  return { ...state, observations: state.observations.map((o) => (o.id === id ? change(o) : o)) }
}

/** Counts for a section summary. */
export function fieldReviewSummary(state: FieldReviewState | undefined) {
  const observations = state?.observations ?? []
  return {
    issues: state?.issues.length ?? 0,
    pending: observations.filter((o) => o.status === 'pending').length,
    accepted: observations.filter((o) => o.status === 'accepted').length,
    rejected: observations.filter((o) => o.status === 'rejected').length,
  }
}

/* ------------------------------------------------------------------ parsing */

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max
const lonLat = (v: unknown): v is Coordinate =>
  Array.isArray(v) && v.length === 2 && finite(v[0]) && finite(v[1]) && Math.abs(v[0]) <= 180 && Math.abs(v[1]) < 85
const DATE = /^\d{4}-\d{2}-\d{2}$/

function checkIssue(i: FieldIssue): boolean {
  if (
    !i ||
    !text(i.id, 100) ||
    !i.id ||
    !text(i.label, 20) ||
    !i.label ||
    !text(i.roadId, 200) ||
    !text(i.roadName, FIELD_REVIEW_LIMITS.name) ||
    (i.profileId !== undefined && !text(i.profileId, 200)) ||
    !text(i.revision, 40) ||
    !text(i.issuedOn, 10) ||
    !DATE.test(i.issuedOn) ||
    !Array.isArray(i.centreline) ||
    i.centreline.length < 2 ||
    i.centreline.length > FIELD_REVIEW_LIMITS.centrelineVertices ||
    !i.centreline.every(lonLat) ||
    !Array.isArray(i.chainages) ||
    i.chainages.length !== i.centreline.length ||
    !i.chainages.every((c, k) => finite(c) && (k === 0 || c >= i.chainages[k - 1])) ||
    !finite(i.lengthM) ||
    !Array.isArray(i.ticks) ||
    i.ticks.length > 2_000 ||
    !i.ticks.every((t) => t && finite(t.chainage) && text(t.label, 40)) ||
    !i.terrain ||
    !text(i.terrain.name, 300) ||
    !text(i.terrain.verticalReference, 300) ||
    (i.terrain.epsg !== undefined && !Number.isInteger(i.terrain.epsg)) ||
    !Array.isArray(i.checks) ||
    i.checks.length > FIELD_REVIEW_LIMITS.checks
  )
    return false
  const ids = new Set<string>(),
    labels = new Set<string>()
  for (const c of i.checks) {
    if (
      !c ||
      !text(c.id, 100) ||
      !c.id ||
      ids.has(c.id) ||
      !text(c.label, 20) ||
      labels.has(c.label) ||
      !(c.kind in FIELD_CHECK_KINDS) ||
      !finite(c.chainage) ||
      (c.endChainage !== undefined && (!finite(c.endChainage) || c.endChainage < c.chainage)) ||
      !text(c.station, 100) ||
      !lonLat(c.coordinate) ||
      !text(c.question, FIELD_REVIEW_LIMITS.text) ||
      (c.crossingId !== undefined && !text(c.crossingId, 200))
    )
      return false
    ids.add(c.id)
    labels.add(c.label)
  }
  return true
}

function checkObservation(o: FieldObservation): boolean {
  return (
    !!o &&
    text(o.id, 200) &&
    !!o.id &&
    (o.issueId === null || text(o.issueId, 100)) &&
    (o.checkId === null || text(o.checkId, 100)) &&
    (o.match === null || o.match === 'file' || o.match === 'designer') &&
    text(o.name, FIELD_REVIEW_LIMITS.name) &&
    text(o.note, FIELD_REVIEW_LIMITS.text) &&
    lonLat(o.coordinate) &&
    (o.recordedAt === undefined || text(o.recordedAt, 40)) &&
    !!o.attributes &&
    typeof o.attributes === 'object' &&
    !Array.isArray(o.attributes) &&
    Object.keys(o.attributes).length <= FIELD_REVIEW_LIMITS.attributes &&
    Object.entries(o.attributes).every(([k, v]) => k.length <= 100 && text(v, FIELD_REVIEW_LIMITS.text)) &&
    (o.photoData === undefined ||
      (text(o.photoData, FIELD_REVIEW_LIMITS.photoChars) &&
        /^data:image\/(?:jpeg|png|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(o.photoData))) &&
    text(o.file, FIELD_REVIEW_LIMITS.name) &&
    (o.status === 'pending' || o.status === 'accepted' || o.status === 'rejected') &&
    (o.issuedChainage === undefined || finite(o.issuedChainage)) &&
    (o.currentChainage === undefined || finite(o.currentChainage)) &&
    (o.decidedOn === undefined || (text(o.decidedOn, 10) && DATE.test(o.decidedOn)))
  )
}

export function parseFieldReview(raw: unknown): FieldReviewState {
  const r = raw as FieldReviewState
  if (!r || typeof r !== 'object' || !Array.isArray(r.issues) || !Array.isArray(r.observations))
    throw Error('Field review must list issues and observations.')
  if (r.issues.length > FIELD_REVIEW_LIMITS.issues)
    throw Error(`A project keeps at most ${FIELD_REVIEW_LIMITS.issues} field issues.`)
  if (r.observations.length > FIELD_REVIEW_LIMITS.observations)
    throw Error(`A project keeps at most ${FIELD_REVIEW_LIMITS.observations} field observations.`)
  const issueIds = new Set<string>(),
    labels = new Set<string>()
  for (const issue of r.issues) {
    if (!checkIssue(issue) || issueIds.has(issue.id) || labels.has(issue.label))
      throw Error('Invalid field review issue.')
    issueIds.add(issue.id)
    labels.add(issue.label)
  }
  let total = 0
  const ids = new Set<string>()
  for (const o of r.observations) {
    if (!checkObservation(o) || ids.has(o.id)) throw Error('Invalid field observation.')
    total += o.photoData?.length ?? 0
    if (total > FIELD_REVIEW_LIMITS.projectPhotoChars) throw Error('Field photos exceed the project limit.')
    ids.add(o.id)
  }
  return structuredClone({ issues: r.issues, observations: r.observations })
}
