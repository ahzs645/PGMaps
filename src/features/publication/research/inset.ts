// Four-class map inset based on Dai et al. (2023), Remote Sensing 15, 596, Fig. 9.
// https://doi.org/10.3390/rs15030596 (CC BY 4.0). The perspective model is an
// independent fit to the figure. Width and height are in local SVG units.
import { xml } from '../xml'
export type Share = { label: string; value: number; color?: string }
type XY = [number, number]
const pieColors = ['#00ac4e', '#8ecd4e', '#fcb321', '#fc0001']
const tau = 2 * Math.PI
const k = 0.201
const n = (v: number) => +v.toFixed(3)
const point = ([x, y]: XY) => n(x) + ' ' + n(y)
// Azimuth clockwise from north. z=0 is the face, z=1 is the lower rim.
function project(a: number, z = 0, r = 1): XY {
  const c = r * Math.cos(a)
  const d = 1 + k * c + 0.02 * z
  return [359 + (288 * r * Math.sin(a)) / d, 354 + (57.4 * z - 133.35 * c) / d]
}

// Circular arcs project to ellipses. Split arcs to avoid large-arc ambiguity.
function arc(a: number, b: number, z = 0) {
  const h = 1 + 0.02 * z
  const d = h * h - k * k
  const rx = n(288 / Math.sqrt(d)),
    ry = n((133.35 * h + k * 57.4 * z) / d)
  const steps = Math.ceil((4 * Math.abs(b - a)) / tau)
  let path = ''
  for (let i = 1; i <= steps; i++) {
    path += `A${rx} ${ry} 0 0 ${b > a ? 1 : 0} ${point(project(a + ((b - a) * i) / steps, z))}`
  }
  return path
}

function arrow([x, y]: XY, [tx, ty]: XY) {
  const length = Math.hypot(tx - x, ty - y)
  const dx = (tx - x) / length,
    dy = (ty - y) / length
  const p = (d: number, w: number) => point([tx - d * dx - w * dy, ty - d * dy + w * dx])
  const head = Math.min(30, length * 0.48)
  return `M${p(length, 5.2)}L${p(head, 5.2)}L${p(head, 15)}L${tx} ${ty}L${p(head, -15)}L${p(head, -5.2)}L${p(length, -5.2)}Z`
}

/** Four values in ascending class order. Graphics are in an 835 × 820 box. */
export function shareLayout(entries: readonly Share[]) {
  const total = entries.reduce((s, d) => s + d.value, 0)
  if (entries.length !== 4 || !Number.isFinite(total) || total <= 0 || entries.some((d) => d.value < 0))
    throw new Error('Use four nonnegative classes with a positive total.')
  const tangent = Math.acos(-k)
  let a = 0
  return [...entries].reverse().map(({ label, value, color }, i) => {
    const share = value / total
    const b = a + tau * share
    const fill = color ?? pieColors[3 - i]
    if (!/^#[0-9a-f]{6}$/i.test(fill)) throw new Error('Use six-digit hex colours for the inset.')
    const face = share > 0 ? `${share === 1 ? 'M' : 'M359 354L'}${point(project(a))}${arc(a, b)}Z` : ''
    const l = Math.max(a, tangent),
      r = Math.min(b, tau - tangent)
    const wall = r > l ? `M${point(project(l))}${arc(l, r)}L${point(project(r, 1))}${arc(r, l, 1)}Z` : ''
    // Protect a margin inside each sector when moving leaders with the data.
    const inside = (t: number) => Math.max(a + 0.1 * (b - a), Math.min(t, b - 0.1 * (b - a)))
    const angle = [inside(0.103), a + 0.55 * (b - a), inside(2.29), inside(3.43)][i]
    // Keep the upward leader clear of the red sector's outer boundary.
    const tail = project(angle, Number(i > 1), i === 1 && share >= 0.07 && project(a)[0] < 568 ? 0.84 : 1)
    tail[1] += [-6, 0, -1, -9][i]
    const tip: XY = (
      [
        [328, 187],
        [579, 200],
        [644, 580],
        [223, 617],
      ] as XY[]
    )[i]
    const [x, y] = [
      [205, 138],
      [540, 107],
      [700, 638],
      [232, 678],
    ][i]
    const safe =
      share > 0.01 &&
      [angle < 0.32, angle > 0.58 && angle < 1.5, angle > 1.86 && angle < 2.89, angle > 3.23 && angle < 4.18][i]
    a = b
    const rounded = (share * 100).toFixed(2)
    const percent =
      rounded === '0.00' && value > 0 ? '<0.01%' : rounded === '100.00' && value < total ? '>99.99%' : rounded + '%'
    return { fill, face, wall, label, share, percent, x, y, tip, tail, safe }
  })
}

function tint(hex: string, factor: number) {
  return (
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round(parseInt(hex.slice(i, i + 2), 16) * factor)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

/** Inner SVG. Pass a unique prefix if including more than one inset in a document. */
export function classSharePie(entries: readonly Share[], prefix = 'pie', contrast = false) {
  if (!/^[A-Za-z_][\w.-]*$/.test(prefix)) throw new Error('Use a simple SVG identifier.')
  const slices = shareLayout(entries)
  // For severe skew or empty classes fixed leaders would misidentify wedges.
  const arrows = slices.every((s) => s.safe)
  const walls = slices
    .map(({ wall, fill }, i) => {
      if (!wall) return ''
      const id = `${prefix}-rim-${i}`
      const stops = [
        [0, 0.84],
        [0.23, 0.74],
        [0.5, 0.58],
        [0.77, 0.4],
        [1, 0.38],
      ]
        .map(([offset, f]) => `<stop offset="${offset}" stop-color="${tint(fill, f)}"/>`)
        .join('')
      return `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="65" y1="0" x2="653" y2="0">${stops}</linearGradient></defs><path d="${wall}" fill="url(#${id})"/>`
    })
    .join('')
  const faces = slices.map(({ face, fill }) => (face ? `<path d="${face}" fill="${fill}"/>` : '')).join('')
  const notes = slices
    .map(({ fill, label, percent, x, y, tail, tip }, i) => {
      const maxWidth = [294, 335, 238, 390][i]
      const width = Array.from(label).reduce(
        (s, c) =>
          s +
          (/[ilI.,\s]/.test(c)
            ? 0.34
            : /[MW@%mw]/.test(c)
              ? 1.05
              : c.charCodeAt(0) > 0x2fff
                ? 1.1
                : /[A-Z0-9]/.test(c)
                  ? 0.8
                  : 0.67),
        0,
      )
      const font = n(Math.min(68, maxWidth / (0.89 * width)))
      const marker = arrows
        ? `<path d="${arrow(tail, tip)}"/>`
        : `<rect x="${x - 28}" y="${y - 94}" width="56" height="30" fill="${fill}" stroke="#111" stroke-width="2"/>`
      const text = (s: string, dy: number, scale: number, size: number) =>
        `<g transform="translate(${x} ${y + dy}) scale(${scale} 1)"><text x="0" y="0" font-size="${size}" font-weight="400" ${contrast ? 'paint-order="stroke" stroke="white" stroke-width="4" stroke-linejoin="round"' : ''}>${xml(s)}</text></g>`
      return marker + text(label, 0, 0.89, font) + text(percent, 84, 0.87, percent.length > 6 ? 61 : 68)
    })
    .join('')
  return `<g stroke="#fff" stroke-linejoin="round" stroke-width="3">${walls}${faces}</g><g fill="#000" font-family="DejaVu Sans" text-anchor="middle">${notes}</g>`
}
