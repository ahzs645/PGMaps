/**
 * The field review's rules that need no road: the limits, the check kinds and their questions, what an issue, a check
 * and an observation hold, where a returned point falls along an issued centreline (`stationCandidates`,
 * `issuedPositionAt`) and which issue and check it names (`namedCheck`). `fieldReview.ts` issues a road and reads
 * observations with them and exports every one of them, so the designer imports that file as before.
 *
 * They stand apart from it because it imports the road engine to fit an issue's centreline: PGMaps Field
 * (`apps/mobile/src/shared/roadDesigner.ts`) reads a pack and names a point with these rules alone, and importing them
 * from `fieldReview.ts` put the engine's forty modules in the phone's bundle, which runs none of them. Nothing here may
 * import the engine, a template or a terrain.
 *
 * Pure: no DOM or network access.
 */
import type { Coordinate } from './types'

export const FIELD_REVIEW_LIMITS = {
  issues: 50,
  checks: 200,
  observations: 2_000,
  centrelineVertices: 5_000,
  text: 2_000,
  name: 200,
  attributes: 50,
  photoChars: 12_000_000,
  projectPhotoChars: 48_000_000,
} as const
/** Station ticks on the field pack, metres. */
export const FIELD_PACK_TICK_M = 100
/** A returned point this far or nearer from a centreline is given its stations there. */
export const FIELD_MATCH_RADIUS_M = 75
/** Two candidate stations closer than this along the road are one candidate. */
export const FIELD_CANDIDATE_SEPARATION_M = 30
/** Candidate stations listed at most per road. */
export const FIELD_MAX_CANDIDATES = 3
/** An issued check this near a returned point is listed as a possible match. */
export const FIELD_CHECK_NEAR_M = 50

export type FieldCheckKind = 'crossing' | 'landing' | 'rock' | 'wet-ground' | 'other'
export const FIELD_CHECK_KINDS: Record<FieldCheckKind, { label: string; prefix: string; question: string }> = {
  crossing: {
    label: 'Crossing',
    prefix: 'C',
    question: 'Is there a defined channel? Record width, depth, flow, substrate and the structure it needs.',
  },
  landing: { label: 'Landing', prefix: 'L', question: 'Is this a workable landing? Record size, grade and drainage.' },
  rock: { label: 'Rock', prefix: 'R', question: 'Where does rock start and end, and how deep is overburden?' },
  'wet-ground': {
    label: 'Wet ground',
    prefix: 'W',
    question: 'How far does the wet ground run, and what is the soil?',
  },
  other: { label: 'Check', prefix: 'X', question: 'Check this place on the ground.' },
}

export interface FieldCheck {
  /** Stable id, written into the pack beside the label. */
  id: string
  /** Short label the crew writes back: "C-03". Unique within its issue. */
  label: string
  kind: FieldCheckKind
  chainage: number
  /** A range's end; absent for a point. */
  endChainage?: number
  /** The station as the pack printed it. */
  station: string
  coordinate: Coordinate
  question: string
  /** The crossing register row it was seeded from. */
  crossingId?: string
}

export interface FieldIssue {
  id: string
  /** "FR-01": unique in the project, printed on every page and placemark. */
  label: string
  roadId: string
  roadName: string
  /** The road's active profile when issued. */
  profileId?: string
  revision: string
  /** YYYY-MM-DD. */
  issuedOn: string
  /** The fitted centreline, longitude/latitude, with each vertex's chainage. */
  centreline: Coordinate[]
  chainages: number[]
  lengthM: number
  /** Station ticks as printed. */
  ticks: { chainage: number; label: string }[]
  terrain: { name: string; verticalReference: string; epsg?: number }
  checks: FieldCheck[]
}

export type FieldObservationStatus = 'pending' | 'accepted' | 'rejected'

export interface FieldObservation {
  /** Stable key from the returned file: its placemark id, else its name, place and time. */
  id: string
  /** The issue it was read against; null when the file named none and the designer has not chosen. */
  issueId: string | null
  /** The check it answers: written in the file (`match: 'file'`) or chosen by the designer. */
  checkId: string | null
  match: 'file' | 'designer' | null
  name: string
  note: string
  coordinate: Coordinate
  recordedAt?: string
  attributes: Record<string, string>
  /** Raster data URL from this observation's own KMZ, kept outside the deduplication key. */
  photoData?: string
  /** The returned file's name. */
  file: string
  status: FieldObservationStatus
  /** The station on the issued centreline the designer confirmed. */
  issuedChainage?: number
  /** The station on the road as it stands, confirmed on accepting. */
  currentChainage?: number
  decidedOn?: string
}

export interface FieldReviewState {
  issues: FieldIssue[]
  observations: FieldObservation[]
}

/* ---------------------------------------------------------------- geometry */

const RAD = Math.PI / 180
const METRES_PER_DEGREE = 111_194.93
export const round7 = (v: number) => Math.round(v * 1e7) / 1e7
export const round3 = (v: number) => Math.round(v * 1e3) / 1e3

export interface StationCandidate {
  chainage: number
  /** Negative left of the centreline looking up-station. */
  offset: number
  distanceM: number
}

/**
 * Every place along a centreline within `radius` of a point, nearest first. Feet closer than
 * `FIELD_CANDIDATE_SEPARATION_M` along the line are one candidate, so the two legs of a switchback
 * come back as two candidates and a straight road as one.
 */
