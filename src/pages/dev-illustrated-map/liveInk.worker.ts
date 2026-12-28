/**
 * Makes the live illustrated map's growing marks off the page's thread: hatch strokes, and trees and
 * mountains, a tile at a time. Each worker reads the atlas itself (the browser's cached copy) and
 * keeps the areas of the last few choices.
 */
import {
  growingHatchTile,
  inkRegion,
  prepareInkAreas,
  type GrowingTileId,
  type HatchEdge,
  type InkRegion,
  type LngLatRings,
  type OrganicHatchRecipe,
  type PreparedInkAreas,
} from '@pgmaps/geo-toolkit/patterns'
import { fetchJson } from '@/lib/fetchJson'
import { RecentCache } from '@/lib/recentCache'
import {
  atlasHatchAreas,
  filterPolygons,
  LIVE_ATLAS_URL,
  unpackPolygons,
  type LiveAtlasFile,
  type LivePolygons,
} from '@/lib/illustratedMap/liveAtlas'
import {
  lightAt,
  liveStampTile,
  PeakIndex,
  type LiveCover,
  type LiveStampOptions,
} from '@/lib/illustratedMap/liveGrowth'
import { peakLevels } from '@/lib/illustratedMap/liveDensity'
import type { LandFilter } from '@/lib/illustratedMap/geographic'

export interface LiveInkSettings {
  /** Same key, same ground: the coverage and land choices. */
  areasKey: string
  land: LandFilter
  /** `atlas` cuts the hatch to the coastal region, with `extra` polygons joined to it; null hatches all land. */
  coverage: { atlas: boolean; extra: LngLatRings[] } | null
}
export type LiveInkJob =
  | {
      type: 'hatch'
      id: number
      tile: GrowingTileId
      settings: LiveInkSettings
      recipe: OrganicHatchRecipe
      edge: HatchEdge
      relief: boolean
    }
  | {
      type: 'stamps'
      id: number
      tile: GrowingTileId
      settings: LiveInkSettings
      options: LiveStampOptions
      /** The mountains' dial (`liveDensity.ts`). */
      mountainDensity: number
    }
export type LiveInkMessage = { type: 'start'; cover: LiveCover } | LiveInkJob
export type LiveInkReply = { id: number; data?: ArrayBuffer; count?: number; error?: string }

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<LiveInkMessage>) => void) | null
  postMessage(message: LiveInkReply, transfer?: Transferable[]): void
}

interface Ground {
  bc: LivePolygons
  coastal: LivePolygons
  peaks: LiveAtlasFile['peaks']
}
let ground: Promise<Ground> | null = null
const readGround = () =>
  (ground ??= fetchJson<LiveAtlasFile>(LIVE_ATLAS_URL)
    .then((file) => ({
      bc: unpackPolygons(file.bcLand, file.unit),
      coastal: unpackPolygons(file.coastal, file.unit),
      peaks: file.peaks,
    }))
    .catch((error: unknown) => {
      ground = null
      throw error
    }))

let cover: LiveCover | null = null
const lands = new RecentCache<string, { polygons: LivePolygons; region: InkRegion }>(3)
const areas = new RecentCache<string, PreparedInkAreas>(3)
const mountains = new RecentCache<number, PeakIndex>(3)
function mountainsAt({ peaks }: Ground, density: number): PeakIndex {
  let index = mountains.get(density)
  if (!index) mountains.set(density, (index = new PeakIndex(peaks, peakLevels(peaks, density))))
  return index
}

function landFor({ bc }: Ground, filter: LandFilter) {
  const key = JSON.stringify(filter)
  let land = lands.get(key)
  if (!land) {
    const polygons = filterPolygons(bc, filter)
    lands.set(key, (land = { polygons, region: inkRegion(polygons.flat()) }))
  }
  return land
}
function areasFor(from: Ground, settings: LiveInkSettings): PreparedInkAreas {
  let prepared = areas.get(settings.areasKey)
  if (!prepared) {
    const { coverage } = settings
    const { polygons, region } = landFor(from, settings.land)
    const regions = coverage ? [...(coverage.atlas ? [from.coastal.flat()] : []), ...coverage.extra] : null
    prepared = regions
      ? { land: region, coverage: prepareInkAreas(atlasHatchAreas([], regions)).coverage }
      : prepareInkAreas(atlasHatchAreas(polygons, null))
    areas.set(settings.areasKey, prepared)
  }
  return prepared
}

const queue: LiveInkJob[] = []
let pumping = false
async function pump() {
  pumping = true
  for (let job = queue.shift(); job; job = queue.shift()) {
    try {
      const from = await readGround()
      const light = cover
      const made =
        job.type === 'hatch'
          ? growingHatchTile(areasFor(from, job.settings), job.recipe, job.tile, {
              edge: job.edge,
              // Heavier on slopes turned from the light; level ground stays as the recipe says.
              ...(job.relief && light ? { shade: (x: number, y: number) => 1 - lightAt(light, x, y) } : {}),
            })
          : light
            ? liveStampTile(
                {
                  land: landFor(from, job.settings.land).region,
                  cover: light,
                  peaks: mountainsAt(from, job.mountainDensity),
                },
                job.tile,
                job.options,
              )
            : null
      if (made) scope.postMessage({ id: job.id, data: made.data, count: made.count }, [made.data])
      else scope.postMessage({ id: job.id })
    } catch (error) {
      scope.postMessage({ id: job.id, error: error instanceof Error ? error.message : String(error) })
    }
  }
  pumping = false
}

scope.onmessage = ({ data }) => {
  if (data.type === 'start') cover = data.cover
  else {
    queue.push(data)
    if (!pumping) void pump()
  }
}
