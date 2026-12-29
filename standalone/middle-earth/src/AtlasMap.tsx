import { LngLat } from 'maplibre-gl'
import { wheelNavigation } from './wheel'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Map as GeoMap,
  MapDrawingLayer,
  MapRoute,
  useMap,
  useFlyToSelection,
  createLabelLayout,
  playMapStory,
  type DrawingFrame,
} from '@pgmaps/geo-toolkit/map'
import type { LetterFrame } from './letterMotion'
import { write, eventLabel, type Gloss, type Resource } from './art'
import {
  clamp,
  constrainSheet,
  fitScale,
  distance,
  frame,
  home,
  lngLat,
  prefix,
  roadProgress,
  screen,
  sheet,
  segments,
  coordinates,
  zoom,
  type Chapter,
  type Line,
  type Point,
  type Selection,
  type View,
} from './model'
import { controls } from './background'
import { chapterTiming, travelTime } from './timing'
import type { PlacedLabel } from '@pgmaps/geo-toolkit/map/illustration/labels'
import { drawDetail } from './scenes'
import { ink, vermilion } from './terrain'

// MapLibre owns only the route lines. Use a small transparent WebGL buffer
// when no route is visible, preserving CSS dimensions for interaction and
// native resolution for the independent terrain and lettering canvases.
const emptyRouteRatio = 1 / 8
const styles = { light: { version: 8 as const, sources: {}, layers: [] } }
const dash: Record<string, [number, number]> = {
  foot: [1, 2],
  horse: [3, 2],
  boat: [4, 1.5],
  pony: [0.35, 2],
  eagle: [0.2, 4],
}
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const initial = home(innerWidth, innerHeight)

function drawChapter(c: CanvasRenderingContext2D, view: View, chapter: Chapter, fraction: number, motion: LetterFrame) {
  const time = chapter.n - 1 + fraction
  const moving = new Map<string, Point>()
  for (const leg of chapter.legs) {
    if (time < leg.t0) continue
    const progress = clamp((time - leg.t0) / Math.max(0.001, leg.t1 - leg.t0))
    const pts = prefix(leg.pts, progress)
    for (const id of leg.who) moving.set(id, pts[pts.length - 1])
    if (leg.far) continue
    c.beginPath()
    for (const pt of pts) c.lineTo(...screen(view, pt))
    c.strokeStyle = '#e6bb7c'
    c.lineWidth = 5
    c.stroke()
    c.lineWidth = 2.6
    c.lineCap = 'round'
    c.setLineDash([8, 10])
    c.strokeStyle = vermilion
    c.stroke()
    c.setLineDash([])
  }
  // Keep people together while they share a leg. A chapter can end
  // with a different set of parties than it began with.
  const cast =
    fraction === 1
      ? chapter.cast
      : (chapter.groups
          .slice()
          .reverse()
          .find((g) => g.t <= time)?.cast ?? chapter.cast)
  for (const person of cast) {
    const at = person.ids.map((id) => moving.get(id)).find(Boolean)
    const anchor = at && fraction < 1 ? at : person.at
    const [x, y] = screen(view, anchor)
    if (x < 0 || x > view.width || y < 0 || y > view.height) continue
    c.beginPath()
    c.arc(x, y, 6.5, 0, Math.PI * 2)
    c.fillStyle = vermilion
    c.fill()
    c.font = '700 16px Wynn'
    const width = c.measureText(person.name).width
    const dx = width / 2 + 15
    motion.place(
      'cast-' + person.ids.join(','),
      anchor,
      {
        alternatives: [
          [x - dx, y],
          [x + dx, y],
          [x, y - 20],
          [x, y + 20],
        ].map(([x, y]) => [{ x, y, width, height: 16 }]),
      },
      (context, [box]) => write(context, person.name, box.x, box.y, 16, true, vermilion),
    )
  }
}

