/**
 * The plan's Meta CHM v2 card as atoms (`docs/state-atoms.md`): the imagery years of the view at rest
 * and, on request, the active road's corridor read at full resolution (`canopy/useCanopyHeight.ts`).
 * Evidence only, for the designer's visit: never in the project file. Portable: the files are read
 * through a capability atom, the browser's being `chmFiles.ts` and the bundled dates table
 * (`state/web.ts`).
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { capabilityAtom, refusing } from '@/lib/state/capability'
import {
  chmImageryDates,
  corridorSummary,
  stationBounds,
  type ChmTileDates,
  type CorridorCanopySummary,
} from '@/lib/forestry/canopy/chmView'
import type { CorridorStation } from '@/lib/forestry/canopy/corridor'
import type { CanopyGrid, LonLatBounds } from '@/lib/forestry/canopy/metaChm'

/** Reads Meta CHM v2: every BC tile's imagery dates, and a box at full resolution. */
export interface CanopyReader {
  dates(): Promise<ChmTileDates>
  corridor(box: LonLatBounds): Promise<CanopyGrid>
}

const noReader = refusing('No canopy height reader was given.')

export const canopyReaderAtom = capabilityAtom<CanopyReader>('road-design:canopy-reader', {
  dates: noReader,
  corridor: noReader,
})

export interface CanopyDates {
  from: string
  to: string
  tiles: number
  listed: number
}

export interface CanopyCorridor {
  key: string
  summary: CorridorCanopySummary
  dates: CanopyDates | null
  cellM: number
}

const failureText = (error: unknown) =>
  error instanceof Error ? error.message : 'The canopy height map could not be read from Source Cooperative.'

// --- The view's imagery years -------------------------------------------------------------------

/** The view at rest whose imagery years the card shows, and its key; set only while the layer shows. */
export interface CanopyDatesAsk {
  bounds: LonLatBounds
  key: string
}

export const canopyDatesAskAtom = Atom.make<CanopyDatesAsk | null>(null).pipe(
  Atom.withEquality((a: CanopyDatesAsk | null, b: CanopyDatesAsk | null) => (a?.key ?? null) === (b?.key ?? null)),
  Atom.keepAlive,
  Atom.withLabel('road-design:canopy-dates-ask'),
)

/** The imagery years under the view asked; null before any view, or when the table cannot be read. */
export const canopyDatesAtom = Atom.make((get) => {
  const ask = get(canopyDatesAskAtom)
  if (!ask) return Effect.succeed<CanopyDates | null>(null)
  const reader = get(canopyReaderAtom)
  return Effect.tryPromise(() =>
    reader.dates().then((table): CanopyDates | null => chmImageryDates(ask.bounds, table)),
  ).pipe(Effect.catch(() => Effect.succeed<CanopyDates | null>(null)))
}).pipe(Atom.keepAlive, Atom.withLabel('road-design:canopy-dates'))

// --- The corridor read --------------------------------------------------------------------------

export interface CorridorAsk {
  /** The road's key: a read belongs to the road it was read for. */
  key: string
  stations: readonly CorridorStation[]
}

export type CorridorRead =
  | { status: 'idle' }
  | { status: 'loading'; key: string }
  | { status: 'error'; key: string; message: string }
  | { status: 'done'; corridor: CanopyCorridor }

/** The last corridor read and where it stands. */
export const corridorReadAtom = Atom.make<CorridorRead>({ status: 'idle' }).pipe(
  Atom.keepAlive,
  Atom.withLabel('road-design:canopy-corridor-read'),
)

/**
 * Reads the road's corridor at full resolution with the imagery dates of its box. A newer ask
 * interrupts the read running, and an interrupted read writes nothing more.
 */
export const canopyCorridorAtom = Atom.fn((ask: CorridorAsk, get) => {
  const reader = get(canopyReaderAtom)
  get.registry.set(corridorReadAtom, { status: 'loading', key: ask.key })
  const box = stationBounds(ask.stations.map((s) => s.coordinate))
  return Effect.tryPromise({
    try: () =>
      Promise.all([reader.corridor(box), reader.dates()]).then(
        ([grid, table]): CanopyCorridor => ({
          key: ask.key,
          summary: corridorSummary(ask.stations, grid),
          dates: chmImageryDates(box, table),
          cellM: grid.cellM,
        }),
      ),
    catch: failureText,
  }).pipe(
    Effect.map((corridor) => get.registry.set(corridorReadAtom, { status: 'done', corridor })),
    Effect.catch((message: string) =>
      Effect.sync(() => get.registry.set(corridorReadAtom, { status: 'error', key: ask.key, message })),
    ),
  )
}).pipe(Atom.keepAlive, Atom.withLabel('road-design:canopy-corridor'))
