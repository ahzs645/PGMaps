import * as Effect from 'effect/Effect'
import * as Stream from 'effect/Stream'
import { Atom } from 'effect/reactivity'
import { demTileRange } from '@pgmaps/geo-toolkit/terrain'
import { slopeClass } from '@/lib/forestry/openGround/classes'
import { burn, makeGrid, paint, slopes, type Grid, type Piece } from '@/lib/forestry/openGround/grid'
import { LAYERS, takesGround } from '@/lib/forestry/openGround/layers'
import {
  isShape,
  readArea,
  readAreaAt,
  readLayers,
  readStands,
  type Area,
  type LayerRead,
} from '@/lib/forestry/openGround/read'
import { nearestRoad, ROAD_REACH_M, type NearRoad } from '@/lib/forestry/openGround/road'
import { standOf, type Stand } from '@/lib/forestry/openGround/stands'
import { readRoadsNear, type Box } from '@/lib/forestry/roadAtlas'
import { loadElevationGrid } from '@/lib/forestry/terrain/demLoader'
import { readFailure, readStates, readWithProgress } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'

export type GroundAsk = { area: Area } | { name: string; office?: string } | { at: [number, number] }
export interface GroundRead {
  status: 'idle' | 'reading' | 'done' | 'failed'
  area?: Area
  grid?: Grid
  layers: Record<string, LayerRead>
  /** Each cell's timber class (`TIMBER`), once the inventory is read. */
  timber?: Uint8Array
  /** The stands, and each cell's place among them: 0 for none, then from 1. */
  stands?: { list: Stand[]; of: Uint32Array }
  timberFailed?: boolean
  /** The inventory stopped at its cap, so some stands are missing. */
  timberPart?: boolean
  failed?: string
}
export const NOTHING: GroundRead = { status: 'idle', layers: {} }
/** A person's own file takes the place after the last layer. */
export const OWN_BIT = LAYERS.length
/** Then one place for each layer read from an office's own server (`MOST_LAYERS`). */
export const officeBit = (index: number) => OWN_BIT + 1 + index

export const groundAtom = toolRuntime
  .fn((ask: GroundAsk) =>
    readStates({
      first: { status: 'reading', layers: {} } as GroundRead,
      read: Effect.gen(function* () {
        const { fetch } = yield* Fetch
        return readWithProgress<GroundRead, GroundRead, ReturnType<typeof readFailure>>(async (signal, onProgress) => {
          const area =
            'area' in ask
              ? ask.area
              : 'at' in ask
                ? await readAreaAt(ask.at, fetch, signal)
                : await readArea(ask.name, ask.office, fetch, signal)
          if (!area) throw Error('No BC Timber Sales operating area is mapped there. Use the map view.')
          const grid = makeGrid(area.shapes)
          let now: GroundRead = { status: 'reading', area, grid, layers: {} }
          const say = (more: Partial<GroundRead>) => onProgress((now = { ...now, ...more }))
          say({})
          await Promise.all([
            readLayers(LAYERS, area, fetch, signal, (read) => {
              const bit = LAYERS.findIndex((l) => l.id === read.id)
              if (takesGround(LAYERS[bit]))
                burn(
                  grid,
                  bit,
                  read.features.flatMap(({ geometry }) => (isShape(geometry) ? [geometry] : [])),
                )
              say({ layers: { ...now.layers, [read.id]: read } })
            }),
            readStands(area, fetch, signal).then(
              ({ features, truncated }) => {
                const list: Stand[] = []
                const of = new Uint32Array(grid.inside.length)
                paint(
                  grid,
                  of,
                  features.flatMap(({ geometry, properties }) =>
                    isShape(geometry) ? [{ shape: geometry, value: list.push(standOf(properties)) }] : [],
                  ),
                )
                const timber = Uint8Array.from(of, (place) => (place ? list[place - 1].timber : 0))
                say({ timber, stands: { list, of }, timberPart: truncated })
              },
              () => {
                signal.throwIfAborted()
                say({ timberFailed: true })
              },
            ),
          ])
          return now
        }, readFailure)
      }),
      progress: (state) => state,
      done: (state) => ({ ...state, status: 'done' }) as GroundRead,
      failed: (failed) => ({ status: 'failed', layers: {}, failed }) as GroundRead,
    }).pipe(Stream.withSpan('forestry:open-ground')),
  )
  .pipe(Atom.withLabel('forestry:open-ground'))

export type SlopeRead =
  | { status: 'idle' | 'reading' }
  | { status: 'done'; classes: Uint8Array }
  | { status: 'failed'; failed: string }
/** How steep each cell is, read when somebody asks for the slope view. */
export const slopeAtom = toolRuntime
  .fn(({ grid, area }: { grid: Grid; area: Area }) =>
    readStates({
      first: { status: 'reading' } as SlopeRead,
      read: Effect.succeed(
        readWithProgress<never, Uint8Array, ReturnType<typeof readFailure>>(async (signal) => {
          const { grid: dem } = await loadElevationGrid({ range: demTileRange(area.bounds, 12, 400), signal })
          return Uint8Array.from(
            slopes(grid, (lng, lat) => dem.elevationAt(lng, lat)),
            slopeClass,
          )
        }, readFailure),
      ),
      progress: () => ({ status: 'reading' }) as SlopeRead,
      done: (classes) => ({ status: 'done', classes }) as SlopeRead,
      failed: (failed) => ({ status: 'failed', failed }) as SlopeRead,
    }).pipe(Stream.withSpan('forestry:open-ground-slope')),
  )
  .pipe(Atom.withLabel('forestry:open-ground-slope'))

export type RoadRead =
  | { status: 'idle' | 'reading' }
  | { status: 'done'; road?: NearRoad }
  | { status: 'failed'; failed: string }
/** The nearest mapped road to one open area, read when it is chosen. */
export const roadAtom = toolRuntime
  .fn(({ grid, piece }: { grid: Grid; piece: Piece }) =>
    readStates({
      first: { status: 'reading' } as RoadRead,
      read: Effect.gen(function* () {
        const { fetch } = yield* Fetch
        return readWithProgress<never, NearRoad | undefined, ReturnType<typeof readFailure>>(async (signal) => {
          const [w, s, e, n] = piece.bounds
          const up = ROAD_REACH_M / 110_574
          const along = up / Math.cos((n * Math.PI) / 180)
          const box: Box = [w - along, s - up, e + along, n + up]
          return nearestRoad(grid, piece, await readRoadsNear(box, fetch, signal))
        }, readFailure)
      }),
      progress: () => ({ status: 'reading' }) as RoadRead,
      done: (road) => ({ status: 'done', road }) as RoadRead,
      failed: (failed) => ({ status: 'failed', failed }) as RoadRead,
    }).pipe(Stream.withSpan('forestry:open-ground-road')),
  )
  .pipe(Atom.withLabel('forestry:open-ground-road'))
