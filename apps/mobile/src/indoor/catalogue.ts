/**
 * The indoor and ski maps in the Maps catalogue, in recents and as launch maps,
 * and how the stored values are read. Neither is one of the shared catalogue's `MapAppId`s, which the
 * web menu and links also read; the phone keeps each beside them under its own id.
 *
 * Pure: no React Native, DOM or network access.
 */
import { MAP_APPS, type MapAppId } from '@/lib/mapApps/catalogue'
import { isLabelGroup, type LabelGroup } from '@/pages/dev-indoor-maps/campusMarks'
import { indoorMap } from '@/pages/dev-indoor-maps/presentation'

import { hills, skiEntry, type SkiId } from '../ski/catalogue'

export type IndoorMapId = typeof indoorMap.id
/** A map the catalogue lists under Recently opened. */
export type RecentMap = MapAppId | IndoorMapId | typeof skiEntry.id
/** The map Field opens at launch. An imported map is addressed by its local copy ID, never a path or a URL. */
export type DefaultMap = MapAppId | { mini: string } | { indoor: IndoorMapId } | { ski: SkiId }

/** The catalogue card's subject: the shared names, and the tone of its icon tile. */
export const indoorEntry = { ...indoorMap, tone: 'violet' } as const
export type IndoorEntry = typeof indoorEntry

export function isIndoorMap(id: unknown): id is IndoorMapId {
  return id === indoorMap.id
}

const RECENT_LIMIT = 5

/** Recents as stored: known catalogue maps, including indoor and ski maps, each once, newest first. */
export function readRecentMaps(raw: unknown): RecentMap[] {
  if (!Array.isArray(raw)) return []
  const known = raw.filter(
    (id): id is RecentMap => id === skiEntry.id || isIndoorMap(id) || MAP_APPS.some((app) => app.id === id),
  )
  return [...new Set(known)].slice(0, RECENT_LIMIT)
}

/** The recents after a visit to `id`. */
export function withRecent(recent: readonly RecentMap[] | undefined, id: RecentMap): RecentMap[] {
  return [id, ...(recent ?? []).filter((item) => item !== id)].slice(0, RECENT_LIMIT)
}

/**
 * What Recently opened shows: never the map on screen, which is the Current map. In Field no
 * catalogue map is current, so every recent shows.
 */
export function shownRecents(
  recent: readonly RecentMap[] | undefined,
  current: { inField: boolean; indoor: boolean; ski?: boolean; active: MapAppId },
): RecentMap[] {
  const open: RecentMap | undefined = current.ski
    ? skiEntry.id
    : current.indoor
      ? indoorMap.id
      : current.inField
        ? undefined
        : current.active
  return (recent ?? []).filter((id) => id !== open).slice(0, 4)
}

/** The launch map as stored. An unknown value means Explorer; an older Field reads `{ indoor }` the same way. */
export function readDefaultMap(raw: unknown, validMini: (key: string) => boolean): DefaultMap | undefined {
  if (raw && typeof raw === 'object') {
    const value = raw as { mini?: unknown; indoor?: unknown; ski?: unknown }
    if (typeof value.mini === 'string' && validMini(value.mini)) return { mini: value.mini }
    const hill = hills.find((h) => h.id === value.ski)
    if (hill) return { ski: hill.id }
    if (isIndoorMap(value.indoor)) return { indoor: value.indoor }
    return
  }
  return MAP_APPS.find((app) => app.id === raw)?.id
}

export function isIndoorDefault(home: DefaultMap | undefined): home is { indoor: IndoorMapId } {
  return typeof home === 'object' && 'indoor' in home
}

/** The local copy a mini map default names, if the default is one. */
export function miniDefault(home: DefaultMap | undefined) {
  return typeof home === 'object' && 'mini' in home ? home.mini : undefined
}

/** What the campus map remembers: the look, when it is not the simple one, and the labels left off. */
export type CampusChoices = { look?: 'real'; labelsOff?: LabelGroup[] }
/** As stored. An unknown value is the map as it comes. */
export function readCampusChoices(raw: unknown): CampusChoices | undefined {
  if (!raw || typeof raw !== 'object') return
  const { look, labelsOff } = raw as { look?: unknown; labelsOff?: unknown }
  const off = Array.isArray(labelsOff) ? [...new Set(labelsOff.filter(isLabelGroup))] : []
  if (look !== 'real' && !off.length) return
  return { ...(look === 'real' ? { look } : {}), ...(off.length ? { labelsOff: off } : {}) }
}
