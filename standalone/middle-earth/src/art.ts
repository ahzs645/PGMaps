import { drawLabel, type LabelLayout, type LabelBox } from '@pgmaps/geo-toolkit/map'
import { asset } from './assets'
import { clamp, distance, screen, type Atlas, type Label, type Place, type View, type Stop } from './model'
import { ink, paper, terrain, vermilion } from './terrain'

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
const placeId = (name: string) => name.replace('-name-', '-').replace(/-name$/, '')
export async function loadAtlas(signal: AbortSignal) {
  const [atlas, art, letters, background] = await Promise.all([
    getJson<Atlas>('/atlas.json', signal),
    getJson<Parameters<typeof terrain>[0]>('/ink.json', signal),
    getJson<{ letters: number[] }>('/letters.json', signal),
    image(asset('/paper.jpg')),
    ...['400 16px Wynn', '700 16px Wynn', '400 16px Upright'].map((face) => document.fonts.load(face)),
  ])
  const land = terrain(
    art,
    letters.letters,
    background,
    atlas.features
      .filter((f) => f.kind === 'area' || f.kind === 'line')
      .filter((f) => f.type !== 'journey')
      .sort((a, b) => Number(a.kind === 'line') - Number(b.kind === 'line')),
  )
  const drawings = await Promise.all(
    atlas.landmarks.map(async ({ at, name, svg }) => {
      const src = svg.replace(/var\(--paper\)/g, paper).replace(/currentColor/g, ink)
      return { at, name, img: await image('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src)) }
    }),
  )
  const places = atlas.features.filter((f) => f.kind === 'place')
  const labels = atlas.features.filter((f) => f.kind === 'label')
  // Printed lettering is spaced for a single scale. At town level, attach
  // names to their survey symbols instead of magnifying the paper offsets.
  const names = new Map(labels.filter((l) => l.base).map((l) => [placeId(l.id), l]))
  const alternate = new Map(labels.filter((l) => l.of).map((l) => [l.of, l]))
  const anchors = new Map(places.filter((p) => p.base).map((p) => [p.id.replace(/-mark$/, ''), p]))
  const named = atlas.features.filter((f) => f.kind === 'line').filter((l) => l.name && l.type !== 'journey' && !l.base)
  const translations = new Map<string, Gloss>()
  for (const mark of [...places, ...labels, ...drawings]) {
    const name = 'text' in mark ? mark.text : mark.name
    if (!name) continue
    const key = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()
    const entry = atlas.glossary[key]
    if (entry) translations.set(name, { title: name, text: [entry.name, entry.lit].filter(Boolean).join(' · ') })
  }
  return {
    atlas,
    land,
    paint(c: CanvasRenderingContext2D, v: View, layout: LabelLayout<Gloss>) {
      if (v.scale > 1.5) {
        for (const [id, place] of anchors) {
          const name = names.get(id)
          if (!name) continue
          const [x, y] = screen(v, place.at)
          if (!visible(v, x, y)) continue
          const lines = name.text.split('\n')
          const side = place.symbol === 'town' && name.text !== 'Hobbiton'
          const size = side ? 16 : 18
          const cx = side ? x + 15 + Math.max(...lines.map((t) => t.length)) * 4 : x
          const cy = side ? y + 7 : y - 34
          const extra = alternate.get(name.id)
          const caption = lines.map((t) => ({
            text: t.trim(),
            font: size + 'px ' + (name.text.includes('Bridge') ? 'Wynn' : 'Upright'),
            height: side ? 15 : 18,
          }))
          if (extra && v.scale >= extra.minZoom)
            caption.push({ text: extra.text.replace(/\n/g, ' '), font: '13px Wynn', height: 14 })
          const top = cy - (lines.length - 1) * 18
          drawLabel(c, layout, {
            anchors: [
              [cx, top],
              [x, y - 25],
              [x, y + 23],
              [2 * x - cx, top],
            ],
            lines: caption,
            color: ink,
            halo: paper,
            value: translations.get(name.text),
          })
        }
      }
      lettering(c, v, labels, places, anchors, layout, translations)
      for (const line of named) {
        if (v.scale < line.minZoom * 1.5) continue
        const mid = Math.floor(line.pts.length / 2)
        const [x, y] = screen(v, line.pts[mid])
        if (!visible(v, x, y, 20)) continue
        const [x0, y0] = line.pts[mid - 1],
          [x1, y1] = line.pts[mid]
        drawLabel(c, layout, {
          anchors: [
            [x, y - 12],
            [x, y + 12],
          ],
          lines: [{ text: line.name!, height: 14, font: '14px Wynn' }],
          angle: Math.atan((y1 - y0) / (x1 - x0)),
          color: ink,
          halo: paper,
          value: translations.get(line.name!),
        })
      }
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
export type Gloss = { title: string; text?: string }
export type Resource = Awaited<ReturnType<typeof loadAtlas>>
const visible = (v: View, x: number, y: number, margin = 100) =>
  x >= -margin && x < v.width + margin && y >= -margin && y < v.height + margin
export function write(
  c: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  bold = false,
  color = ink,
  upright = false,
) {
  c.font = (bold ? '700 ' : '400 ') + size + 'px ' + (upright ? 'Upright' : 'Wynn')
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  c.lineWidth = Math.min(5, size * 0.3)
  c.strokeStyle = paper
  c.fillStyle = color
  c.strokeText(text, x, y)
  c.fillText(text, x, y)
}
function curved(
  c: CanvasRenderingContext2D,
  v: View,
  label: Label,
  size: number,
  layout: LabelLayout<Gloss>,
  value?: Gloss,
) {
  const path = label.along!.map((p) => screen(v, p))
  const lengths = [0]
  for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + distance(path[i], path[i - 1]))
  const glyphs = Array.from(label.text)
  c.font = (label.bold ? '700 ' : '400 ') + size + 'px Wynn'
  const widths = glyphs.map((g) => c.measureText(g).width + (label.spread ?? 0.04) * size)
  let at = (lengths[lengths.length - 1] - widths.reduce((a, b) => a + b, 0)) / 2
  const boxes: LabelBox[] = []
  let i = 1
  for (let j = 0; j < glyphs.length; j++) {
    const mid = at + widths[j] / 2
    while (i < path.length - 1 && lengths[i] < mid) i++
    const a = path[i - 1],
      b = path[i]
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
    const along = mid - lengths[i - 1]
    boxes.push({
      x: a[0] + along * Math.cos(angle),
      y: a[1] + along * Math.sin(angle),
      angle,
      width: Math.max(widths[j], 1),
      height: size,
    })
    at += widths[j]
  }
  if (!layout.place({ alternatives: [boxes], value, allowClipping: true })) return
  boxes.forEach(({ x, y, angle }, index) => {
    c.save()
    c.translate(x, y)
    c.rotate(angle ?? 0)
    write(c, glyphs[index], 0, 0, size, label.bold)
    c.restore()
  })
}
function lettering(
  c: CanvasRenderingContext2D,
  v: View,
  labels: Label[],
  places: Place[],
  anchors: Map<string, Place>,
  layout: LabelLayout<Gloss>,
  translations: Map<string, Gloss>,
) {
  const z = v.scale
  for (const l of labels) {
    if (z > 1.5 && ((l.base && anchors.has(placeId(l.id))) || (l.of && anchors.has(placeId(l.of))))) continue
    if (l.hidden || z < l.minZoom * 0.87 || z > (l.maxZoom ?? Infinity)) continue
    const region = l.style === 'region' || l.style === 'district'
    const baseSize = l.size ?? (region ? 14 : 10) / Math.max(1, l.minZoom)
    const size = clamp(baseSize * z * 1.06, Math.min(7, baseSize * 1.3), region ? 21 : 16)
    const [x, y] = screen(v, l.at)
    c.save()
    c.globalAlpha =
      (l.minZoom ? clamp((z / l.minZoom - 0.86) * 5) : 1) *
      clamp(3.2 - z / Math.max(1, l.minZoom) / (l.text.length === 1 ? 1 : 4))
    if (c.globalAlpha < 0.02) {
      c.restore()
      continue
    }
    const value = translations.get(l.text)
    if (l.along && l.along.length >= 2) {
      if (l.along.some((p) => visible(v, ...screen(v, p), 200))) curved(c, v, l, size, layout, value)
    } else if (visible(v, x, y, 240)) {
      c.letterSpacing = (l.spread ?? (region ? 0.16 : 0.02)) * size + 'px'
      const lines = l.style === 'note' ? l.text.replace(/(.{7,14})\s/g, '$1\n').split('\n') : l.text.split('\n')
      const angle = ((l.rot ?? 0) * Math.PI) / 180
      const dy = ((lines.length - 1) * size) / 2
      drawLabel(c, layout, {
        anchors: [[x + dy * Math.sin(angle), y - dy * Math.cos(angle)]],
        lines: lines.map((text) => ({ text, font: (l.bold ? '700 ' : '400 ') + size + 'px Wynn', height: size })),
        angle,
        value,
        allowClipping: true,
        allowOverlap: region || l.text.length === 1,
        color: ink,
        halo: paper,
      })
    }
    c.restore()
  }
  for (const p of places) {
    if (p.hidden || z < p.minZoom * 0.9 || z > (p.maxZoom ?? Infinity)) continue
    const [x, y] = screen(v, p.at)
    if (!visible(v, x, y)) continue
    const size = clamp((5 * z) / Math.max(1, p.minZoom), 2, p.base ? 12 : 10)
    c.fillStyle = ink
    if (p.symbol !== 'none') {
      c.save()
      c.translate(x, y)
      c.rotate(-0.05)
      if (p.symbol === 'ford' || p.symbol === 'bridge') {
        c.fillRect(-6, -2, 12, 1.5)
        c.fillRect(-6, 1, 12, 1.5)
      } else if (p.symbol === 'peak' || p.symbol === 'hill') {
        c.beginPath()
        c.moveTo(-size, 2)
        c.lineTo(0, -size)
        c.lineTo(size, 2)
        c.fill()
      } else c.fillRect(-size / 2, -size / 2, size, size)
      c.restore()
    }
    if (p.name) {
      const dx = p.label?.includes('w') ? -1 : p.label?.includes('e') ? 1 : 0
      const dy = p.label?.includes('s') ? 1 : p.label?.includes('n') ? -1 : 0
      const font = clamp(10 * Math.sqrt(z / Math.max(p.minZoom, 1)), 10, 16)
      drawLabel(c, layout, {
        anchors: [
          [x + dx * (8 + p.name.length * font * 0.26), y + (dy || (!dx ? -1 : 0)) * 13],
          [x, y - 16],
          [x, y + 16],
        ],
        lines: [{ text: p.name, font: font + 'px Upright', height: font }],
        color: ink,
        halo: paper,
        value: translations.get(p.name),
      })
    }
  }
}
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
  const font = focus ? 17 : 13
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
