import {
  validMap,
  offlineMapSummary,
  archivedLayerCount,
  type StoredMap,
  type StoredPresentation,
} from '../projects/archive'
import type { DocumentArchive } from './storyMedia'
import { supportsSnapshot, type MapAppId } from '@/lib/mapApps/catalogue'
import type { ReportTrend, StoryChapter } from '@/lib/mapApps/insights'
import type { Place } from '@/lib/mapApps/places'
import type { Board } from '../tools/schedule'
import type { Hours } from '../tools/stationData'
import { validateView, type View, type Selection } from './area'

export type ToolSnapshot =
  | { kind: 'transit'; stops: Place[]; board: Board; date: string }
  | { kind: 'air'; stations: { place: Place; hours: Hours }[] }
  | { kind: 'parks'; trail: Place; profile: number[]; amenities: Place[] }
  | { kind: 'crime'; trend: ReportTrend }
  | {
      kind: 'projects'
      map?: StoredMap
      presentation?: StoredPresentation
      document?: DocumentArchive
      comparisonBounds?: View['bounds']
      story: Place
      chapters: StoryChapter[]
      weights?: { label: string; value: number }[]
    }

// Store at most 30 UTC calendar days per station. Retain gaps and measured zeroes as-is.
export function recentHours(data: Hours) {
  const last = [...data.keys()].sort().at(-1)
  if (!last) return []
  const first = new Date(Date.parse(last.slice(0, 10)) - 29 * 86400000).toISOString().slice(0, 10)
  return Array.from(data).filter(([key]) => key >= first)
}

export function savedBoard(places: Place[]) {
  const board: Board = new Map()
  const date = places.find((p) => p.facts?.schedule)?.facts?.schedule?.date
  if (!date) return
  for (const { facts } of places) {
    if (facts?.stop && facts.schedule?.date === date) board.set(facts.stop, facts.schedule.rows)
  }
  return { date, board }
}

/** Tools keep only their parsed readings and the records needed to reopen them.
 * Optional basemap tiles still follow the visible viewport and normal transfer limits. */
export function selectTool(view: View, mode: MapAppId, snapshot: ToolSnapshot): Selection {
  const { kind } = snapshot
  if (!supportsSnapshot(mode, kind)) throw Error('Choose a tool on the current map.')
  if (snapshot.kind === 'projects' && snapshot.map?.comparison && snapshot.map.camera && snapshot.comparisonBounds)
    view = { camera: snapshot.map.camera, bounds: snapshot.comparisonBounds }
  validateView(view)
  const selection = (name: string, note: string, places: Place[]): Selection => {
    if (!places.length) throw Error('No records to save.')
    return { ...view, mode: kind, toolName: name.slice(0, 100), places, note }
  }
  switch (snapshot.kind) {
    case 'transit': {
      const { date, board, stops } = snapshot
      const places = stops
        .filter((p) => p.facts?.stop || p.facts?.route)
        .map((p) => {
          const stop = p.facts?.stop
          return stop ? { ...p, facts: { ...p.facts, schedule: { date, rows: board.get(stop) ?? [] } } } : p
        })
      if (!places.some((p) => p.facts?.schedule?.rows.length)) throw Error('No scheduled departures for these stops.')
      return selection(
        'BC Transit · ' + date,
        'All loaded Prince George stops and routes for ' + date + ' (Pacific time). Scheduled times only.',
        places,
      )
    }
    case 'parks': {
      const { trail, profile, amenities } = snapshot
      if (trail.geometry?.type !== 'LineString' || !profile.length) throw Error('Load a trail profile first.')
      return selection('Trail · ' + trail.title, 'Elevation profile and up to 15 nearby amenities.', [
        { ...trail, facts: { ...trail.facts, profile } },
        ...amenities.filter((p) => p.layer === 'Amenities').slice(0, 15),
      ])
    }
    case 'air': {
      const stations = snapshot.stations.filter((s) => s.place.facts?.station && s.hours.size).slice(0, 2)
      return selection(
        'PM2.5 · ' + stations.map((s) => s.place.title).join(' and '),
        'Up to 30 days of hourly observations per station, in UTC.',
        stations.map(({ place, hours }) => ({ ...place, facts: { ...place.facts, hours: recentHours(hours) } })),
      )
    }
    case 'crime': {
      const { category, from, to, dates, values, stride, coverage } = snapshot.trend
      const title = category || 'All categories'
      const period = from + ' – ' + to
      return selection(
        'Reports · ' + title + ' · ' + period,
        'Chart totals for your selection. Incident details and locations stay online.',
        [
          {
            title,
            layer: 'Report trends',
            detail: [period, values.reduce((a, b) => a + b, 0) + ' reports'],
            facts: { trend: { category, from, to, dates, values, stride, ...(coverage ? { coverage } : {}) } },
          },
        ],
      )
    }
    case 'projects': {
      const { story, chapters, map, presentation, document } = snapshot
      if (map && (!validMap(map) || map.chapter >= chapters.length)) throw Error('Load a complete map first.')
      if (!story.project || !(story.facts?.guide || story.facts?.story) || !chapters.length)
        throw Error('Choose a published project.')
      return selection(
        (map ? 'Map · ' : story.facts.story ? 'Story · ' : 'Project · ') + story.title,
        chapters.length +
          (story.facts.story
            ? chapters.length === 1
              ? ' chapter.'
              : ' chapters.'
            : chapters.length === 1
              ? ' section.'
              : ' sections.') +
          (map
            ? ' Includes ' +
              map.title +
              ' · ' +
              archivedLayerCount(map) +
              (archivedLayerCount(map) === 1 ? ' layer.' : ' layers.') +
              ' ' +
              offlineMapSummary(map) +
              ' Layer dates are not checked. Streaming tiles and external links require a connection.'
            : document
              ? ' Includes the chapter text. Maps and external links require a connection.'
              : ' Text only. Maps and linked resources require a connection.'),
        [
          {
            title: story.title,
            layer: story.layer,
            detail: story.detail,
            project: story.project,
            ...(map ? { savedMap: { ...map, camera: map.comparison ? map.camera : view.camera } } : {}),
            ...(presentation ? { savedPresentation: presentation } : {}),
            ...(document ? { savedDocument: document } : {}),
            facts: {
              story: story.facts.story,
              guide:
                story.facts.guide && snapshot.weights?.length
                  ? { ...story.facts.guide, weights: snapshot.weights }
                  : story.facts.guide,
              chapters,
            },
          },
        ],
      )
    }
  }
}