type Props = { resource: Resource; selection: Selection; ready: () => void }
function Survey({ resource, selection, ready }: Props) {
  const { map, isLoaded } = useMap()
  const layout = useRef<((pt: Point) => PlacedLabel<Gloss> | undefined) | null>(null)
  const progress = useRef(1)
  const resume = useRef(false)
  const redraw = useRef<(() => void) | null>(null)
  // The settled lettering, without the current below it or the scenes above.
  const settled = useRef<{ canvas: HTMLCanvasElement; key: readonly unknown[] | null } | null>(null)
  const subscribe = useCallback((paint: () => void) => {
    redraw.current = paint
    return () => {
      redraw.current = null
    }
  }, [])
  const [size, setSize] = useState([innerWidth, innerHeight])
  const [scale, setScale] = useState(initial.scale)
  const previous = useRef<Chapter | null>(null)
  const [note, setNote] = useState<{ at: Point; title: string; text?: string } | null>(null)
  const [width, height] = size
  const target = useMemo(() => frame(selection, width, height), [selection, width, height])
  const [longitude, latitude] = lngLat(target.at)
  const flight = useMemo(() => {
    if (!map || !selection || !('journey' in selection)) return 0
    const centre = map.getCenter()
    const from = {
      ...target,
      at: coordinates.fromLngLat(centre.lng, centre.lat),
      scale: coordinates.scale(map.getZoom()),
    }
    return travelTime(from, target, 'stop')
  }, [map, selection, target])
  const journey = selection && 'journey' in selection ? selection.journey : null
  useLayoutEffect(() => {
    if (!map || !isLoaded) return
    const container = map.getContainer()
    map.setTransformConstrain((center, requested) => {
      const { clientWidth: w, clientHeight: h } = container
      const at = sheet(center.lng, center.lat)
      const fit = fitScale(w, h)
      const scale = Math.max(fit, coordinates.scale(requested))
      const current = map.getCenter()
      const previous =
        scale > fit + 1e-6
          ? { at: sheet(current.lng, current.lat), scale: coordinates.scale(map.getZoom()) }
          : undefined
      const next = constrainSheet(at, scale, w, h, previous)
      return {
        center: next[0] === at[0] && next[1] === at[1] ? center : LngLat.convert(lngLat(next)),
        zoom: zoom(scale),
      }
    })
    return () => {
      map.setTransformConstrain(null)
    }
  }, [map, isLoaded])
  useLayoutEffect(() => {
    if (!map || !isLoaded) return
    const resizeRoutes = () => {
      const ratio = journey ? devicePixelRatio : emptyRouteRatio
      if (map.getPixelRatio() !== ratio) map.setPixelRatio(ratio)
    }
    resizeRoutes()
    if (!journey) return
    window.addEventListener('resize', resizeRoutes)
    return () => window.removeEventListener('resize', resizeRoutes)
  }, [map, isLoaded, journey])
  useFlyToSelection(selection && 'journey' in selection ? { longitude, latitude } : null, {
    focusKey: selection,
    zoom: zoom(target.scale),
    duration: flight,
    mode: 'fly',
    keepVisible: false,
  })

  const chapter = selection && 'book' in selection ? selection.book.chapters[selection.step - 1] : null
  const step = selection?.step ?? 0
  const roads = useMemo(
    () =>
      journey?.roads.flatMap(({ id }, i) => {
        const line = resource.atlas.features.find((f) => f.id === id) as Line
        const done = step ? roadProgress(journey, step, i, line.pts) : []
        return segments(line, journey.travel).map(({ id, first, pts, travel }) => ({
          id,
          coords: pts.map(lngLat),
          travel,
          done: done.slice(first, first + pts.length).map(lngLat),
        }))
      }) ?? [],
    [resource, journey, step],
  )
  useEffect(() => {
    if (!map || !isLoaded) return
    map.touchZoomRotate.disableRotation()
    const detachWheel = wheelNavigation(map, resource.maxZoom)
    // Expose the real map only for local diagnostics (layer and source checks).
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('inspect'))
      Object.assign(map.getContainer(), { atlasMap: map })
    const container = map.getContainer()
    const canvas = map.getCanvas()
    canvas.setAttribute('aria-label', 'A map of Middle-earth. Scroll or pinch to zoom, drag to pan.')
    let fitted = true
    const resize = () => {
      // MapLibre can fire resize while its canvas still has the previous
      // width. Fit to the same container that constrains the camera.
      const { clientWidth: w, clientHeight: h } = container
      setSize([w, h])
      const start = home(w, h)
      const refit = fitted || Math.abs(map.getZoom() - map.getMinZoom()) < 1e-6
      map.setMinZoom(zoom(fitScale(w, h)))
      if (refit) map.jumpTo({ center: lngLat(start.at), zoom: zoom(start.scale) })
    }
    const start = () => {
      fitted = false
      setNote(null)
    }
    const reset = () => {
      const view = home(container.clientWidth, container.clientHeight)
      map.easeTo({ center: lngLat(view.at), zoom: zoom(view.scale), duration: reduced() ? 0 : 650 })
      fitted = true
    }
    const keys = (e: KeyboardEvent) => {
      if (
        document.querySelector('.reveal') ||
        e.defaultPrevented ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        location.hash === '#colophon'
      )
        return
      if (e.key === '0' || e.key === 'Escape') reset()
      else if (['+', '=', '-', '_'].includes(e.key))
        map.zoomTo(map.getZoom() + (e.key === '+' || e.key === '=' ? 1 : -1) * Math.log2(1.7), {
          duration: reduced() ? 0 : 260,
        })
      else if (e.key.startsWith('Arrow')) {
        const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
        const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
        map.panBy([dx * 0.22 * container.clientWidth, dy * 0.22 * container.clientHeight], {
          duration: reduced() ? 0 : 260,
        })
      } else return
      e.preventDefault()
    }
    resize()
    // The WebGL canvas can reach its final CSS size after the map's resize
    // event. Invalidate both buffers on that last layout pass.
    const observer = new ResizeObserver(() => {
      const ratio = Math.min(devicePixelRatio, 2)
      const layer = map.getContainer().querySelector<HTMLCanvasElement>('.sheet')
      if (
        layer &&
        (layer.width !== Math.round(container.clientWidth * ratio) ||
          layer.height !== Math.round(container.clientHeight * ratio))
      ) {
        resize()
        resource.land.invalidate()
      }
    })
    observer.observe(canvas)
    let resumeFrame = 0
    const finishMove = () => {
      // A wheel burst interrupts the previous flight on every input.
      // Only resume the independent animation after the last one.
      if (!resume.current || resumeFrame) return
      resumeFrame = requestAnimationFrame(() => {
        resumeFrame = 0
        if (resume.current && !map.isMoving()) redraw.current?.()
      })
    }
    map.on('moveend', finishMove)
    map.on('movestart', start)
    map.on('resize', resize)
    window.addEventListener('keydown', keys)
    return () => {
      cancelAnimationFrame(resumeFrame)
      observer.disconnect()
      detachWheel()
      map.off('moveend', finishMove)
      map.off('movestart', start)
      map.off('resize', resize)
      window.removeEventListener('keydown', keys)
    }
  }, [map, isLoaded, resource])

  useEffect(() => {
    if (!note) return
    const timeout = setTimeout(() => setNote(null), 10000)
    return () => clearTimeout(timeout)
  }, [note])

  useEffect(() => {
    if (!map || !isLoaded) return
    const prior = previous.current
    previous.current = chapter
    if (!chapter) return
    const still = reduced()
    const centre = map.getCenter()
    const from = {
      ...target,
      at: coordinates.fromLngLat(centre.lng, centre.lat),
      scale: coordinates.scale(map.getZoom()),
    }
    const { steps, progressAt } = chapterTiming(from, target, chapter, prior?.n === chapter.n - 1, still)
    progress.current = 0
    const player = playMapStory(map, {
      steps,
      reducedMotion: still,
      onFrame: (frame) => {
        const fraction = progressAt(frame.elapsedMs)
        if (fraction === progress.current) return
        progress.current = fraction
        redraw.current?.()
      },
    })
    return player.cancel
  }, [map, isLoaded, chapter, target])

  // A long jump may reach a view outside the previous paper bitmap.
  // Refresh the lettering stencil when the replacement sheet is ready.
  const subscribeSheet = useCallback(
    (paint: () => void) =>
      resource.land.subscribe(() => {
        if (settled.current) settled.current.key = null
        paint()
        // Movement already repaints the annotations. Only an idle map
        // needs another pass for the freshly resolved paper.
        if (!map?.isMoving()) redraw.current?.()
      }),
    [resource, map],
  )
  const drawSheet = useCallback(
    ({ context, view, pixelRatio }: DrawingFrame) => {
      const { ready } = resource.land.draw(context, { view, ratio: pixelRatio })
      context.canvas.dataset.terrain = ready ? 'ready' : 'moving'
      setScale(view.scale)
      context.canvas.dataset.centre = view.at.map((x) => x.toFixed(2)).join(',')
      context.canvas.dataset.scale = view.scale.toFixed(4)
    },
    [resource],
  )
  const drawInk = useCallback(
    ({ context: ctx, view: v, time, pixelRatio }: DrawingFrame) => {
      const still = reduced()
      const key = [resource, chapter, journey, step, progress.current, pixelRatio, ...v.at, v.scale, v.width, v.height]
      // While only water or a scene moves, the names, landmarks and their
      // paper stay as they are. Repaint the moving marks around one copy.
      const kept = settled.current
      if (!still && kept?.key && kept.key.every((value, i) => value === key[i]) && !map?.isMoving()) {
        const flowing = resource.current(ctx, v, time, ink)
        ctx.save()
        ctx.resetTransform()
        ctx.drawImage(kept.canvas, 0, 0)
        ctx.restore()
        return drawDetail(ctx, v, time, still) || flowing
      }
      const obstacles = controls(v, Boolean(chapter))
      const labels = createLabelLayout<Gloss>({ ...v, zoom: v.scale, obstacles })
      const zooming = !still && !!map?.isZooming()
      const mask = zooming ? undefined : resource.land.startMask(ctx)
      const motion = resource.names.frame(ctx, v, labels, time, still, pixelRatio, mask)
      if (chapter) drawChapter(ctx, v, chapter, progress.current, motion)
      if (journey && step) {
        const selected = journey.stops[step - 1]
        const samePlace = journey.stops.find(
          (s) => s !== selected && s.minZoom <= v.scale && distance(s.at, selected.at) * v.scale < 8,
        )
        eventLabel(ctx, v, labels, motion, selected, true, samePlace)
        for (const event of journey.stops) {
          if (event !== selected && event !== samePlace && event.minZoom <= v.scale)
            eventLabel(ctx, v, labels, motion, event, false)
        }
      }
      const shown = resource.landmarks(ctx, v, labels, mask)
      ctx.globalCompositeOperation = 'destination-over'
      const names = resource.names.draw(ctx, v, motion, shown, mask)
      if (mask) resource.land.revealPaper(ctx, v)
      if (mask && !still && !names.moving && !shown.moving && !map?.isMoving() && resource.land.ready(v, pixelRatio)) {
        const copy = (settled.current ??= { canvas: document.createElement('canvas'), key: null })
        // Setting the size also clears the canvas.
        copy.canvas.width = ctx.canvas.width
        copy.canvas.height = ctx.canvas.height
        copy.canvas.getContext('2d')!.drawImage(ctx.canvas, 0, 0)
        copy.key = key
      } else if (settled.current) settled.current.key = null
      const flowing = !still && resource.current(ctx, v, time, ink)
      ctx.globalCompositeOperation = 'source-over'
      ctx.canvas.dataset.letters = names.moving || shown.moving ? 'moving' : 'ready'
      layout.current = (point) => labels.hit(point, 8) ?? names.hit(point)
      // MapDrawingLayer already repaints on each move. Start its own
      // animation loop only to finish transitions after the camera stops.
      const animate = (drawDetail(ctx, v, time, still) && !still) || names.moving || shown.moving || flowing
      resume.current = zooming || (animate && Boolean(map?.isMoving()))
      return animate && !resume.current
    },
    [resource, chapter, journey, step, map],
  )

  useEffect(() => {
    if (!map || !isLoaded) return
    const hit = (at: Point) => {
      const label = layout.current?.(at)
      if (!label?.value) return
      return { at, ...label.value }
    }
    const click = (e: { point: { x: number; y: number } }) => {
      const item = hit([e.point.x, e.point.y])
      setNote((n) => (!item || n?.title === item.title ? null : item))
    }
    const hover = (e: { point: { x: number; y: number } }) => {
      map.getCanvas().style.cursor = hit([e.point.x, e.point.y]) ? 'pointer' : ''
    }
    map.on('click', click)
    map.on('mousemove', hover)
    return () => {
      map.off('click', click)
      map.off('mousemove', hover)
    }
  }, [map, isLoaded])

  return (
    <>
      {roads.map((r) => (
        <MapRoute
          key={r.id}
          id={r.id}
          coordinates={r.coords}
          color={vermilion}
          opacity={step ? 0.27 : 0.96}
          width={step ? 1.6 : 2.8}
          dashArray={dash[r.travel] ?? dash.foot}
          interactive={false}
        />
      ))}
      {step > 0 &&
        roads.map(
          (r) =>
            r.done.length > 1 && (
              <MapRoute
                key={'done-' + r.id}
                id={'done-' + r.id}
                coordinates={r.done}
                color={vermilion}
                width={2.8}
                dashArray={dash[r.travel] ?? dash.foot}
                interactive={false}
              />
            ),
        )}
      <MapDrawingLayer
        className="sheet"
        position="below"
        coordinates={coordinates}
        draw={drawSheet}
        subscribe={subscribeSheet}
      />
      <MapDrawingLayer
        className="annotations"
        coordinates={coordinates}
        draw={drawInk}
        onFirstPaint={ready}
        subscribe={subscribe}
      />
      {note && map && (
        <div
          className="gloss"
          role="status"
          style={{
            left: clamp(note.at[0], Math.min(width / 2, 155), Math.max(width / 2, width - 155)),
            top: Math.max(96, note.at[1] - 18),
          }}
        >
          <b>{note.title}</b>
          {note.text && <span>{note.text}</span>}
        </div>
      )}
      <Scale scale={scale} />
    </>
  )
}

