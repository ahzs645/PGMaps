/**
 * The D-lines' support layouts as atoms (`docs/state-atoms.md`): the support search and saved-layout
 * check each D-line runs (`useCableLayout.ts`), the re-check of a layout edited by hand
 * (`editStore.ts`) and the row picked to locate on the chart and plan. Portable: the cable-layout
 * client is a capability atom, the browser's being `cableLayoutClient.ts`, the one place the WASM
 * loads (through its worker), given by `state/web.ts`.
 *
 * - A search or check is a function atom per D-line: a newer one interrupts the older, which aborts
 *   its signal and so terminates its worker, and Cancel does the same.
 * - An edit's re-check waits `EDIT_CHECK_DELAY_MS` after the last change; a newer edit interrupts
 *   both the wait and a check still running, so only the latest edit's result is kept as current. The
 *   last finished result stays drawn while the next runs.
 *
 * Every command takes the designer's registry (`useCableLayoutStore`), never a module-level one.
 */
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import { Atom, type AtomRegistry } from 'effect/reactivity'
import type { CableLayoutInput, CableLayoutResult, LayoutToAnalyse } from '../cableLayout/cableLayout'
import { EDIT_CHECK_DELAY_MS } from '../cableLayout/layoutEdit'

export interface CableLayoutCallOptions {
  signal?: AbortSignal
  /** Share of spans checked (0–1) and how many there are. */
  onProgress?: (done: number, spans: number) => void
}

/** Runs the cable-layout worker: one fresh worker a call, terminated when it settles or its signal aborts. */
export interface CableLayoutClient {
  search(input: CableLayoutInput, options: CableLayoutCallOptions): Promise<CableLayoutResult>
  analyze(input: CableLayoutInput, layout: LayoutToAnalyse, options: CableLayoutCallOptions): Promise<CableLayoutResult>
}

/**
 * What a cable component outside the designer's registry gets: atom-react's default registry has no
 * worker, so its search or check says where the component is rather than failing on a worker.
 */
export const OUTSIDE_DESIGNER =
  'This cable component is rendered outside the road designer’s ToolState, so it has no cable-layout worker: ' +
  'render it inside the designer’s page, or give `cableLayoutClientAtom` in a test registry.'

const noClient = () => Promise.reject(Error(OUTSIDE_DESIGNER))

export const cableLayoutClientAtom = Atom.make<CableLayoutClient>({ search: noClient, analyze: noClient }).pipe(
  Atom.keepAlive,
  Atom.withLabel('road-design:cable-layout-client'),
)

const message = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback)

// --- The support search and saved-layout check ---------------------------------------------------

export interface CableLayoutEntry {
  key: string
  kind: 'search' | 'check'
  status: 'running' | 'done' | 'error'
  /** Share of spans checked. */
  progress: number
  spans: number
  result?: CableLayoutResult
  error?: string
}

/** Each D-line's search or check, by cable id. */
export const layoutEntriesAtom = Atom.make<ReadonlyMap<string, CableLayoutEntry>>(new Map()).pipe(
  Atom.keepAlive,
  Atom.withLabel('road-design:cable-layout-entries'),
)

/** One D-line's entry; re-renders a reader only when it changes. */
export const layoutEntryAtom = Atom.family((cableId: string) =>
  Atom.make((get): CableLayoutEntry | undefined => get(layoutEntriesAtom).get(cableId)).pipe(
    Atom.withLabel(`road-design:cable-layout-entry:${cableId}`),
  ),
)

const withEntry = (
  map: ReadonlyMap<string, CableLayoutEntry>,
  cableId: string,
  entry: CableLayoutEntry | undefined,
): ReadonlyMap<string, CableLayoutEntry> => {
  const next = new Map(map)
  if (entry) next.set(cableId, entry)
  else next.delete(cableId)
  return next
}

export type LayoutAsk =
  | { kind: 'search'; key: string; input: CableLayoutInput; onDone?: (result: CableLayoutResult) => void }
  | { kind: 'check'; key: string; input: CableLayoutInput; layout: LayoutToAnalyse }

/**
 * A D-line's search or check. Writing a new ask interrupts the one running; the entry it wrote is
 * replaced by the new one's, and an interrupted run removes only its own entry.
 */
