import { scaleBarFor } from '@pgmaps/geo-toolkit/map/map-scale'
import { escapeXml } from '@/lib/escapeXml'
import type { Sheet, XY } from './sheets'

/** One drawing coordinate system, in CSS pixels. Keep the same scale on both axes. */
export interface PlateOptions {
  property: string
  report: string
  figure: number
  title?: string
  /** Defaults to the recommended style in the source data. */
  format?: 'auto' | 'standard' | 'strip' | 'mine'
  labels?: boolean
  grid?: boolean
}
/** Links are separate from artwork so Word and browser rasterization always receive passive SVG. */
export interface SheetTarget {
  index: number
  point: XY
  radius: number
  source?: string
  certificate?: string
  description: string
}
export interface SheetArtwork {
  targets: SheetTarget[]
  source?: string
  sourcePoint: XY
  plan?: { source: string; point: XY }
  width: number
  height: number
  svg: string
  caption: string
  hiddenLabels: number
}

export const n = (a: number) => Number(a.toFixed(3))
export const trim = (label: string, width: number, size: number) => {
  const limit = Math.max(2, Math.floor(width / (size * 0.57)))
  return label.length > limit ? label.slice(0, limit - 1) + '…' : label
}
export const line = (x: number, y: number, dx: number, dy: number, attrs = '') =>
  `<path d="M${n(x)} ${n(y)}l${n(dx)} ${n(dy)}" fill="none" stroke="#161616" ${attrs}/>`
export const rect = (x: number, y: number, w: number, h: number, fill = 'none', stroke = '#161616') =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}" stroke="${stroke}"/>`
export const text = (x: number, y: number, words: string, size = 16, bold = false, align = 'start', attrs = '') =>
  `<text x="${n(x)}" y="${n(y)}" font-size="${size}" font-weight="${bold ? 700 : 400}" text-anchor="${align}" ${attrs}>${escapeXml(words)}</text>`
export function linesOf(s: string, width: number, size: number, limit: number) {
  const result: string[] = []
  for (const word of s.split(/\s+/)) {
    const k = result.length - 1
    if (k < 0 || (result[k].length + 1 + word.length) * size * 0.575 > width) result.push(word)
    else result[k] += ' ' + word
  }
  if (result.length > limit) result[limit - 1] += '…'
  return result.slice(0, limit).map((s) => trim(s, width, size))
}

/** Alternating quarter blocks keep a visible scale when a report scales the page to fit. */
export function scale(x: number, y: number, width: number, metres: number) {
  const bar = scaleBarFor(metres, width - 48)!
  const left = x + (width - bar.pixels) / 2
  return (
    [0, 1, 2, 3]
      .map((i) => rect(left + (i * bar.pixels) / 4, y, bar.pixels / 4, 14, i % 2 ? '#ffffff' : '#111111'))
      .join('') +
    text(left, y - 7, '0', 14, false, 'middle') +
    text(left + bar.pixels, y - 7, bar.label, 14, false, 'middle')
  )
}

export function titleBlock(
  sheet: Sheet,
  { report, property, title, figure }: PlateOptions,
  x: number,
  y: number,
  w: number,
) {
  const center = x + w / 2
  const name = title || sheet.title
  const project = trim(property, w - 24, 18)
  return (
    rect(x, y, w, 172, '#ffffff') +
    text(center, y + 29, project, 18, true, 'middle') +
    line(x, y + 44, w, 0) +
    linesOf(name, w - 22, 17, 2)
      .map((s, i) => text(center, y + 69 + 21 * i, s, 17, true, 'middle'))
      .join('') +
    line(x, y + 102, w, 0) +
    text(x + 10, y + 125, trim(sheet.grid, w - 18, 13), 13) +
    line(x, y + 136, w, 0) +
    text(x + 10, y + 159, trim(`AR ${report}`, w * 0.55, 15), 15, true) +
    line(x + w * 0.62, y + 136, 0, 36) +
    text(x + w * 0.81, y + 159, `Fig. ${figure}`, 15, true, 'middle')
  )
}
