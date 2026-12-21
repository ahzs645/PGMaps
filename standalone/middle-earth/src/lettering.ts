import { capRatio, sizeAt, curved, printedCurve, nameOpacity, glossOpacity, zoomOpacity } from './surveyText'
import { clamp, screen, type Atlas, type Label, type Place, type View } from './model'
import { ink, paper, darkMode } from './terrain'
import { letterMotion, type LetterFrame } from './letterMotion'
import LetterWorker from './lettering.worker?worker&inline'
import type { LetteringSource, LetterSheet, Run } from './lettering.worker'

export type Gloss = { title: string; text?: string }
const faceOf = (name: Label | Place) => (name.typeface?.upright ? 'Upright' : 'Wynn')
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
  function register(
    text: string,
    face: Run['face'] = 'Wynn',
    bold = false,
    spacing = 0,
    cut?: Run['cut'],
    fine = false,
  ) {
    const run = { text, face, bold, spacing, cut, fine }
    const key = JSON.stringify(run)
    const existing = ids.get(key)
    if (existing !== undefined) return existing
    const id = runs.push(run) - 1
    ids.set(key, id)
    return id
  }

  const anchors = new Map(places.filter((p) => p.base).map((p) => [p.id.replace(/-mark$/, ''), p]))
  const towns = labels.flatMap((name) => {
    const place = name.base && anchors.get(placeId(name.id))
    if (!place) return []
    const lines = name.text.split('\n')
    const ids = lines.map((t) => register(t.trim(), faceOf(name), name.typeface?.weight === 700))
    const secondary = name.gloss && register(name.gloss.text, faceOf(name), false, 0.034, undefined, true)
    const side = place.symbol === 'town' && name.text !== 'Hobbiton'
    return [{ name, place, ids, side, secondary }]
  })
  // A second name for a straight range belongs below the primary name.
  // Keep curved translations as separate runs on their own baselines.
  const parents = new Set(labels.filter((l) => !l.along && !l.hidden).map((l) => l.id))
  const aliases = new Map<string, Label[]>()
  for (const l of labels) {
    if (
      !l.of ||
      !parents.has(l.of) ||
      (l.style !== 'range' && l.style !== 'feature') ||
      l.along ||
      l.hidden ||
      anchors.has(placeId(l.of))
    )
      continue
    const group = aliases.get(l.of) ?? []
    group.push(l)
    aliases.set(l.of, group)
  }
  const canopy = new Path2D()
  for (const area of atlas.features) {
    if (area.kind !== 'area' || area.wood !== 0) continue
    area.poly.forEach(([x, y], i) => (i ? canopy.lineTo(x, y) : canopy.moveTo(x, y)))
    canopy.closePath()
  }
  const context = document.createElement('canvas').getContext('2d')!
  // The large region names are surveyed one letter at a time. Check the
  // projected footprint of the whole word so initials never linger alone.
  const initials = new Map<string, Label[]>()
  for (const l of labels) {
    if (l.hidden || l.style !== 'region' || l.text.length !== 1) continue
    const key = l.id.replace(/-\d+(-name)?$/, '')
    const group = initials.get(key) ?? []
    group.push(l)
    initials.set(key, group)
  }
  const words = [...initials.values()].map((group) => {
    const xs = group.map((l) => l.at[0]),
      ys = group.map((l) => l.at[1])
    const pad = (group[0].size ?? 0) * 1.45
    const glyphs = group.map((l) => {
      const cut = l.cut === 'gap' && !context.isPointInPath(canopy, ...l.at) ? undefined : l.cut
      return {
        l,
        id: register(l.text, 'Wynn', l.bold, 0, cut, true),
        fill: cut === 'over' ? register(l.text, 'Wynn', l.bold, 0, 'ink', true) : undefined,
      }
    })
    return { glyphs, width: Math.max(...xs) - Math.min(...xs) + pad, height: Math.max(...ys) - Math.min(...ys) + pad }
  })
  const printed = labels
    .filter(
      (l) =>
        !l.hidden &&
        !l.omitted &&
        !(l.style === 'region' && l.text.length === 1) &&
        !(l.of && aliases.get(l.of)?.includes(l)),
    )
    .map((l) => {
      const region = l.style === 'region' || l.style === 'district'
      const spread = (l.typeface?.spread ?? l.spread ?? (region ? 0.16 : 0.02)) * capRatio(l)
      const face = faceOf(l)
      const bold = l.typeface ? l.typeface.weight === 700 : l.bold
      const fine = l.typeface?.weight === 300
      const within = context.isPointInPath(canopy, ...l.at)
      const relief = within || l.style === 'range' || l.id === 'base-rhov-esgaroth-upon-name'
      const cut = l.clearance
        ? 'ink'
        : l.cut === 'gap' && !within
          ? undefined
          : (l.cut ?? (relief ? 'forest' : undefined))
      const group = aliases.get(l.id)
      const secondary =
        group && l.gloss && register(l.gloss.text, face, false, 0.034, relief ? 'forest' : undefined, true)
      const along = l.along && l.along.length >= 2
      const path = along && l.base ? printedCurve(l) : undefined
      const text = l.style === 'note' ? l.text.replace(/(.{7,14})\s/g, '$1\n').trim() : l.text
      const fill = along && within ? Array.from(l.text, (g) => register(g, face, bold, 0, 'ink', fine)) : undefined
      const ids = along
        ? Array.from(l.text, (g) => register(g, face, bold, 0, fill ? 'over' : l.clearance ? 'ink' : undefined, fine))
        : text.split('\n').map((t) => register(t, face, bold, spread, cut, fine))
      const shades =
        !along && cut === 'forest' && !l.base
          ? text.split('\n').map((t) => register(t, face, bold, spread, 'shade', fine))
          : undefined
      const town = (l.base || l.of) && anchors.has(placeId(l.of ?? l.id))
      const nudge = within && l.base && group && l.style === 'range' ? 0.5 : 0
      return { l, region, ids, town, along, path, secondary, fill, shades, nudge }
    })
  const townNames = new Map(towns.map(({ name, place }) => [place, name.text]))
  const symbols = places
    .filter((p) => !p.hidden && !p.omitted)
    .map((p) => ({
      p,
      caption: p.name ?? townNames.get(p),
      id: p.name
        ? register(
            p.name,
            faceOf(p),
            p.typeface?.weight === 700,
            (p.typeface?.spread ?? 0) * 0.86,
            undefined,
            p.typeface?.weight === 300,
          )
        : undefined,
    }))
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
      for (const [i, { name, place, ids, side, secondary }] of towns.entries()) {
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
        const gloss = glossOpacity(name, z)
        if (secondary !== undefined && gloss > 0) lines.push(run(secondary, 12, 14, gloss))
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
    for (const { l, region, ids, town, along, path, secondary, fill, shades, nudge } of printed) {
      if (z > 1.5 && town) continue
      const [x, y] = screen(v, l.at)
      if (!along && !visible(v, x, y, 240)) continue
      const alpha = nameOpacity(l, z)
      if (alpha < 0.003) continue
      const size = sizeAt(l, z)
      const value = translations.get(l.text)
      if (along && l.along) {
        const lines = ids.map((id) => run(id, size))
        const advances = lines.map(({ sprite }) => sprite.advance)
        const boxes = path ? path(v, advances, size) : curved(v, l, advances, size)
        if (!boxes.length) continue
        const outlines = motion.sprites(lines)
        const inkPass = fill && motion.sprites(fill.map((id) => run(id, size)))
        motion.place(
          l,
          l.at,
          {
            alternatives: [boxes],
            value,
            alpha,
            allowClipping: true,
            allowOverlap: region || l.bold || !l.base || l.fraction !== undefined,
          },
          (c, b) => {
            inkPass?.(c, b)
            outlines(c, b)
          },
        )
      } else {
        const angle = ((l.rot ?? 0) * Math.PI) / 180
        const leading = size * 1.3 * capRatio(l)
        const dy = ((ids.length - 1) * leading) / 2
        const lines = ids.map((id, i) => ({
          ...run(id, size, leading),
          ...(shades && { shade: sheet.sprites[shades[i]] }),
        }))
        const shift = nudge * (l.size ?? 0) * z * clamp((1.7 - z) / 0.5)
        const gloss = glossOpacity(l, z)
        if (secondary !== undefined && l.gloss && gloss > 0)
          lines.push(run(secondary, size * l.gloss.ratio, leading * l.gloss.ratio, gloss))
        const place = town && anchors.get(placeId(l.id))
        let offset =
          place && place.symbol === 'town' && l.at[0] > place.at[0] && ids.length > 1
            ? (lines[0].sprite.advance * size) / 2
            : 0
        // In the northern inset the labels flank the Long Lake and the peak.
        // Keep these callouts clear of the mountain at the capped text size.
        let rise = 0
        if (l.id === 'base-rhov-the-lonely-name') {
          offset = size * 3.6
          rise = size * 2
        } else if (l.id === 'base-rhov-esgaroth-upon-name') {
          offset = -size * 2.9
          rise = size * 1.35
        }
        motion.caption(
          l,
          l.at,
          lines,
          [[x + offset + dy * Math.sin(angle), y + rise + size * 0.1 + shift - dy * Math.cos(angle)]],
          {
            value,
            alpha,
            angle,
            allowClipping: true,
            allowOverlap: region || !!l.clearance || secondary !== undefined || (l.base && l.text.includes('\n')),
          },
        )
      }
    }
    for (const { glyphs, width, height } of words) {
      const first = glyphs[0].l
      if (
        z < first.minZoom ||
        z > (first.maxZoom ?? Infinity) ||
        width * z * 1.06 > 0.65 * v.width ||
        height * z * 1.06 > 0.9 * v.height
      )
        continue
      const alpha = nameOpacity(first, z)
      if (alpha < 0.003) continue
      const boxes = glyphs.map(({ l, id }) => {
        const [x, y] = screen(v, l.at),
          size = sizeAt(l, z)
        return {
          x,
          y: y + size * 0.1,
          angle: ((l.rot ?? 0) * Math.PI) / 180,
          width: size * sheet.sprites[id].advance,
          height: size,
        }
      })
      if (!boxes.some(({ x, y }) => visible(v, x, y))) continue
      const paint = motion.sprites(glyphs.map(({ l, id }) => run(id, sizeAt(l, z))))
      // Destination-over paints front to back. Lay all the ink down before
      // any halos so the outlines cannot obscure neighbouring letters.
      const inkPass =
        glyphs[0].fill === undefined
          ? undefined
          : motion.sprites(glyphs.map(({ l, id, fill }) => run(fill ?? id, sizeAt(l, z))))
      motion.place(
        first,
        first.at,
        { alternatives: [boxes], alpha, allowClipping: true, allowOverlap: true },
        (c, boxes) => {
          inkPass?.(c, boxes)
          paint(c, boxes)
        },
      )
    }
    for (const { p, id, caption } of symbols) {
      const alpha = nameOpacity(p, z)
      if (shown.has(p.id) || (caption && shown.has(caption)) || alpha < 0.003) continue
      const [x, y] = screen(v, p.at)
      if (!visible(v, x, y)) continue
      c.globalAlpha = alpha
      const size = clamp((5 * z) / Math.max(1, p.minZoom), 2, p.base ? 12 : 10)
      c.fillStyle = ink
      if (p.symbol !== 'none') {
        c.save()
        c.translate(x, y)
        c.rotate(-0.05)
        if (p.id === 'base-rhov-erebor-peak') {
          // The overview contains this mark. At closer scales it is a group
          // of shaded summits with the river leaving the foot of the peak.
          c.globalAlpha = clamp((z - 1.05) / 0.65) * (1 - clamp((z - 16) / 3))
          const width = Math.min(36 * z, 84)
          c.translate(0, 7.4 * z)
          c.scale(width / 100, width / 100)
          // This layer draws front to back, including the two faces of each peak.
          for (const [left, right, peak, top, base] of [
            [-50, 4, -24, -27, -2.5],
            [-6, 50, 24, -30, -2.5],
            [-34, 34, 0, -52, 0],
            [-54, -14, -34, -15, 4],
            [14, 55, 36, -16, 4],
          ].reverse()) {
            c.beginPath()
            c.moveTo(peak, base)
            c.lineTo(peak, top)
            c.lineTo(right, base)
            c.fillStyle = ink
            c.fill()
            c.beginPath()
            c.moveTo(left, base)
            c.lineTo(peak, top)
            c.lineTo(right, base)
            c.closePath()
            c.fillStyle = paper
            c.strokeStyle = ink
            c.lineWidth = 1.5
            c.fill()
            c.stroke()
          }
        } else if (p.symbol === 'fortress') {
          const r = size * 0.46
          c.beginPath()
          c.arc(0, 0, r * 0.6, 0, Math.PI * 2)
          c.fill()
          c.beginPath()
          c.arc(0, 0, r, 0, Math.PI * 2)
          c.lineWidth = 1.7
          c.strokeStyle = ink
          c.stroke()
          c.fillStyle = paper
          c.fill()
        } else if (p.symbol === 'ford' || p.symbol === 'bridge') {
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
      c.globalAlpha = 1
      if (p.name && id !== undefined) {
        if (p.symbol === 'none') {
          const size = p.cap ? Math.min(p.cap * z, p.capLimit ?? 16) / 0.86 : clamp((10.5 * z) / p.minZoom, 10, 18)
          motion.caption(p, p.at, [run(id, size)], [[x, y]], { value: translations.get(p.name), alpha })
          continue
        }
        const dx = p.label?.includes('w') ? -1 : p.label?.includes('e') ? 1 : 0
        const dy = p.label?.includes('s') ? 1 : p.label?.includes('n') ? -1 : 0
        const font = p.cap
          ? Math.min(p.cap * z, p.capLimit ?? 16) / 0.86
          : clamp(10 * Math.sqrt(z / Math.max(p.minZoom, 1)), 10, 16)
        motion.caption(
          p,
          p.at,
          [run(id, font)],
          [
            [x + dx * (8 + p.name.length * font * 0.26), y + (dy || (!dx ? -1 : 0)) * 13],
            [x, y - 16],
            [x, y + 16],
          ],
          { value: translations.get(p.name), alpha },
        )
      }
    }
    for (const { line, at, id, value, angle } of named) {
      const alpha = 0.94 * zoomOpacity(line, z)
      if (alpha < 0.003) continue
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
        { value, angle, alpha },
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
