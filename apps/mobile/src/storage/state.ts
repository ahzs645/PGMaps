/**
 * Everything the app keeps on the phone, as one JSON document, and the edits that change it.
 *
 * A pack is kept as the KML text the designer wrote, and read again on every start
 * (`readFieldPack`), so the phone never holds a second, drifting copy of the issue. Photos are files
 * beside the document (see `expoStorage.ts`); the document holds only their names.
 *
 * Pure: no DOM, React Native or network access.
 */
import { normalizeOutdoorsPlan, type OutdoorsPlan } from '@/maps/outdoors/planModel'
import { addForm, type FieldForm } from '@/lib/fieldNotes/forms'
import { isPrivate, readSharePrivacy, type SharePrivacy } from '@/lib/share/privacy'
import { validDetails } from '@/lib/fieldNotes/notebook'
import { validSurvey, type Survey } from '../field/survey'
import { validEdits, type Edits } from '../projects/model'
import { validSheet, type FieldSheet } from '../field/sheets'
import { MAP_APPS, type MapAppId } from '@/lib/mapApps/catalogue'
import type { TableLayout } from '@/lib/mapApps/resultTable'
import { wheelSound, type WheelSound } from '@/lib/mapApps/wheel'
import { validArea, validId, type Area } from '../offline/area'
import { validCamera } from '@/lib/mapApps/links'
import type { SavedPlace } from '@/lib/mapApps/places'
import { readFieldPack, type FieldPack } from '../pack/readPack'
import { FIELD_REVIEW_LIMITS } from '../shared/roadDesigner'
import { categories, type PhoneObservation } from '../observations/model'
import { scaleSettings, type ScaleSettings } from '@/lib/mapApps/scale'
import { mapPreferences, type MapPreferences } from '@/lib/mapApps/controls'
import {
  readCampusChoices,
  readDefaultMap,
  readRecentMaps,
  type CampusChoices,
  type DefaultMap,
  type RecentMap,
} from '../indoor/catalogue'
import { readSkiChoices, type SkiChoices } from '../ski/choices'
import { readBearingReference, type BearingReference } from '../location/compass'
import { readActivitySettings, type ActivitySettings } from '@/lib/activity/settings'
import { readTemperatureDisplay, type TemperatureDisplay } from '@/lib/weather/forecastUnits'
import { readStoredForecast, type StoredForecast } from '../weather/forecastChoice'

export const STATE_VERSION = 1
export class StateVersionError extends Error {}

export interface StoredPack {
  fileName: string
  kml: string
  openedAt: string
}

export type BasemapChoice =
  | { kind: 'pdf'; id: string }
  | { kind: 'online' }
  | { kind: 'pmtiles'; file: string; tileType: string }

export type { DefaultMap, RecentMap }

/** The map preferences Field keeps: the shared ones and the north its bearings are read from. */
export interface FieldPreferences extends MapPreferences {
  /** The Maps catalogue uses icons by default and a list when preferred. */
  mapList?: boolean
  /** Which north bearings and the heading are written from; true north when unset. */
  bearingReference?: BearingReference
  /** Whether weather leads with the air or the feels-like temperature; the air's when unset. */
  temperatureDisplay?: TemperatureDisplay
}

