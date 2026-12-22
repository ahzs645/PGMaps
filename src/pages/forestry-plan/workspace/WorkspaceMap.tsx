import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useAtomValue } from '@effect/atom-react'
import type { StyleSpecification } from 'maplibre-gl'
import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { Map as ToolkitMap, MapContext, type MapRef } from '@pgmaps/geo-toolkit/map/map'
import { resizeMap } from '@pgmaps/geo-toolkit/map/map-resize'
import { WorkspaceProvider } from '@pgmaps/geo-toolkit/workspace/workspace-context'
import { markCarried, shows, type CarriedMapProps } from '@/components/ui/map-carrier'
import { MapLineLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { ToolState } from '@/lib/state/web/ToolState'
import { entryOf, shapeOf } from '../../block-planning/fieldPlan'
import { workingSelection } from '../selection'
import { liveWorkspaceAtom } from '../state/web'

/**
 * One map for the workspace. It lives in an element of its own that moves into whichever tool is open, so a
 * tab change keeps the view, the basemap and the tiles already loaded. The tool draws its layers and controls
 * on it through the usual map context, and they leave with the tool.
 */
type Turn = Omit<CarriedMapProps, 'children'>
interface Carried {
  /** The tool the map is in, else the last one it was in. */
  turn: Turn | null
  /** What it was made with: later tools only change its style and size. */
  first: Turn | null
  map: MapRef | null
  isLoaded: boolean
}
/** The slot the map was last in. A slot can let go of it and take it back, as when its tool suspends. */
let holder: object | null = null
const NONE: Carried = { turn: null, first: null, map: null, isLoaded: false }
let now = NONE
const listeners = new Set<() => void>()
function change(next: Partial<Carried>) {
  now = { ...now, ...next }
  for (const listener of listeners) listener()
}
const useCarried = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => now,
  )

const frame = document.createElement('div')
frame.className = 'h-full w-full'
/** Holds the map between tools at the size it had, so nothing is redrawn until it lands. */
const rest = document.createElement('div')
rest.inert = true
rest.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;overflow:hidden'
function putAway() {
  const { width, height } = frame.getBoundingClientRect()
  if (width && height) Object.assign(rest.style, { width: width + 'px', height: height + 'px' })
  rest.append(frame)
}

const PLAIN: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e6ece7' } }],
}
const OFFLINE = { light: PLAIN, dark: PLAIN }

/** Stands where a tool put its map. */
export function WorkspaceMapSlot({ children, controls, className, shared, ...props }: CarriedMapProps) {
  const { map, isLoaded } = useCarried()
  const place = useRef<HTMLDivElement>(null)
  const { styles, theme, deferResize, bounds, fitBoundsOptions, onMapCreate } = props
  const turn = useRef<Turn>({ ...props, shared })
  useLayoutEffect(() => {
    if (now.map && holder !== place) markCarried(now.map)
    holder = place
    place.current!.append(frame)
    change({ turn: turn.current, first: now.first ?? turn.current })
    return putAway
  }, [])
  useLayoutEffect(() => {
    turn.current = { ...turn.current, styles, theme, deferResize }
    change({ turn: turn.current })
  }, [styles, theme, deferResize])

  const opening = useRef({ ownView: shared.ownView, bounds, fitBoundsOptions, onMapCreate })
  useLayoutEffect(() => {
    if (!map) return
    const { ownView, bounds, fitBoundsOptions } = opening.current
    resizeMap(map)
    if (!ownView || !bounds) return
    map.stop()
    const before = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }
    map.fitBounds(bounds, { ...fitBoundsOptions, duration: 0 })
    return () => {
      map.stop()
      map.jumpTo(before)
    }
  }, [map])
  useEffect(() => (map ? opening.current.onMapCreate?.(map) : undefined), [map])

  const context = useMemo(() => ({ map, isLoaded }), [map, isLoaded])
  return (
    <div ref={place} className={className ?? 'relative h-full w-full'} data-testid="workspace-map">
      {map &&
        createPortal(
          <MapContext.Provider value={context}>
            <div className="geo-map-chrome">
              {controls}
              {children}
            </div>
          </MapContext.Provider>,
          map.getContainer(),
        )}
    </div>
  )
}

function Report() {
  const context = useContext(MapContext)
  useLayoutEffect(() => {
    change({ map: context?.map ?? null, isLoaded: context?.isLoaded ?? false })
  }, [context])
  return null
}

