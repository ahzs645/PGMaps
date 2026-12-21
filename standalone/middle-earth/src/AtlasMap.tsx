import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Map as GeoMap,
  MapDrawingLayer,
  MapRoute,
  useMap,
  useFlyToSelection,
  createLabelLayout,
  drawLabel,
  playMapStory,
  type DrawingFrame,
  type LabelLayout,
  type StoryStep,
} from '@pgmaps/geo-toolkit/map'
import { eventLabel, type Gloss, type Resource } from './art'
import {
  cameraCentre,
  clamp,
  distance,
  frame,
  home,
  length,
  lngLat,
  prefix,
  roadProgress,
  screen,
  segments,
  coordinates,
  zoom,
  type Chapter,
  type Line,
  type Point,
  type Selection,
  type View,
} from './model'
import { drawDetail } from './scenes'
import { paper, vermilion } from './terrain'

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
const flight = 1500
function drawChapter(
  c: CanvasRenderingContext2D,
  view: View,
  chapter: Chapter,
  fraction: number,
  layout: LabelLayout<Gloss>,
) {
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
    const [x, y] = screen(view, at && fraction < 1 ? at : person.at)
    if (x < 0 || x > view.width || y < 0 || y > view.height) continue
    c.beginPath()
    c.arc(x, y, 6.5, 0, Math.PI * 2)
    c.fillStyle = vermilion
    c.fill()
    c.font = '700 16px Wynn'
    const width = c.measureText(person.name).width
    const dx = width / 2 + 15
    drawLabel(c, layout, {
      anchors: [
        [x - dx, y],
        [x + dx, y],
        [x, y - 20],
        [x, y + 20],
      ],
      lines: [{ text: person.name, font: '700 16px Wynn', height: 16 }],
      color: vermilion,
      halo: paper,
    })
  }
}

type Props = { resource: Resource; selection: Selection; ready: () => void }
function Survey({ resource, selection, ready }: Props) {
  const { map, isLoaded } = useMap()
  const layout = useRef<LabelLayout<Gloss> | null>(null)
  const progress = useRef(1)
  const redraw = useRef<(() => void) | null>(null)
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
  const target = frame(selection, width, height)
  const [longitude, latitude] = lngLat(target.at)
  useFlyToSelection(selection && 'journey' in selection ? { longitude, latitude } : null, {
    focusKey: selection,
    zoom: zoom(target.scale),
    duration: flight,
    mode: 'fly',
    keepVisible: false,
  })

  const journey = selection && 'journey' in selection ? selection.journey : null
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
    // Expose the real map only for local diagnostics (layer and source checks).
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('inspect'))
      Object.assign(map.getContainer(), { atlasMap: map })
    const container = map.getCanvas()
    container.setAttribute('aria-label', 'A map of Middle-earth. Scroll or pinch to zoom, drag to pan.')
    let fitted = true
    const resize = () => {
      const { clientWidth: w, clientHeight: h } = container
      setSize([w, h])
      const start = home(w, h)
      map.setMinZoom(zoom(Math.min(start.scale, Math.max(0.34, w / 2060))))
      if (fitted) map.jumpTo({ center: lngLat(start.at), zoom: zoom(start.scale) })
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
    map.on('movestart', start)
    map.on('resize', resize)
    window.addEventListener('keydown', keys)
    return () => {
      map.off('movestart', start)
      map.off('resize', resize)
      window.removeEventListener('keydown', keys)
    }
  }, [map, isLoaded])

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
    const travel = Math.max(0, ...chapter.legs.filter((l) => !l.far).map((l) => length(l.pts)))
    const duration = travel ? clamp(((travel * target.scale) / 105) * 1000, 4200, 10500) : 0
    const camera = { center: [longitude, latitude] as Point, zoom: zoom(target.scale) }
    const still = reduced()
    const scene = !still && prior?.n === chapter.n - 1 ? chapter.scene : undefined
    const steps: StoryStep[] = [{ durationMs: flight, camera }]
    if (scene) {
      steps.push(
        { durationMs: duration * scene.u, progress: scene.u },
        {
          durationMs: flight,
          camera: { center: lngLat(cameraCentre(scene.at, scene.z, width, true)), zoom: zoom(scene.z) },
        },
        { durationMs: 4500 },
      )
      if (scene.u < 1) steps.push({ durationMs: flight, camera }, { durationMs: duration * (1 - scene.u), progress: 1 })
    } else steps.push({ durationMs: duration, progress: 1 })
    progress.current = 0
    const player = playMapStory(map, {
      steps,
      reducedMotion: still,
      onFrame: (frame) => {
        if (frame.progress === progress.current) return
        progress.current = frame.progress
        redraw.current?.()
      },
    })
    return player.cancel
  }, [map, isLoaded, chapter, longitude, latitude, target.scale, width])

  const drawSheet = useCallback(
    ({ context, view }: DrawingFrame) => {
      resource.land(context, view)
      setScale(view.scale)
      context.canvas.dataset.centre = view.at.map((x) => x.toFixed(2)).join(',')
      context.canvas.dataset.scale = view.scale.toFixed(4)
    },
    [resource],
  )
  const drawInk = useCallback(
    ({ context: ctx, view: v, time }: DrawingFrame) => {
      const labels = createLabelLayout<Gloss>({
        width: v.width,
        height: v.height,
        zoom: v.scale,
        obstacles: [
          {
            x: v.width / 2,
            y: v.height - (chapter ? 76 : 47),
            width: Math.min(v.width - 24, chapter ? 500 : 320),
            height: chapter ? 105 : 48,
          },
          { x: v.width - 77, y: 43, width: 106, height: 39 },
        ],
      })
      if (chapter) drawChapter(ctx, v, chapter, progress.current, labels)
      if (journey && step) {
        const selected = journey.stops[step - 1]
        const samePlace = journey.stops.find(
          (s) => s !== selected && s.minZoom <= v.scale && distance(s.at, selected.at) * v.scale < 8,
        )
        eventLabel(ctx, v, labels, selected, true, samePlace)
        for (const event of journey.stops) {
          if (event !== selected && event !== samePlace && event.minZoom <= v.scale)
            eventLabel(ctx, v, labels, event, false)
        }
      }
      resource.paint(ctx, v, labels)
      layout.current = labels
      const still = reduced()
      return drawDetail(ctx, v, still ? 1000 : time) && !still
    },
    [resource, chapter, journey, step],
  )

  useEffect(() => {
    if (!map || !isLoaded) return
    const hit = (at: Point) => {
      const label = layout.current?.hit(at, 8)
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
      <MapDrawingLayer className="sheet" position="below" coordinates={coordinates} draw={drawSheet} />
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
      keyboard={false}
      pitchWithRotate={false}
      dragRotate={false}
      maxPitch={0}
      touchPitch={false}
      maxBounds={[lngLat([-650, 1950]), lngLat([2650, -700])]}
    >
      <Survey {...props} />
    </GeoMap>
  )
}