export interface AppState extends FieldPreferences {
  outdoorsPlan?: OutdoorsPlan
  scale?: ScaleSettings
  /** Activity recording: the activity picked, fix policy, auto-pause and accepted personal Munter rates. */
  activity?: ActivitySettings
  /** The forecast layer's field, model and opacities (weather/forecastChoice.ts); not whether it is on, nor the hour. */
  forecast?: StoredForecast
  /** How the UNBC campus is drawn, and the labels left off it. */
  campus?: CampusChoices
  /** How the ski hills are drawn and ridden, where it is not as they come. */
  ski?: SkiChoices
  /** What the person's shares leave out (library/SharePrivacy.tsx); everything is shared when unset. */
  sharePrivacy?: SharePrivacy
  version: typeof STATE_VERSION
  packs: StoredPack[]
  /** The pack new observations are recorded under. */
  activeIssueId: string | null
  observations: PhoneObservation[]
  /** Local PMTiles archives the crew added, by file name in the basemap folder. */
  basemaps: { file: string; tileType: string; addedAt: string }[]
  basemap: BasemapChoice
  surveys?: Survey[]
  forms?: FieldForm[]
  models?: Record<string, Edits>
  sheets?: FieldSheet[]
  saved?: SavedPlace[]
  tableLayouts?: SavedColumns[]
  recentMaps?: RecentMap[]
  defaultMap?: DefaultMap
  wheelSound?: WheelSound
  areas?: Area[]
  activeArea?: string
  lastExport?: { at: string; count: number; file: string }
}

type SavedColumns = TableLayout & { map: MapAppId; layer: string }

function readTableLayouts(raw: unknown): SavedColumns[] {
  if (!Array.isArray(raw)) return []
  const column = (id: unknown): id is string => typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id) && id !== 'name'
  return raw.flatMap((layout): SavedColumns[] => {
    if (
      !layout ||
      !MAP_APPS.some((app) => app.id === layout.map) ||
      !isText(layout.layer, 300) ||
      !Array.isArray(layout.hidden)
    )
      return []
    const hidden: string[] = layout.hidden.filter(column)
    const first = column(layout.first) && !hidden.includes(layout.first) ? layout.first : undefined
    return hidden.length || first ? [{ map: layout.map, layer: layout.layer, hidden, first }] : []
  })
}

export function withTableLayout(state: AppState, map: MapAppId, layer: string, layout: TableLayout): AppState {
  const remaining = state.tableLayouts?.filter((entry) => entry.map !== map || entry.layer !== layer) ?? []
  if (layout.hidden.length || layout.first) remaining.push({ map, layer, hidden: layout.hidden, first: layout.first })
  return { ...state, tableLayouts: remaining.length ? remaining : undefined }
}

export const EMPTY_STATE: AppState = {
  version: STATE_VERSION,
  packs: [],
  activeIssueId: null,
  observations: [],
  basemaps: [],
  basemap: { kind: 'online' },
}

export const MAX_PACKS = 20

/* ---------------------------------------------------------------- reading */

const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max
const isFinite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/
const FILE = /^[A-Za-z0-9._-]{1,120}$/

function checkObservation(o: PhoneObservation): boolean {
  return (
    !!o &&
    validDetails(o, !!o.photo) &&
    isText(o.id, 100) &&
    !!o.id &&
    (o.issueId === null || isText(o.issueId, 100)) &&
    (o.checkId === null || isText(o.checkId, 100)) &&
    (o.category === undefined || categories.includes(o.category)) &&
    isText(o.note, FIELD_REVIEW_LIMITS.text) &&
    Array.isArray(o.coordinate) &&
    o.coordinate.length === 2 &&
    isFinite(o.coordinate[0]) &&
    isFinite(o.coordinate[1]) &&
    Math.abs(o.coordinate[0]) <= 180 &&
    Math.abs(o.coordinate[1]) < 85 &&
    (o.source === 'gps' || o.source === 'map') &&
    (o.accuracyM === undefined || isFinite(o.accuracyM)) &&
    isText(o.recordedAt, 40) &&
    ISO.test(o.recordedAt) &&
    (o.photo === undefined || (isText(o.photo, 120) && FILE.test(o.photo)))
  )
}

