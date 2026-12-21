import type { LabelBox } from '@pgmaps/geo-toolkit/map/illustration/labels'
import { clamp, distance, screen, type Atlas, type Label, type View } from './model'
import { ink, paper, darkMode } from './terrain'
import { letterMotion, type LetterFrame } from './letterMotion'
import LetterWorker from './lettering.worker?worker&inline'
import type { LetteringSource, LetterSheet, Run } from './lettering.worker'

export type Gloss = { title: string; text?: string }
const placeId = (name: string) => name.replace('-name-', '-').replace(/-name$/, '')

function loadSheet(source: LetteringSource, signal: AbortSignal) {
  return new Promise<LetterSheet>((resolve, reject) => {
    signal.throwIfAborted()
    const worker = new LetterWorker()
    let sheet: LetterSheet | undefined
    signal.addEventListener(
      'abort',
      () => {
        worker.terminate()
        sheet?.bitmap.close()
        sheet?.small.close()
        reject(signal.reason)
      },
      { once: true },
    )
    worker.onerror = (event) => {
      worker.terminate()
      reject(new Error(event.message))
    }
    worker.onmessage = ({ data }: MessageEvent<LetterSheet>) => {
      worker.terminate()
      sheet = data
      resolve(data)
    }
    worker.postMessage(source, source.fontData)
  })
}

function sizeAt(l: Label, z: number) {
  const region = l.style === 'region' || l.style === 'district'
  const base = l.size ?? (region ? 14 : 10) / Math.max(1, l.minZoom)
  // Individual letters laid along the edge of a region have no neighbours
  // within their run, so they can keep the survey's larger display size.
  if (region && l.base && l.text.length === 1) return clamp(base * z * 1.08, 7, 38)
  if (l.base && l.style === 'water' && !l.along) return clamp(base * z * 1.18, 7, 18)
  return clamp(base * z * 1.04, Math.min(7, base * 1.3), region ? 21 : l.style === 'note' ? 14 : 16)
}

