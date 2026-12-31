import {
  createViewWindowScheduler,
  type LonLatBounds,
  type ViewWindow,
  type ViewWindowState,
} from '@pgmaps/geo-toolkit/map/view-window'
import {
  FSR_MIN_ZOOM,
  ALL_ROADS_MIN_ZOOM,
  CUTBLOCK_MIN_ZOOM,
  WFS_SOURCES,
  describeBoatLaunch,
  describeCutblock,
  describeDepthContour,
  describeForestRoad,
  describeStand,
  type CardText,
  type LayerAnswer,
} from '@/maps/outdoors/bcLayers'
import { describeCampSite } from '@/maps/outdoors/camping'
import { describeRailway, fetchRailways, RAILWAY_MIN_ZOOM } from '@/maps/outdoors/railways'
import {
  detailLevel,
  ONE_LEVEL,
  loadCampSites,
  loadCoastalLaunches,
  loadDepthContours,
  loadRecLaunches,
  readCutblocks,
  readForestRoads,
  readStands,
  type LayerStatus,
} from '@/maps/outdoors/regionalReads'

type Region = { bounds: LonLatBounds; zoom: number; center?: [number, number] }
type Read = (view: ViewWindow, signal: AbortSignal) => Promise<LayerAnswer<unknown>>
type Source = {
  name: string
  hint: string
  minZoom?: number
  level?: typeof detailLevel
  read: Read
  describe: (props: Record<string, unknown>) => CardText
}

export function regionalSources(year: number) {
  return {
    roads: {
      name: 'Forest roads',
      hint: 'Orange service roads · Permit roads from zoom ' + ALL_ROADS_MIN_ZOOM,
      minZoom: FSR_MIN_ZOOM,
      level: detailLevel,
      read: readForestRoads,
      describe: describeForestRoad,
    },
    cutblocks: {
      name: 'Cutblocks',
      hint: 'Harvest age and area',
      minZoom: CUTBLOCK_MIN_ZOOM,
      level: detailLevel,
      read: readCutblocks(year),
      describe: describeCutblock,
    },
    stands: {
      name: 'Forest visibility',
      hint: 'Estimated sightlines, height and tree cover',
      minZoom: WFS_SOURCES.stands.minZoom,
      read: readStands,
      describe: describeStand,
    },
    rail: {
      name: 'Railways',
      hint: 'Through lines and sidings',
      minZoom: RAILWAY_MIN_ZOOM,
      read: (view, signal) => fetchRailways(view.bounds, signal),
      describe: (p) => {
        const { title, detail, caution } = describeRailway(p)
        return { title, lines: detail ? [detail] : [], caution }
      },
    },
    camps: {
      name: 'Campsites and recreation sites',
      hint: 'Campsite counts, closure notices and facilities',
      read: (_, signal) => loadCampSites(signal),
      describe: describeCampSite,
    },
    rec: {
      name: 'Recreation boat launches',
      hint: 'Recreation sites and launch surfaces',
      read: (_, signal) => loadRecLaunches(signal),
      describe: describeBoatLaunch,
    },
    coast: {
      name: 'Coastal boat launches',
      hint: 'Historical coastal atlas',
      read: (_, signal) => loadCoastalLaunches(signal),
      describe: describeBoatLaunch,
    },
    depths: {
      name: 'Lake depth contours',
      hint: 'Limited survey coverage · Not for navigation',
      read: (_, signal) => loadDepthContours(signal),
      describe: describeDepthContour,
    },
  } satisfies Record<string, Source>
}

export type RegionalId = keyof ReturnType<typeof regionalSources>
export type RegionalSources = Record<RegionalId, Source>
export const regionalIds = (sources: RegionalSources) => Object.keys(sources) as RegionalId[]

/** Subscribe the active layers only. The latest camera is available when a
 * layer first opens, even if the map has been stationary the whole time. */
export function regionalCamera() {
  let last: Region | undefined
  const listeners = new Set<(region: Region, moving: boolean) => void>()
  return {
    update({ bounds, zoom, center }: Region, moving: boolean) {
      last = { bounds, zoom, center }
      for (const listener of listeners) listener(last, moving)
    },
    settled(onChange: (center: [number, number], zoom: number) => void) {
      const handle = ({ center, zoom }: Region, moving: boolean) => {
        if (!moving && center) onChange(center, zoom)
      }
      listeners.add(handle)
      if (last) handle(last, false)
      return () => {
        listeners.delete(handle)
      }
    },
    follow(source: Source, onChange: (state: ViewWindowState) => void) {
      const scheduler = createViewWindowScheduler({
        minZoom: source.minZoom,
        level: source.level ?? ONE_LEVEL,
        onChange,
      })
      const handle = ({ bounds, zoom }: Region, moving: boolean) =>
        moving ? scheduler.move(bounds, zoom) : scheduler.settle(bounds, zoom)
      listeners.add(handle)
      if (last) scheduler.settle(last.bounds, last.zoom, 0)
      return () => {
        listeners.delete(handle)
        scheduler.dispose()
      }
    },
  }
}

// The province-wide WFS layers take no bounding box. Give each one a
// constant request key so panning never re-reads the entire province.
const bc: LonLatBounds = [-140, 48, -114, 61]
export const wholeProvince: ViewWindowState = {
  window: { view: bc, bounds: bc, key: 'province', level: 0 },
  moving: false,
  paused: false,
}

export function regionalStatus(state: LayerStatus, source: Source) {
  switch (state.state) {
    case 'off':
      return source.hint
    case 'loading':
      return 'Loading…'
    case 'zoom-in':
      return 'Zoom in to level ' + source.minZoom
    case 'error':
      return 'Update failed · ' + state.message + ' · Switch off and on to retry'
    case 'ready':
      return (
        state.count.toLocaleString() +
        ' features' +
        (state.truncated ? ' · Partial results, zoom in' : ' · Tap for details')
      )
  }
}