const ROADS = 'workspace-roads'
const BLOCKS = 'workspace-blocks'
const SOURCES = new Set([ROADS, BLOCKS].map((key) => 'line-shared-' + key))
/** The plan's other blocks and its roads, as thin lines over the open tool's. The tool's own answer the pointer first. */
function PlanAround({ map, hidden, dark }: { map: MapRef | null; hidden: boolean; dark: boolean }) {
  const { workspace } = useAtomValue(liveWorkspaceAtom)
  const chosen = useMemo(() => workspace && workingSelection(workspace.plan, workspace.project.pick), [workspace])
  const blocks = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (workspace?.plan.blocks ?? [])
        .filter((block) => block.id !== chosen?.block.id)
        .map((block) => {
          const entry = entryOf(workspace!.plan, chosen!.schedule.id, block.id)
          return {
            type: 'Feature',
            geometry: shapeOf(block, entry).geometry,
            properties: { name: block.name, year: entry.year },
          }
        }),
    }),
    [workspace, chosen],
  )
  const roads = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (workspace?.roads ?? []).map(({ name, project, geometry }) => ({
        type: 'Feature',
        geometry,
        properties: { name, project },
      })),
    }),
    [workspace],
  )

  // Tools add their fills as their data arrives, and would bury these.
  useEffect(() => {
    if (!map || hidden) return
    const lift = () => {
      const order = map.getLayersOrder()
      const ours = order.filter((id) => SOURCES.has(map.getLayer(id)?.source ?? ''))
      if (ours.length && order.slice(-ours.length).some((id) => !ours.includes(id)))
        for (const id of ours) map.moveLayer(id)
    }
    lift()
    map.on('styledata', lift)
    return () => void map.off('styledata', lift)
  }, [map, hidden])

  // Show the block as the map opens and when another is chosen. The tool that is open may not frame it, or only
  // once its data has arrived.
  const shape = chosen?.shape.geometry
  const id = workspace && chosen && workspace.project.id + chosen.block.id
  const followed = useRef<typeof id>(null)
  useEffect(() => {
    if (!id || !shape || !map || followed.current === id) return
    const first = !followed.current
    followed.current = id
    const { ownView, drawsPlan } = now.turn?.shared ?? {}
    if (ownView || (first && drawsPlan) || ((!first || now.isLoaded) && shows(map, [shape]))) return
    const rings = shape.type === 'Polygon' ? shape.coordinates : shape.coordinates.flat()
    const points = rings.flat().map(([x, y]): [number, number] => [x, y])
    fitMapToPoints(map, points, { padding: 80, maxZoom: 15, duration: first ? 0 : 400, minSpan: 0.005 })
  }, [id, shape, map])

  if (hidden) return null
  return (
    <>
      <MapLineLayer
        data={roads}
        sourceKey={ROADS}
        pickPriority={-1}
        color="#92400e"
        width={2}
        hoverHtml={(p) => mapTooltipHtml({ title: String(p.name), lines: [`Plan road · ${String(p.project)}`] })}
      />
      <MapLineLayer
        data={blocks}
        sourceKey={BLOCKS}
        pickPriority={-1}
        color={dark ? '#e2e8f0' : '#334155'}
        width={2}
        opacity={0.95}
        dashArray={[3, 2]}
        hoverHtml={(p) =>
          mapTooltipHtml({
            title: String(p.name),
            lines: [p.year ? `In your plan · ${String(p.year)}` : 'In your plan · not cut in this schedule'],
          })
        }
      />
    </>
  )
}

function Carrier() {
  const { turn, first, map } = useCarried()
  useLayoutEffect(() => {
    document.body.append(rest)
    if (!frame.isConnected) rest.append(frame)
    return () => {
      rest.remove()
      now = { ...NONE, turn: now.turn, first: now.turn }
    }
  }, [])
  if (!first || !turn) return null
  // Each tool answers for these itself, in its slot.
  const made = { ...first, shared: undefined, onMapCreate: undefined }
  let body: ReactNode = (
    <ToolkitMap
      {...made}
      fallbackStyles={made.fallbackStyles ?? OFFLINE}
      styleTimeoutMs={4000}
      styles={turn.styles}
      theme={turn.theme}
      deferResize={turn.deferResize}
      controls={null}
    >
      <Report />
      <PlanAround map={map} hidden={!!turn.shared.drawsPlan} dark={turn.theme === 'dark'} />
    </ToolkitMap>
  )
  body = (
    <WorkspaceProvider eventTarget={window} placement="viewport" responsive="viewport" theme={turn.theme}>
      {body}
    </WorkspaceProvider>
  )
  return createPortal(body, frame)
}

/** Keeps the map alive while tools come and go. Made when the first tool asks for one. */
export function WorkspaceMap() {
  return (
    <ToolState>
      <Carrier />
    </ToolState>
  )
}
