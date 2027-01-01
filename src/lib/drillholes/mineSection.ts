import { line, n, rect, text, trim } from './plate'
import type { Sheet, XY } from './sheets'

type Frame = { x: number; y: number; w: number; h: number }
type Footprint = { origin: XY; along: XY; across: XY; width: number }

function corners({ origin: [x, y], along: [u, v], across: [a, b], width }: Footprint): XY[] {
  const pts: XY[] = []
  for (const i of [0, width]) for (const j of [-7.3, 7.3]) pts.push([x + i * u + j * a, y + i * v + j * b])
  return pts
}

// Project both label rectangles onto their four axes so a rotated label does not
// displace a neighbour just because their horizontal bounding boxes overlap.
function overlaps(a: Footprint, b: Footprint) {
  const pa = corners(a),
    pb = corners(b)
  return [a.along, a.across, b.along, b.across].every(([u, v]) => {
    const project = ([x, y]: XY) => x * u + y * v
    const A = pa.map(project),
      B = pb.map(project)
    return Math.max(...A) >= Math.min(...B) && Math.max(...B) >= Math.min(...A)
  })
}

/** For one projected hole, label bands on their local normal as in a mine cross section.
 * Multi-hole sections keep the colour key so labels cannot cross adjacent traces. */
export function rockNames(sheet: Sheet, frame: Frame, px: (p: XY) => XY) {
  let svg = '',
    hidden = 0
  const collars = sheet.marks.filter((m) => m.kind === 'collar')
  if (collars.length !== 1) return { svg, hidden }
  const occupied: Footprint[] = []
  // Calculated sections carry one band and one source target per logged interval.
  // Label a continuous run of the same group once, without altering the evidence.
  const bands: Sheet['marks'] = []
  for (const mark of sheet.marks) {
    if (mark.kind !== 'band' || !mark.key) continue
    const prev = bands.at(-1)
    const tip = prev?.points.at(-1)
    if (
      !sheet.source &&
      prev &&
      tip &&
      prev.key === mark.key &&
      tip[0] === mark.points[0][0] &&
      tip[1] === mark.points[0][1]
    ) {
      bands[bands.length - 1] = { ...prev, points: [prev.points[0], mark.points.at(-1)!] }
    } else bands.push(mark)
  }
  const length = (p: XY[]) => Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1])
  bands.sort((a, b) => length(a.points) - length(b.points))
  for (const m of bands) {
    const [x1, y1] = px(m.points[0]),
      [x2, y2] = px(m.points[m.points.length - 1])
    const l = Math.hypot(x2 - x1, y2 - y1)
    if (l < 0.1 || occupied.length >= 100) {
      hidden++
      continue
    }
    const sign = y1 > y2 ? -1 : 1
    const u = ((y2 - y1) * sign) / l,
      v = ((x1 - x2) * sign) / l
    const angle = (Math.atan2(v, u) * 180) / Math.PI
    const label = trim(m.key!, 345, 12)
    const width = label.length * 6.8 + 8
    let placed = false
    for (const side of [1, -1]) {
      for (const f of [0.5, 0.3, 0.7, 0.14, 0.86]) {
        const x = x1 + (x2 - x1) * f + u * side * 11,
          y = y1 + (y2 - y1) * f + v * side * 11
        const area: Footprint = { origin: [x, y], along: [u * side, v * side], across: [-v, u], width }
        if (
          corners(area).some(
            ([a, b]) => a < frame.x + 3 || a > frame.x + frame.w - 3 || b < frame.y + 3 || b > frame.y + frame.h - 3,
          )
        )
          continue
        if (occupied.some((prev) => overlaps(prev, area))) continue
        occupied.push(area)
        svg +=
          `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(angle)})">` +
          text(
            0,
            4,
            label,
            12,
            false,
            side === 1 ? 'start' : 'end',
            'paint-order="stroke" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"',
          ) +
          '</g>'
        placed = true
        break
      }
      if (placed) break
    }
    if (!placed) hidden++
  }
  return { svg, hidden }
}

/** Section ends are independent of their positions read off the plan. Show both, in
 * grid coordinates with north up, with signed offsets even when the points overlap. */
export function planInset(sheet: Sheet, x: number, y: number, w: number) {
  if (!sheet.ends || !sheet.plan) return ''
  const ends = sheet.ends,
    plan = sheet.plan.ends
  const points = [...ends, ...plan]
  const east = points.map((t) => t[0]),
    north = points.map((t) => t[1])
  const left = Math.min(...east),
    right = Math.max(...east),
    bottom = Math.min(...north),
    top = Math.max(...north)
  const factor = Math.max((right - left) / (w - 65), (top - bottom) / 85)
  const pt = ([a, b]: XY): XY => [
    x + w / 2 - 14 + (a - (left + right) / 2) / factor,
    y + 89 + ((top + bottom) / 2 - b) / factor,
  ]
  const labels = sheet.letters ?? ['A', 'B']
  const page = sheet.plan.source.split('=').at(-1)
  const blue = '#125585'
  let svg = text(x, y + 1, 'Plan and section', 18, true) + rect(x, y + 15, w, 135, '#ffffff', '#959595')
  const arrow = x + w - 20
  svg +=
    text(arrow, y + 41, 'N', 13, true, 'middle') +
    line(arrow, y + 51, 0, 26) +
    `<path d="M${n(arrow)} ${y + 48}l-6 15 6-5 6 5Z"/>`
  const [A, B] = ends.map(pt),
    [C, D] = plan.map(pt)
  const segment = (a: XY, b: XY) => `M${n(a[0])} ${n(a[1])}L${n(b[0])} ${n(b[1])}`
  svg += `<path d="${segment(C, D)}" stroke="${blue}" stroke-width="5" stroke-dasharray="8 4" fill="none"/>`
  svg += `<path d="${segment(A, B)}" stroke="#141414" stroke-width="1.8" fill="none"/>`
  for (const [a, b] of [C, D]) svg += rect(a - 4, b - 4, 8, 8, '#fff', blue)
  for (const [i, [a, b]] of [A, B].entries()) {
    svg += `<circle cx="${n(a)}" cy="${n(b)}" r="3.5" fill="#141414"/>`
    svg += text(a, b - 10, labels[i], 13, true, 'middle', 'paint-order="stroke" stroke="#fff" stroke-width="2"')
  }
  svg +=
    line(x + 2, y + 171, 21, 0, 'stroke-width="2"') +
    text(x + 31, y + 176, 'Section', 14) +
    `<path d="M${x + 131} ${y + 171}h24" stroke="${blue}" stroke-width="4" stroke-dasharray="8 4"/>` +
    text(x + 163, y + 176, `Plan · p. ${page}`, 14, false, 'start', `fill="${blue}"`)
  svg += text(x, y + 211, 'Plan minus section (m)', 15, true)
  const fmt = (delta: number) => (delta > 0.005 ? '+' : '') + (Math.abs(delta) < 0.005 ? 0 : delta).toFixed(2)
  for (const [i, [a, b]] of plan.entries()) {
    const dx = a - ends[i][0],
      dy = b - ends[i][1]
    const delta = `${labels[i]}   E ${fmt(dx)}    N ${fmt(dy)}    ${Math.hypot(dx, dy).toFixed(2)} m`
    svg += text(x, y + 237 + i * 23, trim(delta, w, 14), 14)
  }
  return svg
}
