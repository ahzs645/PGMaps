/** A straight hole in its dip plane. All dimensions along the trace are measured in metres.
 * The width of the strip and bracket shoulders are just print symbols. */
import { scaleBarFor } from '@pgmaps/geo-toolkit/map/map-scale'
import { escapeXml } from '@/lib/escapeXml'
import { reportPage } from './evidence'
import {
  line,
  linesOf,
  n,
  rect,
  scale,
  text,
  titleBlock,
  trim,
  type PlateOptions,
  type SheetArtwork,
  type SheetTarget,
} from './plate'
import type { Sheet, SheetMark, ProfileInfo, XY } from './sheets'

interface Callout {
  at: number
  label: string
  index: number
  color?: string
}

/** Centre the text on the feature where possible. Keep leader order where thin intervals touch. */
function positions(items: Callout[], length: number) {
  const placed = items.slice(0, Math.floor(length / 17) + 1).sort((a, b) => a.at - b.at)
  const x: number[] = []
  for (const { at } of placed) x.push(Math.max(at, (x.at(-1) ?? -17) + 17))
  for (let i = x.length - 1; i >= 0; i--) x[i] = Math.min(x[i], i === x.length - 1 ? length : x[i + 1] - 17)
  return placed.map((p, i) => ({ ...p, x: x[i] }))
}

