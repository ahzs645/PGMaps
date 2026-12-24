import { createLandmarks } from './crossings'
import { riverCurrent } from './current'
import { type LabelLayout } from '@pgmaps/geo-toolkit/map'
import { surveyFonts } from './surveyText'
import { asset } from './assets'
import { clamp, screen, surveyZoomLimit, type Atlas, type View, type Stop } from './model'
import { ink, paper, darkMode, vermilion } from './terrain'
import type { LetterFrame } from './letterMotion'
import { workerLayer } from './background'
import TerrainWorker from './terrain.worker?worker&inline'
import type { TerrainSource } from './terrain'
import { visible, write, typography, type Gloss } from './lettering'
export type { Gloss } from './lettering'
export { write } from './lettering'

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(asset(path), { signal })
  const type = res.headers.get('content-type') ?? ''
  if (!res.ok || !/json|gzip/.test(type)) throw Error('Missing ' + path)
  // The single-file build embeds the survey compressed.
  if (type.includes('gzip')) return new Response(res.body!.pipeThrough(new DecompressionStream('gzip'))).json()
  return res.json()
}
async function image(src: string) {
  const img = new Image()
  img.src = src
  await img.decode()
  return img
}
// Decoding an <img> into a bitmap blocks the page. A blob decodes off it.
async function bitmap(path: string, signal: AbortSignal) {
  const res = await fetch(asset(path), { signal })
  if (!res.ok) throw Error('Missing ' + path)
  return createImageBitmap(await res.blob())
}
export async function loadAtlas(signal: AbortSignal) {
  const pictures = Promise.all(
    ['/paper.jpg', '/relief.png', '/woods.png', '/overview.png', '/detail.webp'].map((path) => bitmap(path, signal)),
  )
  // The lettering needs no pictures. A failed one is reported below.
  pictures.catch(() => {})
  const [atlas, fontData] = await Promise.all([
    getJson<Atlas>('/atlas.json', signal),
    Promise.all(
      surveyFonts.map(async ([name]) => {
        const res = await fetch(asset('/' + name + '.woff2'), { signal })
        if (!res.ok) throw Error('Missing ' + name)
        return res.arrayBuffer()
      }),
    ),
    ...['400 16px Wynn', '700 16px Wynn', '400 16px Upright'].map((face) => document.fonts.load(face)),
  ])
  const lettering = typography(atlas, fontData, signal)
  lettering.catch(() => {})
  const [background, relief, woods, overview, plates] = await pictures
  // A million packed numbers clone slowly as plain arrays. Hand their
  // buffers to the terrain worker instead. The page never reads them. A
  // specimen index can use 36 bits, so 32-bit integers are too small.
  const packed: Transferable[] = []
  for (const area of atlas.features)
    if (area.kind === 'area' && area.samples) {
      const samples = Float64Array.from(area.samples)
      packed.push(samples.buffer)
      area.samples = samples
    }
  const source: TerrainSource = {
    overview,
    plates,
    seas: atlas.features
      .filter((f) => f.kind === 'label' || f.kind === 'place')
      .filter((l) => !l.hidden && !l.omitted && l.clearance),
    survey: atlas.overview,
    background,
    features: atlas.features
      .filter((f) => f.kind === 'area' || f.kind === 'line')
      .filter((f) => f.type !== 'journey')
      .sort((a, b) => Number(a.kind === 'line') - Number(b.kind === 'line')),
    atlas: relief,
    woods,
    ratios: atlas.peakRatios,
    dark: darkMode,
  }
  const land = workerLayer(signal, new TerrainWorker(), source, [
    background,
    relief,
    woods,
    overview,
    plates,
    ...packed,
  ])
  const illustrations = Promise.all(
    atlas.landmarks.map(async ({ svg, ...mark }) => {
      const src = svg.replace(/var\(--paper\)/g, paper).replace(/currentColor/g, ink)
      return { ...mark, img: await image('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src)) }
    }),
  )
  const [surface, drawings, names] = await Promise.all([land, illustrations, lettering])
  const { translations } = names
  return {
    atlas,
    land: surface,
    maxZoom: surveyZoomLimit(atlas),
    names,
    current: riverCurrent(atlas.features),
    landmarks: createLandmarks(drawings, translations, ink, paper),
  }
}
export type Resource = Awaited<ReturnType<typeof loadAtlas>>
export function eventLabel(
  c: CanvasRenderingContext2D,
  v: View,
  layout: LabelLayout<Gloss>,
  motion: LetterFrame,
  stop: Stop,
  focus: boolean,
  other?: Stop,
) {
  const [x, y] = screen(v, stop.at)
  if (!visible(v, x, y, 8)) return
  c.save()
  const font = focus ? (v.width < 640 ? 17 : 18) : 13
  const gap = 16
  const margin = 12
  const dateSize = focus ? 14 : 12
  const date = stop.date ?? ''
  const measure = (text: string, size: number, bold = false) => {
    c.font = (bold ? '700 ' : '400 ') + size + 'px Wynn'
    return c.measureText(text).width
  }
  const titleWidth = measure(stop.title, font, focus)
  const dateWidth = measure(date, dateSize)
  const left = x - gap - margin,
    right = v.width - x - gap - margin
  const vertical = stop.label === 'n' || stop.label === 's'
  const split = !!date && ((focus && !other) || vertical || titleWidth + dateWidth + 8 > Math.max(left, right))
  const width = split ? Math.max(titleWidth, dateWidth) : titleWidth + (date ? dateWidth + 8 : 0)
  const minWidth = split ? width * 0.82 : width
  const side = vertical ? 0 : minWidth <= left ? -1 : minWidth <= right ? 1 : 0
  const span = Math.min(width, side < 0 ? left : side > 0 ? right : v.width - 2 * margin)
  const cx = side ? x + side * (span / 2 + gap) : clamp(x, span / 2 + margin, v.width - span / 2 - margin)
  const cy = side ? y - (split ? 0 : 3) : y + (stop.label?.includes('s') ? 31 : split ? -46 : -31)
  const value = { title: stop.title, text: stop.text }
  // Stacked dates share the title's edge nearest the event marker.
  const aligned = (lineWidth: number) => (-side * (span - (lineWidth * span) / width)) / 2
  const placed = motion.place(
    'stop-' + stop.id + '-' + side + '-' + split,
    stop.at,
    {
      alternatives: [[{ x: cx, y: cy + (split ? 8 : 0), width: span, height: split ? 32 : font }]],
      value,
      allowOverlap: focus,
      allowClipping: focus,
      alpha: focus ? 1 : 0.62,
    },
    (context, [box]) => {
      const cy = box.y - (split ? 8 : 0)
      write(
        context,
        stop.title,
        box.x + (split ? aligned(titleWidth) : date ? -dateWidth / 2 - 4 : 0),
        cy,
        (font * span) / width,
        focus,
        vermilion,
      )
      if (date)
        write(
          context,
          date,
          box.x + (split ? aligned(dateWidth) : titleWidth / 2 + 4),
          cy + (split ? 16 : 0),
          (dateSize * span) / width,
          false,
          vermilion,
        )
    },
  )
  if (!placed) {
    c.restore()
    return
  }
  layout.place({
    alternatives: [[{ x, y, width: focus ? 30 : 8, height: focus ? 30 : 8 }]],
    value,
    allowOverlap: true,
    allowClipping: true,
  })
  c.globalAlpha = focus ? 1 : 0.62
  c.lineWidth = 1
  c.strokeStyle = c.fillStyle = vermilion
  c.beginPath()
  c.arc(x, y, focus ? 15 : 3, 0, 2 * Math.PI)
  if (focus) c.stroke()
  else c.fill()
  if (other && side && !split) {
    const text = [other.title, other.date].filter(Boolean).join('  ')
    const otherWidth = measure(text, 14)
    if (otherWidth <= (side < 0 ? left : right))
      motion.place(
        other,
        other.at,
        {
          alternatives: [[{ x: x + side * (otherWidth / 2 + gap), y: cy + 19, width: otherWidth, height: 14 }]],
          alpha: 0.6,
          value: { title: other.title, text: other.text },
        },
        (context, [box]) => write(context, text, box.x, box.y, 14, false, vermilion),
      )
  }
  c.restore()
}
