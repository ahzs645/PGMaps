import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { MapRef } from '@/components/ui/map'
import {
  appendPath,
  DEFAULT_VERTEX_BUDGET,
  deleteVertex,
  editKeepingOutAndBack,
  insertVertex,
  moveVertex,
  nearestSegment,
  outAndBack,
  outAndBackTurnaround,
  outboundOf,
  reverseLine,
  simplifyToBudget,
  validateRoute,
} from '@/lib/routeTools/edit'
import type { ElevationBackend } from '@/lib/routeTools/elevation'
import { planFlyAlong } from '@/lib/routeTools/flyAlong'
import { lineMetres, metresPerPixel, type LngLat } from '@/lib/routeTools/geometry'
import {
  canRedo,
  canUndo,
  recordStep,
  redoStep,
  startHistory,
  undoStep,
  type RouteHistory,
} from '@/lib/routeTools/history'
import type { RouteActivity } from '@/lib/routeTools/profile'
import {
  buildSnapNetwork,
  networkCoverage,
  planLeg,
  SNAP_TOLERANCE_PX,
  snapToNetwork,
  type NetworkLine,
  type SnapNetwork,
} from '@/lib/routeTools/snapping'
import { playFlyAlong } from '@/lib/routeTools/web/flyAlongDriver'
import type { RouteEditLayersProps } from './RouteEditLayers'
import type { RouteToolsPanelProps } from './RouteToolsPanel'
import { useRouteCursorStore, useRouteProfile } from './useRouteProfile'

export interface EditedRoute {
  id: string
  name: string
  coordinates: readonly LngLat[]
}

/** Lines a route may snap to, each group named for the sentence that says what snapping reaches. */
export interface SnapSource {
  /** Plural noun for the count, e.g. "forest road sections". */
  noun: string
  lines: readonly NetworkLine[]
}

export interface RouteEditorOptions {
  route: EditedRoute | null
  /** Writes a route's new vertices into the page's own document (rounded and checked by `tidy`). */
  onChange: (id: string, coordinates: LngLat[]) => void
  mapRef: RefObject<MapRef | null>
  /** What snapping reaches, memoised (the network is rebuilt when it changes); leave the edited route out. */
  snapSources: readonly SnapSource[]
  /** Rounds a vertex for storage (the outdoors plan keeps 5 decimals). */
  round?: (point: LngLat) => LngLat
  budget?: number
  color: string
  layerOrder: number
}

const sameLine = (a: readonly LngLat[], b: readonly LngLat[]) =>
  a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1])

/** The snap tolerance in metres at the map's current zoom and the point's latitude. */
function toleranceAt(map: MapRef | null, point: LngLat): number {
  return map ? metresPerPixel(point[1], map.getZoom()) * SNAP_TOLERANCE_PX : 0
}

/**
 * A route's tools on a web map: its profile and time, vertex editing with undo and out and back,
 * snapping to the lines a page shows, and the fly-along. The page draws `layers` inside its map,
 * `panel` in its sidebar, and sends map clicks to `onMapClick` (and a new route's draft clicks to
 * `draftPoint`). All arithmetic is `src/lib/routeTools` (`docs/route-tools.md`).
 */
