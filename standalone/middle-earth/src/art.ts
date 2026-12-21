import { drawLabel, type LabelLayout } from '@pgmaps/geo-toolkit/map'
import { asset } from './assets'
import { clamp, screen, type Atlas, type View, type Stop } from './model'
import { ink, paper, darkMode, type Ink, vermilion } from './terrain'
import { workerLayer } from './background'
import TerrainWorker from './terrain.worker?worker&inline'
import type { TerrainSource } from './terrain'
import LetterWorker from './lettering.worker?worker&inline'
import type { LetteringSource } from './lettering.worker'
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
  const [atlas, art, letters, texture, peaks, trees, fontData] = await Promise.all([
    getJson<Atlas>('/atlas.json', signal),
    getJson<Ink>('/ink.json', signal),
    getJson<{ letters: number[] }>('/letters.json', signal),
    image(asset('/paper.jpg')),
    image(asset('/relief.png')),
    image(asset('/woods.png')),
    Promise.all(
      ['WynnBook', 'WynnBold', 'WynnUprightBook'].map(async (name) => {
        const res = await fetch(asset('/' + name + '.woff2'), { signal })
        if (!res.ok) throw Error('Missing ' + name)
        return res.arrayBuffer()
      }),
    ),
    ...['400 16px Wynn', '700 16px Wynn', '400 16px Upright'].map((face) => document.fonts.load(face)),
  ])
  const [background, relief, woods] = await Promise.all([texture, peaks, trees].map((img) => createImageBitmap(img)))
  const source: TerrainSource = {
    art,
    letters: letters.letters,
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
  const land = workerLayer(signal, new TerrainWorker(), source, [background, relief, woods], true)
  const illustrations = Promise.all(
    atlas.landmarks.map(async ({ at, name, svg }) => {
      const src = svg.replace(/var\(--paper\)/g, paper).replace(/currentColor/g, ink)
      return { at, name, img: await image('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src)) }
    }),
  )
  const lettering: LetteringSource = { atlas, fontData, darkMode }
  const [surface, drawings, names] = await Promise.all([
    land,
    illustrations,
    workerLayer(signal, new LetterWorker(), lettering, fontData, false),
  ])
  const { translations } = typography(atlas)
  return {
    atlas,
    land: surface,
    names,
    landmarks(c: CanvasRenderingContext2D, v: View, layout: LabelLayout<Gloss>) {
      if (v.scale > 11)
        for (const { at, img, name } of drawings) {
          const [x, y] = screen(v, at)
          const bridge = name.includes('Bridge')
          if (!bridge && v.scale < 17) continue
          const size = clamp(v.scale * 5, 60, 160)
          if (!visible(v, x, y, size)) continue
          c.globalAlpha = clamp((v.scale - (bridge ? 10 : 16)) / 3)
          c.drawImage(img, x - size / 2, y - size * 0.76, size, size)
          const value = translations.get(name) ?? { title: name }
          layout.place({
            alternatives: [[{ x, y: y - size * 0.26, width: size, height: size }]],
            allowOverlap: true,
            allowClipping: true,
            value,
          })
          drawLabel(c, layout, {
            anchors: [[x, y + size * 0.32]],
            lines: [{ text: name, font: '700 14px Wynn', height: 14 }],
            allowOverlap: true,
            allowClipping: true,
            color: ink,
            halo: paper,
            value,
          })
          c.globalAlpha = 1
        }
    },
  }
}
export type Resource = Awaited<ReturnType<typeof loadAtlas>>
export function eventLabel(
  c: CanvasRenderingContext2D,
  v: View,
  layout: LabelLayout<Gloss>,
  stop: Stop,
  focus: boolean,
  other?: Stop,
) {
  const [x, y] = screen(v, stop.at)
  if (!visible(v, x, y, 8)) return
  c.save()
  c.globalAlpha = focus ? 1 : 0.62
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
  const split = !!date && (vertical || titleWidth + dateWidth + 8 > Math.max(left, right))
  const width = split ? Math.max(titleWidth, dateWidth) : titleWidth + (date ? dateWidth + 8 : 0)
  const minWidth = split ? width * 0.82 : width
  const side = vertical ? 0 : minWidth <= left ? -1 : minWidth <= right ? 1 : 0
  const span = Math.min(width, side < 0 ? left : side > 0 ? right : v.width - 2 * margin)
  const cx = side ? x + side * (span / 2 + gap) : clamp(x, span / 2 + margin, v.width - span / 2 - margin)
  const cy = side ? y - (split ? 0 : 3) : y + (stop.label?.includes('s') ? 31 : split ? -46 : -31)
  const value = { title: stop.title, text: stop.text }
  const placed = layout.place({
    alternatives: [[{ x: cx, y: cy + (split ? 8 : 0), width: span, height: split ? 32 : font }]],
    value,
    allowOverlap: focus,
    allowClipping: focus,
  })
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
  c.strokeStyle = c.fillStyle = vermilion
  c.beginPath()
  c.arc(x, y, focus ? 15 : 3, 0, 2 * Math.PI)
  if (focus) c.stroke()
  else c.fill()
  write(c, stop.title, cx - (split || !date ? 0 : dateWidth / 2 + 4), cy, (font * span) / width, focus, vermilion)
  if (date)
    write(
      c,
      date,
      cx + (split ? 0 : titleWidth / 2 + 4),
      cy + (split ? 16 : 0),
      (dateSize * span) / width,
      false,
      vermilion,
    )
  if (other && side && !split) {
    c.globalAlpha = 0.6
    const text = [other.title, other.date].filter(Boolean).join('  ')
    const otherWidth = measure(text, 14)
    if (otherWidth <= (side < 0 ? left : right))
      drawLabel(c, layout, {
        anchors: [[x + side * (otherWidth / 2 + gap), cy + 19]],
        lines: [{ text, font: '14px Wynn', height: 14 }],
        value: { title: other.title, text: other.text },
        color: vermilion,
        halo: paper,
      })
  }
  c.restore()
}