/** The kept document, checked. Throws on anything it cannot read whole; the caller keeps the file aside. */
export function parseAppState(text: string): AppState {
  const raw = JSON.parse(text) as AppState
  if (!raw || typeof raw !== 'object' || !Number.isInteger(raw.version)) throw Error('Invalid saved field library.')
  if (raw.version !== STATE_VERSION) throw new StateVersionError(`Saved data is not version ${STATE_VERSION}.`)
  if (!Array.isArray(raw.packs) || !Array.isArray(raw.observations) || !Array.isArray(raw.basemaps))
    throw Error('Saved data is missing its packs, observations or basemaps.')
  for (const p of raw.packs)
    if (!p || !isText(p.fileName, 300) || typeof p.kml !== 'string' || !isText(p.openedAt, 40))
      throw Error('Saved data holds a pack it cannot read.')
  const ids = new Set<string>()
  for (const o of raw.observations) {
    if (!checkObservation(o) || ids.has(o.id)) throw Error('Saved data holds an observation it cannot read.')
    ids.add(o.id)
  }
  for (const b of raw.basemaps)
    if (!b || !isText(b.file, 120) || !FILE.test(b.file) || !isText(b.tileType, 20))
      throw Error('Saved data holds a basemap it cannot read.')
  const sheets = Array.isArray(raw.sheets) ? raw.sheets.filter(validSheet) : []
  if (raw.surveys !== undefined && (!Array.isArray(raw.surveys) || !raw.surveys.every(validSurvey)))
    throw Error('Invalid saved measurements.')
  const models = Object.fromEntries(
    Object.entries(raw.models ?? {}).filter(([key, e]) => /^[a-z0-9-]+$/.test(key) && validEdits(e)),
  )
  const selected = raw.basemap
  const basemap: BasemapChoice =
    selected?.kind === 'pdf' && sheets.some((s) => s.id === selected.id)
      ? selected
      : raw.basemap?.kind === 'pmtiles' && raw.basemaps.some((b) => b.file === (raw.basemap as { file: string }).file)
        ? raw.basemap
        : { kind: 'online' }
  const areas = Array.isArray(raw.areas) ? raw.areas.filter(validArea) : []
  const tableLayouts = readTableLayouts(raw.tableLayouts)
  const defaultMap = readDefaultMap(raw.defaultMap, validId)
  const recentMaps = readRecentMaps(raw.recentMaps)
  const bearingReference = readBearingReference(raw.bearingReference)
  const activity = readActivitySettings(raw.activity)
  const temperatureDisplay = readTemperatureDisplay(raw.temperatureDisplay)
  const forecast = readStoredForecast(raw.forecast)
  const campus = readCampusChoices(raw.campus)
  const ski = readSkiChoices(raw.ski)
  const sharePrivacy = readSharePrivacy(raw.sharePrivacy)
  const outdoorsPlan = normalizeOutdoorsPlan(raw.outdoorsPlan)
  return {
    version: STATE_VERSION,
    ...(areas.length ? { areas } : {}),
    ...(recentMaps.length ? { recentMaps } : {}),
    ...(defaultMap ? { defaultMap } : {}),
    ...(tableLayouts.length ? { tableLayouts } : {}),
    ...(raw.wheelSound !== undefined ? { wheelSound: wheelSound(raw.wheelSound).value } : {}),
    ...(areas.some((a) => a.id === raw.activeArea) ? { activeArea: raw.activeArea } : {}),
    packs: raw.packs,
    activeIssueId: typeof raw.activeIssueId === 'string' ? raw.activeIssueId : null,
    observations: raw.observations,
    basemaps: raw.basemaps,
    ...(raw.forms?.length ? { forms: raw.forms.reduce(addForm, [] as FieldForm[]) } : {}),
    ...(raw.surveys?.length ? { surveys: raw.surveys } : {}),
    ...(Object.keys(models).length ? { models } : {}),
    ...(sheets.length ? { sheets } : {}),
    basemap,
    ...mapPreferences(raw),
    ...(raw.mapList === true ? { mapList: true } : {}),
    ...(bearingReference ? { bearingReference } : {}),
    ...(activity ? { activity } : {}),
    ...(temperatureDisplay ? { temperatureDisplay } : {}),
    ...(forecast ? { forecast } : {}),
    ...(campus ? { campus } : {}),
    ...(ski ? { ski } : {}),
    ...(outdoorsPlan ? { outdoorsPlan } : {}),
    ...(isPrivate(sharePrivacy) ? { sharePrivacy } : {}),
    ...(raw.scale ? { scale: scaleSettings(raw.scale) } : {}),
    ...(Array.isArray(raw.saved)
      ? {
          saved: raw.saved.filter(
            (p) =>
              p &&
              MAP_APPS.some((a) => a.id === p.mode) &&
              isText(p.title, 300) &&
              p.camera &&
              validCamera(p.camera) &&
              (p.project === undefined || (typeof p.project === 'string' && /^[a-z0-9_-]+$/i.test(p.project))),
          ),
        }
      : {}),
    ...(raw.lastExport ? { lastExport: raw.lastExport } : {}),
  }
}