export async function typography(atlas: Atlas, fontData: ArrayBuffer[], signal: AbortSignal) {
  const places = atlas.features.filter((f) => f.kind === 'place')
  const labels = atlas.features.filter((f) => f.kind === 'label')
  const translations = new Map<string, Gloss>()
  for (const mark of [...places, ...labels, ...atlas.landmarks]) {
    const name = 'text' in mark ? mark.text : mark.name
    if (!name) continue
    const key = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()
    const entry = atlas.glossary[key]
    if (entry)
      translations.set(name, {
        title: name,
        text: [entry.name, entry.lit].filter(Boolean).join(' · '),
      })
  }
  const runs: Run[] = []
  const ids = new Map<string, number>()
  function register(text: string, face: Run['face'] = 'Wynn', bold = false, spacing = 0, cut = false) {
    const run = { text, face, bold, spacing, cut }
    const key = JSON.stringify(run)
    const existing = ids.get(key)
    if (existing !== undefined) return existing
    const id = runs.push(run) - 1
    ids.set(key, id)
    return id
  }

  const anchors = new Map(places.filter((p) => p.base).map((p) => [p.id.replace(/-mark$/, ''), p]))
  const alternate = new Map(labels.filter((l) => l.of).map((l) => [l.of, l]))
  const towns = labels.flatMap((name) => {
    const place = name.base && anchors.get(placeId(name.id))
    if (!place) return []
    const lines = name.text.split('\n')
    const ids = lines.map((t) => register(t.trim(), name.text.includes('Bridge') ? 'Wynn' : 'Upright'))
    const extra = alternate.get(name.id)
    const secondary = extra && register(extra.text.replace(/\n/g, ' '), 'Upright')
    const side = place.symbol === 'town' && name.text !== 'Hobbiton'
    return [{ name, place, ids, side, extra, secondary }]
  })
  const printed = labels
    .filter((l) => !l.hidden)
    .map((l) => {
      const region = l.style === 'region' || l.style === 'district'
      const spread = Math.max(region ? 0 : -0.04, l.spread ?? (region ? 0.16 : 0.02))
      const along = l.along && l.along.length >= 2
      const text = l.style === 'note' ? l.text.replace(/(.{7,14})\s/g, '$1\n').trim() : l.text
      const ids = along
        ? Array.from(l.text, (g) => register(g, 'Wynn', l.bold))
        : text.split('\n').map((t) => register(t, 'Wynn', l.bold, spread, l.cut === 'over'))
      const town = (l.base || l.of) && anchors.has(placeId(l.of ?? l.id))
      return { l, region, ids, town, along }
    })
  const townNames = new Map(towns.map(({ name, place }) => [place, name.text]))
  const symbols = places
    .filter((p) => !p.hidden)
    .map((p) => ({ p, caption: p.name ?? townNames.get(p), id: p.name ? register(p.name, 'Upright') : undefined }))
  const named = atlas.features
    .filter((f) => f.kind === 'line')
    .flatMap((line) => {
      if (!line.name || line.type === 'journey' || line.base || line.pts.length < 2) return []
      const mid = Math.floor(line.pts.length / 2)
      const [x0, y0] = line.pts[mid - 1],
        [x1, y1] = line.pts[mid]
      return [
        {
          line,
          at: line.pts[mid],
          value: translations.get(line.name),
          id: register(line.name),
          angle: Math.atan((y1 - y0) / (x1 - x0)),
        },
      ]
    })

  const sheet = await loadSheet({ runs, fontData, darkMode }, signal)
  const frame = letterMotion(sheet)
  const sideSize = 14
  const offsets = towns.map(({ ids, side }) =>
    side ? 26 + (Math.max(...ids.map((id) => sheet.sprites[id].advance)) * sideSize) / 2 : 0,
  )
  const run = (id: number, size: number, height = size, alpha = 1) => ({
    sprite: sheet.sprites[id],
    size,
    height,
    alpha,
  })
  function draw(c: CanvasRenderingContext2D, v: View, motion: LetterFrame, shown: ReadonlySet<string>) {
    const z = v.scale
    // Move from the engraved position to the symbol over a zoom interval,
    // not on a particular worker completion or animation frame.
    if (z > 1.5) {
      const u = clamp((z - 1.5) / 0.9)
      const t = u * u * (3 - 2 * u)
      for (const [i, { name, place, ids, side, extra, secondary }] of towns.entries()) {
        if (shown.has(name.text) || shown.has(place.id)) continue
        const [x, y] = screen(v, place.at)
        if (!visible(v, x, y)) continue
        const [px, py] = screen(v, name.at)
        const size = sizeAt(name, z) * (1 - t) + (side ? sideSize : 16) * t
        const rotation = name.rot ?? 0
        const angle = ((rotation * (1 - t) + (side ? clamp(rotation, -5, 5) : 0) * t) * Math.PI) / 180
        const dy = ((ids.length - 1) * size) / 2
        const cx = (px + dy * Math.sin(angle)) * (1 - t) + (x + offsets[i]) * t
        const cy = (py - dy * Math.cos(angle)) * (1 - t) + (y + (side ? 5 : -34) - (ids.length - 1) * 18) * t
        const lines = ids.map((id) => run(id, size, size * (1 - t) + (side ? 15 : 18) * t))
        if (extra && secondary !== undefined && z > extra.minZoom * 0.85) {
          const fade = extra.minZoom ? clamp((z / extra.minZoom - 0.85) / 0.15) : 1
          lines.push(run(secondary, 12, 14, fade * fade * (3 - 2 * fade)))
        }
        motion.caption(
          name,
          place.at,
          lines,
          [
            [cx, cy],
            [x, y - 41],
            [x, y - 25],
            [x, y + 23],
            [2 * x - cx, cy],
          ],
          { value: translations.get(name.text), angle },
        )
      }
    }
    for (const { l, region, ids, town, along } of printed) {
      if ((z > 1.5 && town) || z < l.minZoom * 0.87 || z > (l.maxZoom ?? Infinity)) continue
      const [x, y] = screen(v, l.at)
      if (!along && !visible(v, x, y, 240)) continue
      const alpha =
        (l.minZoom ? clamp((z / l.minZoom - 0.86) * 5) : 1) *
        clamp(3.2 - z / Math.max(1, l.minZoom) / (l.text.length === 1 ? 1 : 4))
      if (alpha < 0.02) continue
      const size = sizeAt(l, z)
      const value = translations.get(l.text)
      if (along && l.along) {
        if (!l.along.some((p) => visible(v, ...screen(v, p), 200))) continue
        const lines = ids.map((id) => run(id, size))
        const widths = lines.map(({ sprite }) => (sprite.advance + Math.max(-0.04, l.spread ?? 0.04)) * size)
        motion.place(
          l,
          l.at,
          { alternatives: [curved(v, l.along, widths, size)], value, alpha, allowClipping: true },
          motion.sprites(lines),
        )
      } else {
        const angle = ((l.rot ?? 0) * Math.PI) / 180
        const dy = ((ids.length - 1) * size) / 2 - (l.base && l.style === 'water' ? size * 0.16 : 0)
        motion.caption(
          l,
          l.at,
          ids.map((id) => run(id, size)),
          [[x + dy * Math.sin(angle), y - dy * Math.cos(angle)]],
          { value, alpha, angle, allowClipping: true, allowOverlap: region || l.text.length === 1 },
        )
      }
    }
    for (const { p, id, caption } of symbols) {
      if (shown.has(p.id) || (caption && shown.has(caption)) || z < p.minZoom * 0.9 || z > (p.maxZoom ?? Infinity))
        continue
      const [x, y] = screen(v, p.at)
      if (!visible(v, x, y)) continue
      c.globalAlpha = 1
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
      if (p.name && id !== undefined) {
        const dx = p.label?.includes('w') ? -1 : p.label?.includes('e') ? 1 : 0
        const dy = p.label?.includes('s') ? 1 : p.label?.includes('n') ? -1 : 0
        const font = clamp(10 * Math.sqrt(z / Math.max(p.minZoom, 1)), 10, 16)
        motion.caption(
          p,
          p.at,
          [run(id, font)],
          [
            [x + dx * (8 + p.name.length * font * 0.26), y + (dy || (!dx ? -1 : 0)) * 13],
            [x, y - 16],
            [x, y + 16],
          ],
          { value: translations.get(p.name) },
        )
      }
    }
    for (const { line, at, id, value, angle } of named) {
      if (z < line.minZoom * 1.5) continue
      const [x, y] = screen(v, at)
      if (!visible(v, x, y, 20)) continue
      motion.caption(
        line,
        at,
        [run(id, 14)],
        [
          [x, y - 12],
          [x, y + 12],
        ],
        { value, angle },
      )
    }
    return motion.finish()
  }
  return { translations, frame, draw }
}
export const visible = (v: View, x: number, y: number, margin = 100) =>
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
function curved(v: View, points: NonNullable<Label['along']>, widths: number[], size: number) {
  const path = points.map((p) => screen(v, p))
  const lengths = [0]
  for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + distance(path[i], path[i - 1]))
  let at = (lengths[lengths.length - 1] - widths.reduce((a, b) => a + b, 0)) / 2
  const boxes: LabelBox[] = []
  let i = 1
  for (let j = 0; j < widths.length; j++) {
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
  return boxes
}