function Scale({ scale }: { scale: number }) {
  const [leagues, toggle] = useState(false)
  const ratio = 0.81 * scale * (leagues ? 3 : 1)
  const ticks = leagues ? [200, 100, 40, 20, 8, 4, 2, 1] : [400, 200, 100, 40, 20, 8, 4, 2, 1]
  const total = ticks.find((t) => t * ratio <= 188) ?? 1
  const tick = (total * ratio) / 4
  return (
    <button
      className="ruler"
      aria-label="Swap the scale between miles and leagues"
      aria-pressed={leagues}
      onClick={() => toggle(!leagues)}
      style={{ width: tick * 4 }}
    >
      <span>{leagues ? 'Leagues' : 'Miles'}</span>
      {[1, 2, 3, 4].map((i) => (
        <i key={i}>
          <span>
            {String((total * i) / 4)
              .replace('.5', '½')
              .replace('0.25', '¼')
              .replace('0.75', '¾')
              .replace('0½', '½')}
          </span>
        </i>
      ))}
    </button>
  )
}
export function AtlasMap(props: Props) {
  return (
    <GeoMap
      styles={styles}
      theme="light"
      controls={null}
      showLoadingOverlay={false}
      attributionControl={false}
      center={lngLat(initial.at)}
      zoom={zoom(initial.scale)}
      maxZoom={zoom(96)}
      pixelRatio={emptyRouteRatio}
      transformCameraUpdate={({ center, zoom: requested }) =>
        requested > zoom(48) ? { zoom: Math.min(requested, props.resource.maxZoom(center.lng, center.lat)) } : {}
      }
      keyboard={false}
      scrollZoom={false}
      pitchWithRotate={false}
      dragRotate={false}
      maxPitch={0}
      touchPitch={false}
    >
      <Survey {...props} />
    </GeoMap>
  )
}
