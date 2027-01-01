import { capRatio, sizeAt, smooth, printedCurve, nameOpacity, glossOpacity } from './surveyText'
import { crossingCaption, drawCrossing } from './crossings'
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
  const labels = [...atlas.features.filter((f) => f.kind === 'label'), ...atlas.inscriptions]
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
  for (const l of labels) {
    if (!l.mark) continue
    const place = places.find((p) => p.id === l.mark)
    if (place) anchors.set(placeId(l.id), place)
  }
  const towns = labels.flatMap((name) => {
    const place = name.base && anchors.get(placeId(name.id))
    if (!place || name.omitted || name.hidden) return []
    const lines = (name.display ?? name.text).split('\n')
    const ids = lines.map((t) =>
      register(t, faceOf(name), name.typeface?.weight === 700, (name.typeface?.spread ?? 0) * capRatio(name)),
    )
    const secondary = name.gloss && register(name.gloss.text, faceOf(name), false, 0.034, undefined, true)
    return [{ name, place, ids, secondary }]
  })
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
    .filter((l) => !l.hidden && !l.omitted && !(l.style === 'region' && l.text.length === 1))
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
      const subtitle =
        l.translation && l.gloss
          ? Array.from(l.gloss.text, (g) => register(g, face, false, 0, cut === 'over' ? 'gap' : cut, true))
          : undefined
      const secondary =
        !subtitle && l.gloss
          ? register(l.gloss.text, face, false, 0.034, relief ? 'forest' : undefined, true)
          : undefined
      const path = l.along && l.along.length >= 2 ? printedCurve(l) : undefined
      const text = l.display ?? l.text
      const ids =
        path || l.glyphs
          ? Array.from(text, (g) => register(g, face, bold, 0, cut === 'over' ? 'gap' : cut, fine))
          : text.split('\n').map((t) => register(t, face, bold, spread, cut, fine))
      const town = l.base && anchors.has(placeId(l.id))
      return { l, region, ids, town, path, secondary, subtitle }
    })
  // Straight labels claim their space before the movable names. Give
  // rivers priority over mountain captions where the paths intersect.
  const order = (item: (typeof printed)[number]) => (!item.path ? 0 : item.l.style === 'range' ? 2 : 1)
  printed.sort((a, b) => order(a) - order(b))
  const townNames = new Map(towns.map(({ name, place }) => [place, name.text]))
  const symbols = places
    .filter((p) => !p.hidden && !p.omitted)
    .map((p) => ({
      p,
      caption: p.name ?? townNames.get(p),
      alternate: p.alt
        ? register(p.alt, faceOf(p), false, (p.typeface?.spread ?? 0) * 0.85, undefined, true)
        : undefined,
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
  const boat = new Path2D('M-.42 .24H.42Q.3 .42 0 .4Q-.3 .42 -.42 .24Z M.04 -.36L.32 .16H.04Z')
  boat.rect(-0.03, -0.4, 0.06, 0.64)
  const sheet = await loadSheet({ runs, fontData, darkMode }, signal)
  const frame = letterMotion(sheet)
  const run = (id: number, size: number, height = size, alpha = 1) => ({
    sprite: sheet.sprites[id],
    size,
    height,
    alpha,
  })
  function draw(
    c: CanvasRenderingContext2D,
    v: View,
    motion: LetterFrame,
    shown: ReadonlySet<string>,
    mask?: CanvasRenderingContext2D,
  ) {
    const z = v.scale
    const step = Math.floor(4 * Math.log2(z) + 1e-6)
    if (z > 1.5) {
      for (const { name, place, ids, secondary } of towns) {
        if (shown.has(name.text) || shown.has(name.id) || shown.has(place.id)) continue
        const [x, y] = screen(v, place.at)
        if (!visible(v, x, y, 420)) continue
        const pos = crossingCaption(place, name, v) ?? townPosition(name, x, y, z)
        if (!pos) continue
        const { size, leading, angle, glossSize } = pos
        const lines = ids.map((id) => run(id, size, leading))
        const gloss = glossOpacity(name, z)
        if (secondary !== undefined && gloss > 0) lines.push(run(secondary, glossSize, glossSize * 1.12, gloss))
        motion.caption(
          name,
          place.at,
          lines,
          [
            [pos.x, pos.y],
            [x, y + 23],
            [x, y - 41],
            [x, y - 25],
            [2 * x - pos.x, pos.y],
          ],
          { value: translations.get(name.text), angle, alpha: nameOpacity(name, z), allowOverlap: true },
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
    for (const { p, id, caption, alternate } of symbols) {
      const alpha = nameOpacity(p, z)
      if (shown.has(p.id) || (caption && shown.has(caption)) || alpha < 0.003) continue
      const [x, y] = screen(v, p.at)
      if (!visible(v, x, y)) continue
      c.globalAlpha = alpha
      const size = clamp((5 * z) / Math.max(1, p.minZoom), 2, p.base ? 12 : 10)
      c.fillStyle = ink
      if (p.detailZ) c.globalAlpha *= 1 - smooth(0.9 * p.detailZ, 1.6 * p.detailZ, z)
      if (p.symbol !== 'none' && c.globalAlpha > 0.003 && !drawCrossing(c, p, v, ink, paper, mask)) {
        c.save()
        c.translate(x, y)
        if (p.symbol !== 'harbour') c.rotate(-0.05)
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
        } else if (p.symbol === 'harbour') {
          const unit = (p.unit ?? 10) * Math.min(z, p.limit ?? 1.8)
          if (mask) {
            mask.save()
            mask.translate(x, y)
            mask.scale(unit, unit)
            mask.globalAlpha = c.globalAlpha
            mask.lineJoin = 'round'
            mask.strokeStyle = '#000'
            mask.lineWidth = 0.24
            mask.stroke(boat)
            mask.fill(boat)
            mask.restore()
          }
          c.scale(unit, unit)
          c.fill(boat)
          if (!mask) {
            c.lineWidth = 0.24
            c.lineJoin = 'round'
            c.strokeStyle = paper
            c.stroke(boat)
          }
        } else if (['hamlet', 'village'].includes(p.symbol)) {
          const width = p.symbol === 'hamlet' ? 6 : 9
          c.beginPath()
          c.rect(-width / 2, -0.15 * width, width, 0.6 * width)
          c.moveTo(-width / 2, -0.15 * width)
          c.lineTo(0, -0.57 * width)
          c.lineTo(width / 2, -0.15 * width)
          c.fill()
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
        const dx = p.label?.includes('w') ? -1 : p.label?.includes('e') ? 1 : 0
        const dy = p.label?.includes('s') ? 1 : p.label?.includes('n') ? -1 : 0
        const font = p.cap
          ? Math.min(p.cap * z, p.capLimit ?? 16) / 0.86
          : clamp(10 * Math.sqrt(z / Math.max(p.minZoom, 1)), 10, 16)
        const offset = p.offsets?.[step],
          cap = font * (p.typeface?.ratio ?? 0.86)
        // A place can include a second, smaller name. Anchor both lines
        // on the same side of the symbol even when the survey swaps sides.
        const lines: (ReturnType<typeof run> & { shift?: number })[] = [run(id, font, 1.425 * cap)]
        if (alternate !== undefined) {
          const second = run(alternate, 0.88 * font)
          const side = offset && Math.abs(offset[0]) > 0.2 ? Math.sign(offset[0]) : 0
          const shift = (side * (second.size * second.sprite.advance - font * sheet.sprites[id].advance)) / 2
          lines.push({ ...second, shift })
        }
        motion.caption(
          p,
          p.at,
          lines,
          [
            offset
              ? [x + offset[0] * cap, y + offset[1] * cap]
              : p.symbol === 'none'
                ? [x, y]
                : [x + dx * (8 + p.name.length * font * 0.26), y + (dy || (!dx ? -1 : 0)) * 13],
            [x, y - 16],
            [x, y + 16],
          ],
          { value: translations.get(p.name), alpha, allowOverlap: !!offset },
        )
      }
    }
    for (const { l, region, ids, town, path, secondary, subtitle } of printed) {
      if (shown.has(l.id) || (z > 1.5 && town)) continue
      const [x, y] = screen(v, l.at)
      if (!path && !l.glyphs && !visible(v, x, y, 240)) continue
      const alpha = nameOpacity(l, z)
      if (alpha < 0.003) continue
      const size = sizeAt(l, z)
      const value = translations.get(l.text)
      if (l.extent && (l.extent[0] * z * 1.06 > v.width * 0.65 || l.extent[1] * z * 1.06 > v.height * 0.9)) continue
      if (path || l.glyphs) {
        const lines = ids.map((id) => run(id, size))
        const alpha2 = subtitle && glossOpacity(l, z)
        const advances = lines.map(({ sprite }) => sprite.advance)
        const boxes = path
          ? path(v, advances, size, !!alpha2)
          : l.glyphs!.map(([u, w, angle], i) => {
              const [x, y] = screen(v, [u, w])
              return { x, y: y + size * 0.16, angle, width: lines[i].sprite.advance * size, height: size }
            })
        if (subtitle && l.gloss && alpha2 && boxes.length > lines.length)
          lines.push(...subtitle.map((id) => run(id, size * l.gloss!.ratio, size, alpha2)))
        if (!boxes.length || !boxes.some((b) => visible(v, b.x, b.y))) continue
        const paint = motion.sprites(lines)
        const canSlide = path && !region && !l.clearance && alpha > 0.25
        if (
          motion.place(
            l,
            l.at,
            { alternatives: [boxes], value, alpha, allowClipping: true, allowOverlap: !canSlide },
            paint,
          ) ||
          !canSlide
        )
          continue
        // Search both ways in half-name steps only if the initial position
        // was blocked. Each candidate follows the curve at its new anchor.
        for (let i = 1; i <= 16; i++) {
          const delta = (i % 2 ? 1 : -1) * Math.ceil(i / 2)
          const alternative = path(v, advances, size, !!alpha2, delta)
          if (!alternative.length) continue
          if (motion.place(l, l.at, { alternatives: [alternative], value, alpha }, paint, i)) break
        }
      } else {
        const angle = ((l.rot ?? 0) * Math.PI) / 180
        const leading = size * 1.3 * capRatio(l)
        const dy = ((ids.length - 1) * leading) / 2
        const lines = ids.map((id) => run(id, size, leading))
        const [dx, dyShift] = l.shifts?.[step] ?? [0, 0]
        const gloss = glossOpacity(l, z)
        if (secondary !== undefined && l.gloss && gloss > 0)
          lines.push(run(secondary, size * l.gloss.ratio, leading * l.gloss.ratio, gloss))
        motion.caption(
          l,
          l.at,
          lines,
          [[x + dx * z + dy * Math.sin(angle), y + dyShift * z + size * 0.1 - dy * Math.cos(angle)]],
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
    return motion.finish()
  }
  return { translations, frame, draw }
}
// The printed and close-up anchors change independently of the atlas scale.
// Interpolate their screen-space positions to avoid jumps while zooming.
function townPosition(name: Label, x: number, y: number, z: number) {
  if (!name.town) return null
  const t = clamp(8 * Math.log2(z), 0, name.town.length - 1)
  const a = name.town[Math.floor(t)],
    b = name.town[Math.ceil(t)]
  const [dx, dy, cap, angle] = a.map((v, i) => v + (b[i] - v) * (t % 1))
  const size = cap / capRatio(name)
  return {
    x: x + dx,
    y: y + dy + 0.09 * size,
    size,
    leading: 1.3 * cap,
    angle,
    glossSize: size * (name.gloss?.ratio ?? 0.75),
  }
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
