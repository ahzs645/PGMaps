/**
 * What the crew records on the phone, and how it reads against the packs it holds.
 *
 * The join a returned observation will get in the road designer is the designer's own rule
 * (`namedCheck`), run here on the same texts the export will write, so the crew sees before they
 * leave the site which check a point will answer, or that it will answer none.
 *
 * Pure: no DOM, React Native or network access.
 */
import type { Coordinate } from '@/pages/dev-forestry-roads/types'
import {
  FIELD_REVIEW_LIMITS,
  namedCheck,
  stationCandidates,
  type FieldCheck,
  type FieldIssue,
  type StationCandidate,
} from '../shared/roadDesigner'
import { observationTexts } from './exportKml'

import type { Details, Category } from '@/lib/fieldNotes/notebook'
export { categories, type Category } from '@/lib/fieldNotes/notebook'
export type PositionSource = 'gps' | 'map'

export interface PhoneObservation extends Details {
  /** Local feature association only. Never include this key in a map URL. */
  siteKey?: string
  /** Made on the phone once; written as the placemark id and `obs_id`, never changed. */
  id: string
  /** The pack's issue id it was recorded under, or null when no pack was open. */
  issueId: string | null
  /** The check it answers, chosen by the crew; null for a free note. */
  checkId: string | null
  category?: Category
  note: string
  /** Longitude, latitude (WGS84). */
  coordinate: Coordinate
  /** Where the position came from: the phone's GPS fix or a place tapped on the map. */
  source: PositionSource
  /** Horizontal accuracy the phone reported for a GPS fix, metres. */
  accuracyM?: number
  /** ISO 8601 instant, UTC. */
  recordedAt: string
  /** A photo kept with the app's data, by file name in its photo folder. */
  photo?: string
}

export const NOTE_MAX_CHARS = FIELD_REVIEW_LIMITS.text

export interface ObservationDraft {
  issueId: string | null
  checkId: string | null
  category?: Category
  note: string
  coordinate: Coordinate
  source: PositionSource
  accuracyM?: number
  photo?: string
}

const round7 = (v: number) => Math.round(v * 1e7) / 1e7

/** A new observation. The note is cut to what the designer keeps. */
export function makeObservation(draft: ObservationDraft, id: string, now: Date): PhoneObservation {
  if (!Number.isFinite(draft.coordinate[0]) || !Number.isFinite(draft.coordinate[1]))
    throw Error('An observation needs a position.')
  return {
    id,
    issueId: draft.issueId,
    checkId: draft.issueId ? draft.checkId : null,
    ...(draft.category ? { category: draft.category } : {}),
    note: draft.note.trim().slice(0, NOTE_MAX_CHARS),
    coordinate: [round7(draft.coordinate[0]), round7(draft.coordinate[1])],
    source: draft.source,
    ...(draft.source === 'gps' && draft.accuracyM !== undefined && Number.isFinite(draft.accuracyM)
      ? { accuracyM: Math.round(draft.accuracyM * 10) / 10 }
      : {}),
    recordedAt: now.toISOString(),
    ...(draft.photo ? { photo: draft.photo } : {}),
  }
}

export interface ObservationPreview {
  issue: FieldIssue | null
  /** The check the designer's import will join this observation to, or null. */
  joins: FieldCheck | null
  /** The crew chose a check but the designer's rule will not join it (should not happen; shown if it does). */
  choiceLost: boolean
  /** Places along the issued line near the point, nearest first; approximate on the phone. */
  stations: StationCandidate[]
}

/** How an observation will read in the road designer, previewed with the designer's own rules. */
export function previewObservation(issues: readonly FieldIssue[], o: PhoneObservation): ObservationPreview {
  const issue = issues.find((i) => i.id === o.issueId) ?? null
  const texts = observationTexts(o, issue)
  const named = namedCheck({ issues: [...issues] }, texts)
  const joins = named?.check ?? null
  const stations = issue ? stationCandidates(issue.centreline, issue.chainages, o.coordinate) : []
  return { issue, joins, choiceLost: !!o.checkId && joins?.id !== o.checkId, stations }
}

/** A station candidate in words, using the pack's own printed ticks around it. */
export function describeStation(issue: FieldIssue, c: StationCandidate): string {
  const before = [...issue.ticks].reverse().find((t) => t.chainage <= c.chainage)
  const after = issue.ticks.find((t) => t.chainage > c.chainage)
  const side =
    Math.abs(c.offset) < 1 ? 'on the line' : `${Math.round(Math.abs(c.offset))} m ${c.offset < 0 ? 'left' : 'right'}`
  const where = before && after ? `between ${before.label} and ${after.label}` : before ? `past ${before.label}` : ''
  return `about ${Math.round(c.chainage)} m along ${issue.label}${where ? ` (${where})` : ''}, ${side}`
}
