/**
 * The air monitors as atoms (`docs/state-atoms.md`, **Async reads**). Each page reads the variant it
 * shows (`monitorReadAtom(aqmapCompatible)`): the read starts when a page first reads it, is kept
 * for the registry's life, and is aborted when the page goes. Portable: the rows are read by the
 * reader in `monitorReaderAtom`, which the browser's bindings (`state/web.ts`) give, since the
 * files include gzipped CSVs that only the browser's reader decodes; turning them into monitors is
 * `monitorsFromRows`, unchanged.
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { monitorsFromRows, type RawMonitor } from '../monitorRows'
import type { AirMonitor } from '../types'

/** Reads the monitors' rows: the aq map's live shapes first (`aqmapCompatible`), else the static files. */
export interface MonitorReader {
  readonly rows: (aqmapCompatible: boolean, signal: AbortSignal) => Promise<RawMonitor[]>
}

export class MonitorReadFailure extends Data.TaggedError('MonitorReadFailure')<{ readonly message: string }> {}

const noReader: MonitorReader = {
  rows: () => Promise.reject(Error('No monitor reader was given: mount the page in ToolState with its bindings.')),
}

export const monitorReaderAtom = Atom.make<MonitorReader>(noReader).pipe(
  Atom.keepAlive,
  Atom.withLabel('airquality:monitor-reader'),
)

/** The monitors the last read of each variant that finished found. */
export const keptMonitorsAtom = Atom.family((aqmapCompatible: boolean) =>
  Atom.make<AirMonitor[]>([]).pipe(
    Atom.keepAlive,
    Atom.withLabel(`airquality:kept-monitors${aqmapCompatible ? ':aqmap' : ''}`),
  ),
)

/** The read of one variant: the monitors sorted by name, or why they could not be read. */
export const monitorReadAtom = Atom.family((aqmapCompatible: boolean) =>
  Atom.make((get) => {
    const reader = get(monitorReaderAtom)
    return Effect.tryPromise({
      try: (signal) => reader.rows(aqmapCompatible, signal),
      catch: (e) =>
        new MonitorReadFailure({
          message: (e instanceof Error ? e.message : String(e)) || 'Unable to load monitor data',
        }),
    }).pipe(
      Effect.map((rows) => {
        const monitors = monitorsFromRows(rows, aqmapCompatible)
        get.set(keptMonitorsAtom(aqmapCompatible), monitors)
        return monitors
      }),
    )
  }).pipe(Atom.keepAlive, Atom.withLabel(`airquality:monitor-read${aqmapCompatible ? ':aqmap' : ''}`)),
)