export const layoutRunAtom = Atom.family((cableId: string) =>
  Atom.fn((ask: LayoutAsk, get) => {
    const client = get(cableLayoutClientAtom)
    const { key, kind } = ask
    const mine: CableLayoutEntry = { key, kind, status: 'running', progress: 0, spans: 0 }
    get.registry.update(layoutEntriesAtom, (map) => withEntry(map, cableId, mine))
    let current = mine
    const isMine = () => get.registry.get(layoutEntriesAtom).get(cableId) === current
    return Effect.tryPromise({
      try: (signal) => {
        const onProgress = (done: number, spans: number) => {
          if (signal.aborted || !isMine()) return
          current = { ...mine, progress: done, spans }
          get.registry.update(layoutEntriesAtom, (map) => withEntry(map, cableId, current))
        }
        return ask.kind === 'search'
          ? client.search(ask.input, { signal, onProgress })
          : client.analyze(ask.input, ask.layout, { signal })
      },
      catch: (error) => message(error, 'The support search failed.'),
    }).pipe(
      Effect.map((result) => {
        if (!isMine()) return result
        current = { key, kind, status: 'done', progress: 1, spans: result.spansTotal, result }
        get.registry.update(layoutEntriesAtom, (map) => withEntry(map, cableId, current))
        if (ask.kind === 'search') ask.onDone?.(result)
        return result
      }),
      Effect.catch((error: string) =>
        Effect.sync(() => {
          if (!isMine()) return null
          current = { key, kind, status: 'error', progress: 0, spans: 0, error }
          get.registry.update(layoutEntriesAtom, (map) => withEntry(map, cableId, current))
          return null
        }),
      ),
      Effect.onInterrupt(() =>
        Effect.sync(() => {
          if (isMine()) get.registry.update(layoutEntriesAtom, (map) => withEntry(map, cableId, undefined))
        }),
      ),
    )
  }).pipe(Atom.keepAlive, Atom.withLabel(`road-design:cable-layout-run:${cableId}`)),
)

/** Cancels the D-line's search or check while it runs, and forgets it. */
export function cancelLayout(registry: AtomRegistry.AtomRegistry, cableId: string) {
  if (registry.get(layoutEntriesAtom).get(cableId)?.status !== 'running') return
  registry.update(layoutEntriesAtom, (map) => withEntry(map, cableId, undefined))
  registry.set(layoutRunAtom(cableId), Atom.Interrupt)
}

// --- The edited layout's check -------------------------------------------------------------------

export interface EditCheckEntry {
  /** `layoutKey` of the D-line the check was made for. */
  lineKey: string
  /** `editCheckKey` of the edit it checked. */
  checkKey: string
  status: 'pending' | 'running' | 'done' | 'error'
  result?: CableLayoutResult
  /** The latest finished result on this D-line, kept to draw while a newer check runs. */
  last?: { lineKey: string; checkKey: string; result: CableLayoutResult }
  error?: string
}

/** Each D-line's edit check, by cable id. */
export const editChecksAtom = Atom.make<ReadonlyMap<string, EditCheckEntry>>(new Map()).pipe(
  Atom.keepAlive,
  Atom.withLabel('road-design:cable-edit-checks'),
)

export const editCheckAtom = Atom.family((cableId: string) =>
  Atom.make((get): EditCheckEntry | undefined => get(editChecksAtom).get(cableId)).pipe(
    Atom.withLabel(`road-design:cable-edit-check:${cableId}`),
  ),
)

const withCheck = (
  map: ReadonlyMap<string, EditCheckEntry>,
  cableId: string,
  entry: EditCheckEntry | undefined,
): ReadonlyMap<string, EditCheckEntry> => {
  const next = new Map(map)
  if (entry) next.set(cableId, entry)
  else next.delete(cableId)
  return next
}

/** The result kept to draw while a newer check runs: the entry's own, else what it kept. */
const lastOf = (entry: EditCheckEntry | undefined) =>
  entry?.result ? { lineKey: entry.lineKey, checkKey: entry.checkKey, result: entry.result } : entry?.last

interface EditCheckAsk {
  lineKey: string
  checkKey: string
  input: CableLayoutInput
  layout: LayoutToAnalyse
  delayMs: number
}

/**
 * The D-line's edit check: pending for `delayMs`, then running in the worker. A newer ask interrupts
 * the wait or the running check (its signal aborts and its worker is terminated).
 */