export function serializeAppState(state: AppState): string {
  return JSON.stringify(state)
}

/** The packs a state holds, read again from their KML. A pack that no longer reads is named, not dropped. */
export function readPacks(state: AppState): { packs: FieldPack[]; unreadable: string[] } {
  const packs: FieldPack[] = []
  const unreadable: string[] = []
  for (const p of state.packs) {
    try {
      packs.push(readFieldPack(p.kml))
    } catch {
      unreadable.push(p.fileName)
    }
  }
  return { packs, unreadable }
}

/* ------------------------------------------------------------------ edits */

/** The state with a pack added, or replaced when the same issue was opened before. */
export function withPack(
  state: AppState,
  fileName: string,
  kml: string,
  now: Date,
): { state: AppState; pack: FieldPack; replaced: boolean } {
  const pack = readFieldPack(kml)
  const held = readPacks(state).packs
  const at = held.findIndex((p) => p.issue.id === pack.issue.id)
  const entry: StoredPack = { fileName: fileName.slice(0, 300), kml, openedAt: now.toISOString() }
  if (at < 0 && state.packs.length >= MAX_PACKS)
    throw Error(`The app holds at most ${MAX_PACKS} packs; remove one first.`)
  const packs =
    at < 0
      ? [...state.packs, entry]
      : state.packs.map((p) => {
          try {
            return readFieldPack(p.kml).issue.id === pack.issue.id ? entry : p
          } catch {
            return p
          }
        })
  return { state: { ...state, packs, activeIssueId: pack.issue.id }, pack, replaced: at >= 0 }
}

/**
 * The state without a pack. Refused while observations were recorded under it: they would lose their
 * issue. When the pack removed was the selected one, the pack opened last among those left is
 * selected: with none selected the screen read "No field pack open" over a pack that was.
 */
export function withoutPack(state: AppState, issueId: string): AppState {
  const count = state.observations.filter((o) => o.issueId === issueId).length
  if (count)
    throw Error(
      `${count} observation${count === 1 ? ' was' : 's were'} recorded under this pack. Export and delete them first.`,
    )
  const packs = state.packs.filter((p) => {
    try {
      return readFieldPack(p.kml).issue.id !== issueId
    } catch {
      return true
    }
  })
  if (state.activeIssueId !== issueId) return { ...state, packs }
  let next: { id: string; openedAt: string } | null = null
  for (const p of packs) {
    try {
      const id = readFieldPack(p.kml).issue.id
      if (!next || p.openedAt > next.openedAt) next = { id, openedAt: p.openedAt }
    } catch {
      // a pack that no longer reads cannot be the selected one
    }
  }
  return { ...state, packs, activeIssueId: next?.id ?? null }
}

export function withObservation(state: AppState, o: PhoneObservation): AppState {
  if (state.observations.length >= FIELD_REVIEW_LIMITS.observations)
    throw Error(
      `A project keeps at most ${FIELD_REVIEW_LIMITS.observations} field observations; export and clear some first.`,
    )
  if (state.observations.some((x) => x.id === o.id)) throw Error('This observation is already recorded.')
  return { ...state, observations: [...state.observations, o] }
}

export function withoutObservation(state: AppState, id: string): AppState {
  return { ...state, observations: state.observations.filter((o) => o.id !== id) }
}
