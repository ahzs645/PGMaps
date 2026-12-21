import { drawLabel, type LabelLayout } from '@pgmaps/geo-toolkit/map'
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
  if (!res.ok || !res.headers.get('content-type')?.includes('json')) throw Error('Missing ' + path)
  return res.json()
}
async function image(src: string) {
  const img = new Image()
  img.src = src
  await img.decode()
  return img
}
export async function loadAtlas(signal: AbortSignal) {
  const [atlas, plate, texture, peaks, trees, detail, fontData] = await Promise.all([
    getJson<Atlas>('/atlas.json', signal),
    image(asset('/overview.png')),
    image(asset('/paper.jpg')),
    image(asset('/relief.png')),
    image(asset('/woods.png')),
    image(asset('/detail.webp')),
    Promise.all(
      ['WynnBook', 'WynnBold', 'WynnUprightBook', 'WynnFine'].map(async (name) => {
        const res = await fetch(asset('/' + name + '.woff2'), { signal })
        if (!res.ok) throw Error('Missing ' + name)
        return res.arrayBuffer()
      }),
    ),
    ...['400 16px Wynn', '700 16px Wynn', '400 16px Upright'].map((face) => document.fonts.load(face)),
  ])
  const [background, relief, woods, overview, plates] = await Promise.all(
    [texture, peaks, trees, plate, detail].map((img) => createImageBitmap(img)),
  )
  const measure = document.createElement('canvas').getContext('2d')!
  const source: TerrainSource = {
    overview,
    plates,
    seas: atlas.features.flatMap((label) => {
      if (
        label.kind !== 'label' ||
        !label.base ||
        label.style !== 'water' ||
        (!label.along && !label.text.includes('\n')) ||
        (label.along && !label.bold)
      )
        return []
      measure.font = (label.bold ? '700' : '400') + ' 32px Wynn'
      const pieces = label.along ? Array.from(label.text) : label.text.split('\n')
      return [{ label, advances: pieces.map((text) => measure.measureText(text).width / 32) }]
    }),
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
  const land = workerLayer(signal, new TerrainWorker(), source, [background, relief, woods, overview, plates])
  const illustrations = Promise.all(
    atlas.landmarks.map(async ({ svg, ...mark }) => {
      const src = svg.replace(/var\(--paper\)/g, paper).replace(/currentColor/g, ink)
      return { ...mark, img: await image('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src)) }
    }),
  )
  const [surface, drawings, names] = await Promise.all([land, illustrations, typography(atlas, fontData, signal)])
  const { translations } = names
  return {
    atlas,
    land: surface,
    maxZoom: surveyZoomLimit(atlas),
    names,
    landmarks(c: CanvasRenderingContext2D, v: View, layout: LabelLayout<Gloss>) {
      const shown = new Set<string>()
      for (const { at, img, name, place, scale = 1, grow = 0, zMin, zMax } of drawings) {
        const [x, y] = screen(v, at)
        const bridge = name.includes('Bridge')
        const start = zMin ? zMin * 1.35 : bridge ? 10 : 16
        if (v.scale <= start || v.scale >= (zMax ?? Infinity)) continue
        const size = 72 * scale * (clamp(v.scale, 8, 128) / 8) ** (0.16 + grow)
        if (!visible(v, x, y, size)) continue
        c.globalAlpha = clamp((v.scale - start) / 3)
        if (c.globalAlpha > 0.5) {
          if (place) shown.add(place)
          shown.add(name)
        }
        c.drawImage(img, x - size / 2, y - size * (200 / 240), size, size)
        const value = translations.get(name) ?? { title: name }
        layout.place({
          alternatives: [[{ x, y: y - size / 3, width: size, height: size }]],
          allowOverlap: true,
          allowClipping: true,
          value,
        })
        drawLabel(c, layout, {
          anchors: [[x, y + size / 6 + 18]],
          lines: [{ text: name, font: '700 14px Wynn', height: 14 }],
          allowOverlap: true,
          allowClipping: true,
          color: ink,
          halo: paper,
          value,
        })
        c.globalAlpha = 1
      }
      return shown
    },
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