export const editCheckRunAtom = Atom.family((cableId: string) =>
  Atom.fn((ask: EditCheckAsk, get) => {
    const client = get(cableLayoutClientAtom)
    const { lineKey, checkKey } = ask
    const last = lastOf(get.registry.get(editChecksAtom).get(cableId))
    const write = (entry: EditCheckEntry) =>
      get.registry.update(editChecksAtom, (map) => withCheck(map, cableId, entry))
    write({ lineKey, checkKey, status: 'pending', last })
    return Effect.sleep(Duration.millis(ask.delayMs)).pipe(
      Effect.andThen(Effect.sync(() => write({ lineKey, checkKey, status: 'running', last }))),
      Effect.andThen(
        Effect.tryPromise({
          try: (signal) => client.analyze(ask.input, ask.layout, { signal }),
          catch: (error): string => message(error, 'The layout check failed.'),
        }),
      ),
      Effect.map((result) => {
        write({ lineKey, checkKey, status: 'done', result, last: { lineKey, checkKey, result } })
        return result
      }),
      Effect.catch((error: string) =>
        Effect.sync(() => {
          write({ lineKey, checkKey, status: 'error', last, error })
          return null
        }),
      ),
    )
  }).pipe(Atom.keepAlive, Atom.withLabel(`road-design:cable-edit-check-run:${cableId}`)),
)

/** True when the check for this edit is already pending, running or finished. */
export function editCheckIsCurrent(
  registry: AtomRegistry.AtomRegistry,
  cableId: string,
  lineKey: string,
  checkKey: string,
) {
  const entry = registry.get(editChecksAtom).get(cableId)
  return Boolean(entry && entry.lineKey === lineKey && entry.checkKey === checkKey)
}

/**
 * Checks the edited layout after `delayMs`, cancelling any check pending or running for an earlier
 * edit of the same D-line. Calling it again for the same edit does nothing.
 */
export function scheduleEditCheck(
  registry: AtomRegistry.AtomRegistry,
  cableId: string,
  lineKey: string,
  checkKey: string,
  input: CableLayoutInput,
  layout: LayoutToAnalyse,
  delayMs = EDIT_CHECK_DELAY_MS,
) {
  if (editCheckIsCurrent(registry, cableId, lineKey, checkKey)) return
  registry.set(editCheckRunAtom(cableId), { lineKey, checkKey, input, layout, delayMs })
}

/** Records why the edit cannot be checked (it is not sent to the worker). */
export function setEditCheckError(
  registry: AtomRegistry.AtomRegistry,
  cableId: string,
  lineKey: string,
  checkKey: string,
  error: string,
) {
  const entry = registry.get(editChecksAtom).get(cableId)
  if (entry?.lineKey === lineKey && entry.checkKey === checkKey && entry.error === error) return
  registry.set(editCheckRunAtom(cableId), Atom.Interrupt)
  registry.update(editChecksAtom, (map) =>
    withCheck(map, cableId, { lineKey, checkKey, status: 'error', error, last: lastOf(entry) }),
  )
}

/** Drops the D-line's edit check (the edit was discarded). */
export function clearEditCheck(registry: AtomRegistry.AtomRegistry, cableId: string) {
  // An entry is written as a check starts, so a D-line without one has nothing pending or running.
  if (!registry.get(editChecksAtom).has(cableId)) return
  registry.set(editCheckRunAtom(cableId), Atom.Interrupt)
  registry.update(editChecksAtom, (map) => withCheck(map, cableId, undefined))
  const focus = registry.get(layoutFocusAtom)
  if (focus?.cableId === cableId) registry.set(layoutFocusAtom, null)
}

// --- Locating a row -------------------------------------------------------------------------------

export interface LayoutFocusRequest {
  cableId: string
  /** A `compareLayouts` / `layoutLimitRows` row id, or `span:<index>`. */
  rowId: string
  /** Chart distance to move the D-line cursor (and so the plan cursor) to, if any. */
  x: number | null
  seq: number
}

/** The row located now, read by the sidebar, the chart and the page that moves the cursors. */
export const layoutFocusAtom = Atom.make<LayoutFocusRequest | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('road-design:cable-layout-focus'),
)

/** The last focus request's number, so a row picked again after a clear is a new request. */
const focusSeqAtom = Atom.make(0).pipe(Atom.keepAlive, Atom.withLabel('road-design:cable-layout-focus-seq'))

/** Locates a row on the chart and plan; picking the same row again clears it. */
export function focusLayoutRow(registry: AtomRegistry.AtomRegistry, cableId: string, rowId: string, x: number | null) {
  const focus = registry.get(layoutFocusAtom)
  if (focus?.cableId === cableId && focus.rowId === rowId) return registry.set(layoutFocusAtom, null)
  const seq = registry.get(focusSeqAtom) + 1
  registry.set(focusSeqAtom, seq)
  registry.set(layoutFocusAtom, { cableId, rowId, x, seq })
}

export function clearLayoutFocus(registry: AtomRegistry.AtomRegistry) {
  if (registry.get(layoutFocusAtom)) registry.set(layoutFocusAtom, null)
}
