import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import {
  Box,
  Compass,
  Focus,
  LayoutGrid,
  LocateFixed,
  Minus,
  MoreHorizontal,
  Orbit,
  Plus,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react'
import { MapControlStack, MapControlGroup, MapControlItem } from '@/components/ui/map-control-button'
import { PictureScaleBar, type PictureScale } from '@/components/ui/map-scale-bar'
import { PictureCredits } from '@/components/ui/picture-credits'
import { Button } from '@/components/ui/button'
import { useElementSize } from '@/hooks/useElementSize'
import { nearFirstVertex } from '@/lib/geo/mapSketch'
import { DRAG_HELP } from '@/lib/three/stage'
import type { XY } from '../city/sceneData'
import { copies, positionLimit, scaleItem, turnLimit } from './items'
import { distanceText, type Item } from './model'
import { type Diagram, errorText } from './useDiagram'
import { DiagramViewer, type CameraAction } from './render/viewer'
import { photoStyle } from './state/web'
import { editable, updateItems, type Selection } from './state/project'
import { isDark } from './render/sky'
import { QuickActions, type Anchor } from './QuickActions'

type Drag = {
  id: number
  from: XY
  at?: XY
  hit: Selection
  exceeded: boolean
  objects?: Item[]
  duplicate: boolean
  key: string
}
const xy = (e: PointerEvent<HTMLCanvasElement>): XY => {
  const box = e.currentTarget.getBoundingClientRect()
  return [e.clientX - box.left, e.clientY - box.top]
}
function useGestures(d: Diagram, actions: (anchor: Anchor) => void) {
  const drag = useRef<Drag | null>(null)
  const secondary = useRef<XY | null>(null)
  function start(e: PointerEvent<HTMLCanvasElement>) {
    const view = d.viewer.current
    secondary.current = null
    if (!view || d.modal || d.loading || !e.isPrimary || (e.button !== 0 && e.button !== 2)) {
      drag.current = null
      return
    }
    d.spin(false)
    const from = xy(e)
    if (e.button === 2) {
      secondary.current = from
      drag.current = null
      return
    }
    const { selection: hit, at } = view.pick(...from)
    const direct = d.tool === 'move' || d.tool === 'rotate' || d.tool === 'scale'
    const objects =
      direct && d.picked.length && at && !e.shiftKey && (hit?.kind !== 'items' || d.ids.includes(hit.ids[0]))
        ? d.picked
        : undefined
    if (objects || d.drawing) {
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    drag.current = {
      id: e.pointerId,
      from,
      at,
      hit,
      objects,
      duplicate: e.ctrlKey || e.metaKey,
      exceeded: false,
      key: 'drag-' + e.timeStamp,
    }
  }
  function update(e: PointerEvent<HTMLCanvasElement>) {
    if (secondary.current) {
      const [x, y] = xy(e)
      if (Math.hypot(x - secondary.current[0], y - secondary.current[1]) > 4) secondary.current = null
      return
    }
    const state = drag.current,
      view = d.viewer.current
    if (!state || !view || e.pointerId !== state.id) return
    const [x, y] = xy(e)
    const dx = x - state.from[0],
      dy = y - state.from[1]
    if (!state.exceeded && Math.hypot(dx, dy) < 4) return
    const initial = !state.exceeded
    state.exceeded = true
    if (!state.objects || !state.at) return
    e.stopPropagation()
    const { at } = view.pick(x, y)
    if (!at) return
    if (initial && state.duplicate) {
      const duplicated = copies(d.p, d.ids, 0)
      if (!duplicated.length) {
        state.objects = []
        return
      }
      state.objects = duplicated
      d.change((p) => ({ ...p, items: [...p.items, ...duplicated] }), state.key)
      d.select({ kind: 'items', ids: duplicated.map((i) => i.id) })
    }
    const from = state.at
    const originals = new Map(state.objects.map((i) => [i.id, i]))
    d.change(
      (p) =>
        updateItems(p, [...originals.keys()], (item) => {
          const i = originals.get(item.id)!
          if (d.tool === 'rotate') return { ...i, angle: turnLimit(i.angle + dx) }
          if (d.tool === 'scale') return scaleItem(i, Math.exp((dx - dy) / 120))
          return { ...i, x: positionLimit(i.x + at[0] - from[0]), z: positionLimit(i.z + at[1] - from[1]) }
        }),
      state.key,
    )
  }
  function end(e: PointerEvent<HTMLCanvasElement>) {
    const state = drag.current,
      view = d.viewer.current
    drag.current = null
    if (view && secondary.current && e.button === 2) {
      const screen = xy(e)
      secondary.current = null
      const { at, selection } = view.pick(...screen)
      if (!d.drawing) {
        if (selection?.kind === 'items') {
          const hit = d.p.items.find((i) => i.id === selection.ids[0])
          if (!hit || !editable(d.p, hit)) d.select(null)
          else if (!d.ids.includes(hit.id)) d.select(selection)
        } else d.select(selection)
      }
      actions({ screen, at })
      return
    }
    if (!state || !view || state.id !== e.pointerId || state.exceeded) return
    const [x, y] = xy(e)
    if (Math.hypot(x - state.from[0], y - state.from[1]) > 5) return
    if (d.drawing) {
      if (d.tool === 'area' && d.canFinish) {
        const [u, v] = view.projectGround(d.draft[0])
        if (nearFirstVertex({ x: u, y: v }, { x, y })) {
          d.finish()
          return
        }
      }
      if (state.at) d.vertex(state.at)
    } else if (state.objects && d.tool === 'move' && state.at && state.hit?.kind !== 'items') {
      const [x, z] = state.at,
        origin = state.objects[0]
      d.change((p) =>
        updateItems(p, d.ids, (i) => ({
          ...i,
          x: positionLimit(i.x + x - origin.x),
          z: positionLimit(i.z + z - origin.z),
        })),
      )
    } else d.pick(state.hit, e.shiftKey || e.ctrlKey || e.metaKey)
  }
  return {
    onPointerDownCapture: start,
    onPointerMoveCapture: update,
    onPointerUpCapture: end,
    onPointerCancel: () => {
      drag.current = null
      secondary.current = null
    },
    onDoubleClick: () => {
      if (d.drawing) d.finish()
    },
  }
}

export function CanvasView({ d }: { d: Diagram }) {
  const [canvas, connect] = useState<HTMLCanvasElement | null>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const scale = useRef<PictureScale>(null)
  const { width, height } = useElementSize(canvas)
  const [anchor, actions] = useState<Anchor | null>(null)
  const gestures = useGestures(d, actions)
  function quick() {
    d.spin(false)
    actions({ screen: [width / 2, height / 2] })
  }
  const {
    p,
    viewer: viewerRef,
    source,
    assets,
    remember,
    setFlat,
    setReady,
    report,
    draft,
    selected,
    animate,
    tool,
    orbit,
  } = d
  const [initial] = useState(d.camera)
  const [problem, setProblem] = useState('')
  const [projection, perspective] = useState(initial?.perspective ?? false)
  const { data, photo, loading } = source
  const { media, pending } = assets
  const [shown, rememberSite] = useState({ site: p.site, radius: p.radius, credit: data.source })
  const waiting = loading || pending
  if (!waiting && (shown.site !== p.site || shown.radius !== p.radius || shown.credit !== data.source)) {
    rememberSite({ site: p.site, radius: p.radius, credit: data.source })
  }
  const { site, radius } = waiting ? shown : p
  useLayoutEffect(() => {
    if (!canvas || !overlay.current) return
    try {
      const v = new DiagramViewer(canvas, overlay.current, (m) => scale.current?.(m), setProblem, initial)
      viewerRef.current = v
      setFlat(v.flat)
      return () => {
        if (v.model.frame) remember(v.getPose())
        v.dispose()
        viewerRef.current = null
      }
    } catch (err) {
      report(errorText(err))
    }
  }, [canvas, initial, viewerRef, setFlat, report, remember])
  useLayoutEffect(() => viewerRef.current?.resize(width, height), [viewerRef, width, height])
  useLayoutEffect(() => {
    const v = viewerRef.current
    if (!v || !canvas) return
    if ((loading || pending) && v.model.frame) return
    try {
      const opened = v.model.frame ? v.model.frame.p.site !== p.site : !initial
      v.set({ p, data, photo, media, draft, selected, area: tool === 'area', animate }, orbit)
      if (p.camera && opened) v.setPose(p.camera)
      perspective(v.getPose().perspective)
      setProblem('')
      setReady(true)
    } catch (err) {
      setProblem(errorText(err))
      setReady(false)
    }
  }, [
    p,
    data,
    photo,
    draft,
    tool,
    selected,
    animate,
    orbit,
    media,
    loading,
    pending,
    viewerRef,
    canvas,
    initial,
    setReady,
  ])
  useEffect(() => {
    if (!canvas) return
    const lost = (e: Event) => {
      e.preventDefault()
      setProblem('3D graphics paused. Waiting for the browser to restore them.')
      setReady(false)
    }
    const restored = () => {
      setProblem('')
      setReady(true)
      viewerRef.current?.resize(width, height)
    }
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    return () => {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
    }
  }, [canvas, height, width, viewerRef, setReady])
  function action(key: CameraAction) {
    d.spin(false)
    viewerRef.current?.action(key)
    perspective(viewerRef.current?.getPose().perspective ?? false)
  }
  const note =
    problem ||
    assets.failure ||
    source.error ||
    d.message ||
    (d.day.actualDate !== p.clock.date
      ? 'The local calendar skipped this date. Showing ' + d.day.actualDate + '. Choose an existing date to export.'
      : '')
  const mobile = width < 540 || height < 510
  const compact = height < 420
  const short = height < 285
  const status = d.drawing
    ? tool === 'line'
      ? 'Click to draw a line'
      : 'Click to outline an area'
    : tool === 'hide'
      ? 'Click a building or tree to hide it'
      : null
  return (
    <div
      className="cv-scene sd-picture"
      data-dark={isDark(p.style.ink.paper)}
      data-testid="diagram-view"
      style={{ backgroundColor: p.style.ink.paper }}
    >
      <canvas
        ref={connect}
        className="sd-canvas"
        aria-busy={waiting}
        aria-label={site.name + ' site diagram'}
        aria-keyshortcuts="Shift+F10"
        data-tool={tool}
        tabIndex={0}
        {...gestures}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault()
            quick()
          }
        }}
      />
      <canvas ref={overlay} className="sd-canvas sd-overlay" aria-hidden="true" />
      <QuickActions
        d={d}
        anchor={anchor}
        compact={compact}
        close={() => {
          actions(null)
          canvas?.focus({ preventScroll: true })
        }}
      />
      <div
        className="cv-heading sd-heading"
        style={{ color: p.style.ink.text, textShadow: '0 1px 5px ' + p.style.ink.paper }}
      >
        <span style={{ color: p.style.ink.text }}>
          <Compass size={13} />{' '}
          {site.source === 'city' ? 'Prince George · BC' : site.source === 'world' ? 'OpenStreetMap' : 'Blank study'}
        </span>
        <h1>{site.name}</h1>
        <small style={{ color: p.style.ink.text }}>
          {site.lat.toFixed(4)}°, {site.lng.toFixed(4)}° · {distanceText(radius, p.units)}
        </small>
        {d.flat && <small style={{ color: p.style.ink.text }}>Plan only · WebGL 2 unavailable</small>}
      </div>
      <MapControlStack label="Diagram camera" className="sd-camera">
        <MapControlGroup>
          <MapControlItem label="Fit site" onClick={() => action('fit')}>
            <Focus />
          </MapControlItem>
          {!short && (
            <MapControlItem label="Plan view" onClick={() => action('top')}>
              <LayoutGrid />
            </MapControlItem>
          )}
          {!short && !d.flat && (
            <MapControlItem label="Isometric view" onClick={() => action('iso')}>
              <Box />
            </MapControlItem>
          )}
        </MapControlGroup>
        <MapControlGroup>
          {!compact && (
            <>
              <MapControlItem label="Zoom in" onClick={() => action('in')}>
                <Plus />
              </MapControlItem>
              <MapControlItem label="Zoom out" onClick={() => action('out')}>
                <Minus />
              </MapControlItem>
            </>
          )}
          <MapControlItem label="Diagram actions" onClick={quick}>
            <MoreHorizontal />
          </MapControlItem>
        </MapControlGroup>
        {!compact && !d.flat && (
          <MapControlGroup>
            {!mobile && (
              <>
                <MapControlItem label="Turn left" onClick={() => action('left')}>
                  <RotateCcw />
                </MapControlItem>
                <MapControlItem label="Turn right" onClick={() => action('right')}>
                  <RotateCw />
                </MapControlItem>
              </>
            )}
            <MapControlItem label="Orbit site" pressed={orbit} onClick={() => d.spin(!orbit)}>
              <Orbit />
            </MapControlItem>
            {!mobile && (
              <MapControlItem label="Perspective" pressed={projection} onClick={() => action('projection')}>
                <LocateFixed />
              </MapControlItem>
            )}
          </MapControlGroup>
        )}
      </MapControlStack>
      {(status || d.loading || note) && (
        <div className="cv-note">
          {d.loading && !note && <span role="status">{d.busy ? 'Reading file…' : 'Loading ' + p.site.name + '…'}</span>}
          {note && (
            <span role="alert">
              {note}
              {source.error && (
                <>
                  <Button size="xs" variant="outline" onClick={source.retry}>
                    Retry
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      d.patch({
                        site: { ...p.site, source: 'blank' },
                        style: {
                          ...p.style,
                          terrain: false,
                          basemap: 'none',
                          show: { ...p.style.show, contours: false },
                        },
                      })
                    }
                  >
                    Continue without map
                  </Button>
                </>
              )}
              {d.message && (
                <Button size="icon-sm" variant="ghost" aria-label="Dismiss" onClick={() => d.report('')}>
                  <X />
                </Button>
              )}
            </span>
          )}
          {status && (
            <span>
              {status}
              {d.drawing && (
                <>
                  {' '}
                  · {draft.length} points{' '}
                  <Button size="xs" disabled={!d.canFinish} onClick={d.finish}>
                    Finish
                  </Button>
                </>
              )}
              <Button size="xs" variant="ghost" onClick={() => d.mode('select')}>
                {d.drawing ? 'Cancel' : 'Done'}
              </Button>
            </span>
          )}
        </div>
      )}
      {!mobile && !status && !note && !d.loading && (
        <div className="sd-gesture" title={DRAG_HELP}>
          Drag to pan · Shift + drag to orbit · Right-click for actions
        </div>
      )}
      <PictureScaleBar ref={scale} />
      <PictureCredits>
        {shown.credit}
        {p.site.source === 'world' && (
          <>
            {' '}
            ·{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              ODbL
            </a>
          </>
        )}
        {p.site.source === 'world' && (p.style.terrain || p.style.show.contours) && ' · Mapzen terrain'}
        {p.site.source !== 'blank' &&
          photoStyle(p.style.basemap) &&
          ' · Esri, Maxar, Earthstar Geographics and the GIS User Community'}
        {p.wind.asOf && ' · Open-Meteo'}
      </PictureCredits>
    </div>
  )
}