export function stripProfile(sheet: Sheet, detail: ProfileInfo, options: PlateOptions): SheetArtwork {
  const end = sheet.marks.find((m) => m.kind === 'trace')?.points[1]
  if (!end) throw Error('Missing profile axis.')
  const length = Math.hypot(...end)
  if (!Number.isFinite(length) || length < 0.01 || length > 100000) throw Error('Check the length of the profile.')
  const dx = end[0] / length,
    dy = -end[1] / length
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI
  const width = 1728,
    height = 1120,
    right = 1320,
    side = width - right - 28
  const along =
    Math.min((1256 - 446 * Math.abs(dy)) / Math.max(dx, 1e-9), (996 - 446 * dx) / Math.max(Math.abs(dy), 1e-9)) - 75
  const unit = along / length,
    x = 668 - (along * dx) / 2,
    y = 555 - (along * dy) / 2
  const point = (a: number, b: number): XY => [n(x + dx * a - dy * b), n(y + dy * a + dx * b)]
  const targets: SheetTarget[] = []
  const rocks: Callout[] = [],
    grades: Callout[] = []
  const link = (m: SheetMark, index: number, a: number, b: number) => {
    const source = reportPage(options.report, m.source),
      certificate = reportPage(options.report, m.certificate)
    if (!source && !certificate) return
    targets.push({
      index,
      point: point(a, b),
      radius: 6,
      source,
      certificate,
      description: [m.label, m.note].filter(Boolean).join(' · ') || m.unit || m.key || m.kind,
    })
  }
  const source = reportPage(options.report, sheet.source)
  const title = options.title || sheet.title
  let s = rect(0, 0, width, height, '#ffffff', 'none') + rect(22, 22, width - 44, height - 44)
  s += `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(angle)})">`
  s += rect(0, -11, along, 22, '#f2f2f2')
  const typical = scaleBarFor(1 / unit, 220)!.meters
  const vertical = (
    x: number,
    y: number,
    contents: string,
    size = 13,
    bold = false,
    anchor = 'start',
    color = '#181818',
  ) => text(x, y, contents, size, bold, anchor, `transform="rotate(-90 ${n(x)} ${n(y)})" fill="${color}"`)
  let ticks = ''
  if (options.grid !== false) {
    for (let depth = typical; depth < length - 17 / unit; depth += typical) {
      const tx = depth * unit
      const label = n(depth) + ' m'
      ticks +=
        rect(tx - 14, 14, 14, Math.min(50, 8 * label.length + 5), '#ffffff', 'none') +
        line(tx, 11, 0, 22, 'stroke-width=".8"') +
        vertical(tx - 3, 17, label, 12, false, 'end')
    }
  }
  s += vertical(-7, -13, '0 m', 14, true) + vertical(along + 16, -13, n(length) + ' m', 14, true)
  const bands: string[] = []
  for (const [i, m] of sheet.marks.entries()) {
    const from = Math.hypot(...m.points[0]) * unit
    if (m.kind === 'band') {
      const to = Math.hypot(...m.points[1]) * unit
      const at = (from + to) / 2
      const label = m.unit || m.key || 'Logged interval'
      bands.push(rect(Math.min(from, to), -11, Math.abs(to - from), 22, '#ffffff'))
      if (options.labels !== false) rocks.push({ at, label, index: i })
      link(m, i, at, 0)
    } else if (m.kind === 'dot') {
      if (m.span) {
        const [a, b] = m.span
        s += rect(a * unit, -30, (b - a) * unit, 19, '#ffffff')
      } else s += line(from, -11, 0, -19)
      if (m.label && options.labels !== false) grades.push({ at: from, index: i, label: m.label, color: m.color })
      link(m, i, from, -21)
    } else if (m.kind === 'collar') link(m, i, 0, 0)
  }
  s += bands.join('')
  let hidden = 0
  for (const [items, sign] of [
    [rocks, 1],
    [grades, -1],
  ] as const) {
    const placed = positions(items, along)
    hidden += items.length - placed.length
    for (const item of placed) {
      const offset = sign === 1 ? 68 : 53
      const end = sign * offset
      const start = sign === 1 ? 11 : -30
      const color = sign === 1 ? '#191919' : (item.color ?? '#181818')
      const [px, py] = point(item.x, end)
      const distance = (p: number, dir: number, low: number, high: number) =>
        Math.abs(dir) < 1e-9 ? Infinity : ((dir > 0 ? high : low) - p) / dir
      const available = Math.min(
        367,
        distance(px, -sign * dy, 58, right - 32),
        distance(py, sign * dx, 64, height - 62),
      )
      const size = Math.max(10, Math.min(13, Math.floor(available / (0.6 * item.label.length))))
      const label = trim(item.label, available - 9, size)
      s += line(item.at, start, item.x - item.at, end - start - 5 * sign, 'stroke-width="0.65"')
      s += vertical(item.x + 4, end, label, size, sign === -1, sign === 1 ? 'end' : 'start', color)
    }
  }
  s += ticks + '</g>'
  const note = sheet.note + (hidden ? ` ${hidden} more labels in the sheet data.` : '')
  const caption = `${title}. ${note}`
  s += text(right + 8, 88, trim(detail.heading, side - 16, 24), 24, true) + line(right + 8, 100, side - 24, 0)
  detail.details.forEach((value, i) => {
    s += text(right + 8, 133 + i * 25, trim(value, side - 26, 15), 15)
  })
  s += text(right + 8, 360, 'ASSAY BRACKETS', 16, true)
  linesOf(detail.columns, side - 20, 16, 3).forEach((value, i) => {
    s += text(right + 8, 391 + i * 20, value, 16)
  })
  s += text(right + 8, 480, 'READING THE PROFILE', 16, true)
  linesOf(note, side - 22, 15, 11).forEach((value, i) => {
    s += text(right + 8, 509 + i * 21, value, 15)
  })
  s +=
    text(right + side / 2, height - 288, 'Scale along the hole', 15, true, 'middle') +
    scale(right + 7, height - 251, side - 14, 1 / unit)
  const sourcePoint: XY = [right + side / 2, height - 222]
  s += text(
    sourcePoint[0],
    sourcePoint[1] + 5,
    source ? `Source · AR ${options.report}, PDF p. ${source.split('=').at(-1)}` : 'Source · local package',
    15,
    false,
    'middle',
  )
  s += titleBlock(sheet, options, right, height - 200, side)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Arial, sans-serif" fill="#101010" role="img"><title>${escapeXml(title)}</title><desc>${escapeXml(caption)}</desc>${s}</svg>`
  return { width, height, svg, targets, caption, hiddenLabels: hidden, source, sourcePoint }
}