export function useRouteEditor(options: RouteEditorOptions) {
  const { route, onChange, mapRef, snapSources, color, layerOrder } = options
  const budget = options.budget ?? DEFAULT_VERTEX_BUDGET
  const round = options.round
  const [activity, setActivity] = useState<RouteActivity>('hike')
  const [backend, setBackend] = useState<Exclude<ElevationBackend, 'grid'>>('dem-tiles')
  const [editing, setEditing] = useState(false)
  const [extending, setExtending] = useState(false)
  const [snap, setSnap] = useState(true)
  const [selectedVertex, setSelectedVertex] = useState<number | null>(null)
  const [history, setHistory] = useState<{ id: string; history: RouteHistory<LngLat[]> } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [flying, setFlying] = useState(false)
  const stopFlight = useRef<(() => void) | null>(null)
  const cursor = useRouteCursorStore()

  const routeId = route?.id ?? null
  const coordinates = useMemo(() => (route?.coordinates ?? []) as LngLat[], [route?.coordinates])

  // A new route closes the editor and its history; the flight stops.
  const [shownId, setShownId] = useState(routeId)
  if (shownId !== routeId) {
    setShownId(routeId)
    setEditing(false)
    setExtending(false)
    setSelectedVertex(null)
    setNotice(null)
  }
  useEffect(() => () => stopFlight.current?.(), [routeId])

  const tidy = useCallback(
    (line: readonly LngLat[]): LngLat[] => {
      const rounded: LngLat[] = []
      for (const point of line) {
        const next = round ? round(point) : point
        const last = rounded[rounded.length - 1]
        if (!last || last[0] !== next[0] || last[1] !== next[1]) rounded.push(next)
      }
      if (rounded.length <= budget) return rounded
      setNotice(`The route had ${rounded.length} points, so it was simplified to the ${budget} a route can hold.`)
      return simplifyToBudget(rounded, budget)
    },
    [budget, round],
  )

  /** Records an edit: one undo step, written into the page's document. */
  const commit = useCallback(
    (next: readonly LngLat[]) => {
      if (!routeId) return
      const line = tidy(next)
      if (line.length < 2 || sameLine(line, coordinates)) return
      setHistory((current) => {
        const base =
          current?.id === routeId && sameLine(current.history.present, coordinates)
            ? current.history
            : startHistory(coordinates)
        return { id: routeId, history: recordStep(base, line) }
      })
      onChange(routeId, line)
    },
    [coordinates, onChange, routeId, tidy],
  )

  const own = history?.id === routeId && sameLine(history.history.present, coordinates) ? history.history : null
  const step = (direction: 'undo' | 'redo') => {
    if (!own || !routeId) return
    const next = direction === 'undo' ? undoStep(own) : redoStep(own)
    setHistory({ id: routeId, history: next })
    setSelectedVertex(null)
    onChange(routeId, next.present)
  }

  // --- Snapping --------------------------------------------------------------------------------
  const { network, snapError } = useMemo((): { network: SnapNetwork | null; snapError: string | null } => {
    const lines = snapSources.flatMap((s) => s.lines)
    if (!snap || !lines.length) return { network: null, snapError: null }
    try {
      return { network: buildSnapNetwork(lines), snapError: null }
    } catch (error) {
      return { network: null, snapError: error instanceof Error ? error.message : 'These lines could not be joined.' }
    }
  }, [snap, snapSources])
  const snapReach = snapError
    ? `nothing here (${snapError.replace(/\.$/, '').toLowerCase()})`
    : snapSources.some((s) => s.lines.length)
      ? snapSources
          .filter((s) => s.lines.length)
          .map((s) => `${s.lines.length.toLocaleString()} ${s.noun}`)
          .join(' and ')
      : 'no lines yet: turn on Forest roads and zoom in, or draw another route to join'

  const turnaround = outAndBackTurnaround(coordinates)
  const isOutAndBack = turnaround != null
  const editable = useMemo(() => outboundOf(coordinates), [coordinates])
  const coverage = useMemo(() => (network ? networkCoverage(network, coordinates) : null), [network, coordinates])
  // A route drawn wholly by hand is not marked stretch by stretch unless it is being edited.
  const showCoverage = !!coverage && (editing || coverage.onMetres > 0)
  const straight = useMemo(
    () => (showCoverage ? (coverage?.segments.filter((s) => !s.onNetwork).map((s) => [s.from, s.to]) ?? []) : []),
    [coverage, showCoverage],
  )

  const read = useRouteProfile(route ? coordinates : null, backend, routeId ?? '')

  /** A click on the map while editing: a point on the line, or (extending) the next stretch. */
  const onMapClick = useCallback(
    (point: LngLat) => {
      if (!editing || coordinates.length < 2) return
      const tolerance = toleranceAt(mapRef.current, point)
      const near = nearestSegment(editable, point)
      if (near && near.metres <= tolerance) {
        commit(editKeepingOutAndBack(coordinates, (out) => insertVertex(out, near.insertAt, near.point)))
        setSelectedVertex(near.insertAt)
        return
      }
      if (extending) {
        commit(
          editKeepingOutAndBack(coordinates, (out) => {
            const leg = planLeg(network, out[out.length - 1], point, tolerance)
            return appendPath(out, leg.path)
          }),
        )
        return
      }
      setSelectedVertex(null)
    },
    [commit, coordinates, editable, editing, extending, mapRef, network],
  )

  /** Where a new route's next click goes: along mapped lines from the last point when snapping, else the point itself. */
  const draftPoint = useCallback(
    (draft: readonly LngLat[], point: LngLat): LngLat[] => {
      const tolerance = toleranceAt(mapRef.current, point)
      if (!network) return [...draft, point]
      if (!draft.length) {
        const hit = snapToNetwork(network, point, tolerance)
        return [hit ? hit.point : point]
      }
      return appendPath(draft, planLeg(network, draft[draft.length - 1], point, tolerance).path)
    },
    [mapRef, network],
  )

  const moveEditable = useCallback(
    (index: number, point: LngLat) => {
      const hit = network ? snapToNetwork(network, point, toleranceAt(mapRef.current, point)) : null
      commit(editKeepingOutAndBack(coordinates, (out) => moveVertex(out, index, hit ? hit.point : point)))
    },
    [commit, coordinates, mapRef, network],
  )

  const deleteSelected = useCallback(() => {
    if (selectedVertex == null) return
    commit(editKeepingOutAndBack(coordinates, (out) => deleteVertex(out, selectedVertex)))
    setSelectedVertex(null)
  }, [commit, coordinates, selectedVertex])

  // Delete or Backspace removes the chosen point, unless a field has the keys.
  useEffect(() => {
    if (!editing || selectedVertex == null) return
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        deleteSelected()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deleteSelected, editing, selectedVertex])

  const fly = useCallback(() => {
    if (stopFlight.current) {
      stopFlight.current()
      return
    }
    const map = mapRef.current
    if (!map || coordinates.length < 2) return
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const plan = planFlyAlong(coordinates, {
      reducedMotion,
      elevations: read.profile ? { distances: read.profile.distances, elevations: read.profile.elevations } : undefined,
    })
    setFlying(!plan.static)
    stopFlight.current = playFlyAlong(map, plan, {
      onFrame: (frame) => cursor.set(frame.fraction),
      onEnd: () => {
        stopFlight.current = null
        setFlying(false)
        cursor.set(null)
      },
    })
  }, [coordinates, cursor, mapRef, read.profile])

  const problems = route ? validateRoute(coordinates, { budget }) : []
  const panel: RouteToolsPanelProps | null = route
    ? {
        name: route.name,
        lengthMetres: lineMetres(coordinates),
        read,
        activity,
        onActivity: setActivity,
        backend,
        onBackend: setBackend,
        cursor,
        color,
        editing,
        onToggleEditing: () => {
          setEditing((on) => !on)
          setExtending(false)
          setSelectedVertex(null)
        },
        extending,
        onToggleExtending: () => setExtending((on) => !on),
        canUndo: !!own && canUndo(own),
        canRedo: !!own && canRedo(own),
        onUndo: () => step('undo'),
        onRedo: () => step('redo'),
        onReverse: () => commit(reverseLine(coordinates)),
        outAndBack: isOutAndBack,
        onToggleOutAndBack: () => commit(isOutAndBack ? editable : outAndBack(coordinates)),
        snap,
        onToggleSnap: () => setSnap((on) => !on),
        snapReach,
        coverage: showCoverage && coverage ? { onMetres: coverage.onMetres, offMetres: coverage.offMetres } : null,
        selectedVertex,
        onDeleteVertex: deleteSelected,
        problems: notice ? [...problems, { kind: 'over-budget', message: notice }] : problems,
        flying,
        onFly: fly,
      }
    : null
  const layers: RouteEditLayersProps | null = route
    ? {
        line: coordinates,
        editable,
        outAndBack: isOutAndBack,
        editing,
        selectedVertex,
        onSelectVertex: setSelectedVertex,
        onMoveVertex: moveEditable,
        onInsertVertex: (index, point) =>
          commit(editKeepingOutAndBack(coordinates, (out) => insertVertex(out, index, point))),
        straight,
        cursor,
        color,
        layerOrder,
      }
    : null
  return {
    panel,
    layers,
    /** True while map clicks belong to the editor. */
    capturing: editing,
    onMapClick,
    draftPoint,
    snap,
    toggleSnap: () => setSnap((on) => !on),
    snapReach,
  }
}
