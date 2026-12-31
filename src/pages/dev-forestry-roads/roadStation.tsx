import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { StationStore } from './stationStore'
import { nearestStation } from './engine'
import type { RoadStation } from './types'

/**
 * The selected station lives in a `StationStore` (`stationStore.ts`), never in the page's state, so
 * a hover along the road re-renders only what follows the station. The page makes one scope
 * (`createStationScope`) for its own view of the station (the station shown, its section, the
 * readout): `Root` subscribes once and derives that view, and each pane that shows the station
 * renders inside `View`, which re-renders with it while the rest of the page stays put.
 *
 * The design sidebar is memoized (`memoWithLatestHandlers`) and its workspace carries no station;
 * it reads the station here instead:
 *
 * - `useLiveStation` / `StationValue` for what it shows (they re-render with the station), and
 * - `useStationReader` for what a click does (it reads the station then, and re-renders nothing).
 *
 * Without the page's providers (a component test, a mount outside the sidebar) both fall back to
 * the workspace's own `station`, which a test may give (0 without one).
 */
const LiveStation = createContext<number | null>(null)
/** The selected station and its section, for a pane that subscribes in a child of its own (the plan). */
const SelectedSection = createContext<{ station: number; at: RoadStation | undefined } | null>(null)
const StationReader = createContext<(() => number) | null>(null)

export function RoadStationProvider({
  station,
  read,
  children,
}: {
  station: number
  /** Stable; returns the station as of the last commit. */
  read: () => number
  children: ReactNode
}) {
  return (
    <StationReader.Provider value={read}>
      <LiveStation.Provider value={station}>{children}</LiveStation.Provider>
    </StationReader.Provider>
  )
}

/** A workspace as the sidebar parts take it: the page's carries no station; a test's may. */
type StationFallback = object

function ownStation(workspace: StationFallback): number {
  const station = (workspace as { station?: unknown }).station
  return typeof station === 'number' ? station : 0
}

export function useLiveStation(workspace: StationFallback): number {
  return useContext(LiveStation) ?? ownStation(workspace)
}

export function useStationReader(workspace: StationFallback): () => number {
  const read = useContext(StationReader)
  return read ?? (() => ownStation(workspace))
}

/** Renders `children` with the live station, so only this part follows a hover. */
export function StationValue({
  workspace,
  children,
}: {
  workspace: StationFallback
  children: (station: number) => ReactNode
}) {
  return <>{children(useLiveStation(workspace))}</>
}

/**
 * The selected station and its section from the page's station scope, or null outside one. Call it in
 * the small component that shows the station, never at the top of a large pane: a context consumer
 * re-renders whole on each change.
 */
export function useSelectedSection(): { station: number; at: RoadStation | undefined } | null {
  return useContext(SelectedSection)
}

/**
 * The section a pane shows: its own `station` prop when it was given one (a test, a page without the
 * scope), else the page's scope. Like `useSelectedSection`, call it in a small part of the pane.
 */
export function useShownSection(
  own: { station?: number; selectedStation?: RoadStation },
  stations: RoadStation[] | undefined,
): RoadStation | undefined {
  const live = useSelectedSection()
  if (own.station === undefined) return live?.at
  return own.selectedStation ?? nearestStation(stations ?? [], own.station)
}

/** The station asked for, re-rendering the caller on each change. */
export function useStoredStation(store: StationStore): number {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}

/**
 * A page's view of the selected station. `Root` is mounted once round everything that may show the
 * station: it subscribes to the store, derives the view with `view` (memoized on the station and on
 * `view`'s identity, so give it a stable callback), provides it to every `View` below, provides the
 * sidebar's `RoadStationProvider`, and keeps `viewRef` on the committed view for handlers, which
 * read it rather than subscribe. `View` renders its children with the view; only it re-renders when
 * the station moves.
 */
export function createStationScope<V extends { station: number; at: RoadStation | undefined }>(name: string) {
  const Context = createContext<V | null>(null)
  function Root({
    store,
    view,
    viewRef,
    children,
  }: {
    store: StationStore
    view: (selected: number) => V
    viewRef: { current: V | null }
    children: ReactNode
  }) {
    const selected = useStoredStation(store)
    const value = useMemo(() => view(selected), [view, selected])
    useLayoutEffect(() => {
      viewRef.current = value
    }, [value, viewRef])
    // Stable for the sidebar's readers; reads the view committed last (the derived one before the first commit).
    const first = useRef(value)
    const read = useMemo(() => () => (viewRef.current ?? first.current).station, [viewRef])
    const section = useMemo(() => ({ station: value.station, at: value.at }), [value.station, value.at])
    return (
      <Context.Provider value={value}>
        <SelectedSection.Provider value={section}>
          <RoadStationProvider station={value.station} read={read}>
            {children}
          </RoadStationProvider>
        </SelectedSection.Provider>
      </Context.Provider>
    )
  }
  Root.displayName = `${name}.Root`
  function useView(): V {
    const value = useContext(Context)
    if (!value) throw Error(`${name}.View is rendered outside its Root.`)
    return value
  }
  function View({ children }: { children: (view: V) => ReactNode }) {
    return <>{children(useView())}</>
  }
  View.displayName = `${name}.View`
  return { Root, View, useView }
}