export function stationCandidates(
  line: readonly Coordinate[],
  chainages: readonly number[],
  point: Coordinate,
  radius = FIELD_MATCH_RADIUS_M,
): StationCandidate[] {
  const cos = Math.cos(point[1] * RAD)
  const local = (c: Coordinate) => [(c[0] - point[0]) * METRES_PER_DEGREE * cos, (c[1] - point[1]) * METRES_PER_DEGREE]
  const all: StationCandidate[] = []
  let previous = line.length ? local(line[0]) : null
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = previous!
    const [bx, by] = local(line[i])
    previous = [bx, by]
    const dx = bx - ax,
      dy = by - ay
    const span = dx * dx + dy * dy
    const t = span > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / span)) : 0
    const px = ax + dx * t,
      py = ay + dy * t
    const d = Math.hypot(px, py)
    // The point relative to the foot, crossed with the direction of travel: positive is to the left.
    const cross = dx * -py - dy * -px
    all.push({
      chainage: chainages[i - 1] + (chainages[i] - chainages[i - 1]) * t,
      offset: cross > 0 ? -d : d,
      distanceM: d,
    })
  }
  // Only where the road comes nearest the point: a local minimum of distance along the line.
  const feet = all
    .filter(
      (f, i) =>
        f.distanceM <= radius &&
        (i === 0 || f.distanceM <= all[i - 1].distanceM) &&
        (i === all.length - 1 || f.distanceM <= all[i + 1].distanceM),
    )
    .sort((a, b) => a.distanceM - b.distanceM)
  const picked: StationCandidate[] = []
  for (const foot of feet) {
    if (picked.some((p) => Math.abs(p.chainage - foot.chainage) < FIELD_CANDIDATE_SEPARATION_M)) continue
    picked.push({ chainage: round3(foot.chainage), offset: round3(foot.offset), distanceM: round3(foot.distanceM) })
    if (picked.length >= FIELD_MAX_CANDIDATES) break
  }
  return picked
}

/** Metres between two longitude/latitude points (equirectangular; fine at field-check distances). */
export function metresBetween(a: Coordinate, b: Coordinate) {
  const cos = Math.cos(((a[1] + b[1]) / 2) * RAD)
  return Math.hypot((a[0] - b[0]) * METRES_PER_DEGREE * cos, (a[1] - b[1]) * METRES_PER_DEGREE)
}

/** The point on an issued centreline at a chainage. */
export function issuedPositionAt(issue: Pick<FieldIssue, 'centreline' | 'chainages'>, chainage: number): Coordinate {
  const { centreline: line, chainages } = issue
  if (chainage <= chainages[0]) return line[0]
  for (let i = 1; i < line.length; i++)
    if (chainage <= chainages[i]) {
      const t = (chainage - chainages[i - 1]) / (chainages[i] - chainages[i - 1] || 1)
      return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]
    }
  return line[line.length - 1]
}

/* ------------------------------------------------------- naming an issue and a check */

const CHECK_KEYS = /^(check|check_?label|check_?id|label|site|site_?id|field_?check)$/i
const ISSUE_KEYS = /^(issue|issue_?id|issue_?label)$/i

export function explicitIssues(attributes: Record<string, string>) {
  return Object.entries(attributes)
    .filter(([key, value]) => ISSUE_KEYS.test(key) && value.trim())
    .map(([key, value]) => [key, value.trim()] as const)
}

/** The issue and check a returned feature names in its attributes, then its name, then its note. */
export function namedCheck(
  state: Pick<FieldReviewState, 'issues'>,
  texts: { attributes: Record<string, string>; name: string; note: string },
): { issue: FieldIssue; check: FieldCheck } | { issue: FieldIssue; check: null } | null {
  const explicit = explicitIssues(texts.attributes)
  const named = state.issues.filter((i) =>
    explicit.length
      ? explicit.every(([key, value]) =>
          /^issue_?id$/i.test(key) ? value === i.id : value === i.id || value.toUpperCase() === i.label.toUpperCase(),
        )
      : [texts.name, texts.note].some((t) => t === i.id || new RegExp(`\\b${i.label}\\b`, 'i').test(t)),
  )
  if (explicit.length && named.length !== 1) return null
  const pool = named.length ? named : state.issues
  const checkTexts = [
    ...Object.entries(texts.attributes)
      .filter(([k]) => CHECK_KEYS.test(k))
      .map(([, v]) => v.trim()),
    texts.name,
    texts.note,
  ]
  for (const text of checkTexts) {
    const found: { issue: FieldIssue; check: FieldCheck }[] = []
    for (const issue of pool)
      for (const check of issue.checks)
        if (text === check.id || new RegExp(`(^|[^A-Z0-9-])${check.label}(?![0-9])`, 'i').test(text))
          found.push({ issue, check })
    // A label two issues share is no match until an issue is named.
    if (found.length === 1) return found[0]
    if (found.length > 1) {
      const latest = found.filter((f) => f.issue === pool.at(-1))
      if (named.length === 1 && latest.length === 1) return latest[0]
      return null
    }
  }
  return named.length === 1 ? { issue: named[0], check: null } : null
}

/** XML IDs must start with a letter or underscore. Encode other characters without collisions. */
export function fieldPlacemarkId(id: string) {
  return 'obs-' + id.replace(/[^a-z0-9.-]/gi, (c) => '_' + c.charCodeAt(0).toString(16) + '_')
}
