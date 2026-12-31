import { escapeXml } from '@/lib/escapeXml'
import type { SheetArtwork, SheetTarget } from './sheetArtwork'

export interface DrawingLink {
  x: number
  y: number
  w: number
  h: number
  description: string
  url: string
}

interface HitArea {
  cx: number
  cy: number
  radius: number
  left: number
  right: number
  top: number
  bottom: number
  description: string
  url?: string
}

/** Close marks on different pages must not compete for the same click. Split on
 * the axis with more separation, keeping the outer edges and the full cross width.
 * The small gutter survives rounding to PDF points, even for subpixel marks. */
function separate(a: HitArea, b: HitArea) {
  if (a.url === b.url) return
  const dx = Math.abs(a.cx - b.cx)
  const dy = Math.abs(a.cy - b.cy)
  const distance = Math.max(dx, dy)
  if (distance > a.radius + b.radius) return
  const gap = Math.min(0.01, distance / 5)
  if (dx >= dy) {
    const [l, r] = a.cx < b.cx ? [a, b] : [b, a]
    const middle = (l.cx + r.cx) / 2
    l.right = Math.min(l.right, middle - gap)
    r.left = Math.max(r.left, middle + gap)
  } else {
    const [t, u] = a.cy < b.cy ? [a, b] : [b, a]
    const middle = (t.cy + u.cy) / 2
    t.bottom = Math.min(t.bottom, middle - gap)
    u.top = Math.max(u.top, middle + gap)
  }
}

/** Use the same selectable areas on the standalone vector drawing and its PDF. A feature
 * goes to the laboratory value first. The inspector can still open both a log and a lab page.
 * Keep exact coincidences with different sources out of click-through links. */
export function drawingLinks(art: SheetArtwork): DrawingLink[] {
  const result: DrawingLink[] = []
  const positions = new Map<string, HitArea>()
  let cell = 1
  for (const { point, radius, description, certificate, source } of art.targets) {
    const key = point.join(',')
    const earlier = positions.get(key)
    const url = certificate ?? source
    if (earlier) {
      // Reserve an ambiguous point so even its neighbours cannot link over it.
      if (earlier.url !== url) earlier.url = undefined
      continue
    }
    const [cx, cy] = point
    positions.set(key, {
      cx,
      cy,
      radius,
      description,
      url,
      left: cx - radius,
      right: cx + radius,
      top: cy - radius,
      bottom: cy + radius,
    })
    cell = Math.max(cell, 2 * radius)
  }
  // A cell spans the largest target diameter. Only its eight neighbours
  // and earlier points in this cell can overlap a new mark.
  const bins = new Map<string, HitArea[]>()
  for (const area of positions.values()) {
    const i = Math.floor(area.cx / cell),
      j = Math.floor(area.cy / cell)
    for (let x = i - 1; x <= i + 1; x++) {
      for (let y = j - 1; y <= j + 1; y++) {
        const nearby = bins.get(x + ',' + y)
        if (nearby) for (const other of nearby) separate(area, other)
      }
    }
    const key = i + ',' + j
    const bin = bins.get(key)
    if (bin) bin.push(area)
    else bins.set(key, [area])
  }
  for (const { left, right, top, bottom, url, description } of positions.values()) {
    if (!url) continue
    result.push({ x: left, y: top, w: right - left, h: bottom - top, url, description })
  }
  if (art.plan) {
    const [x, y] = art.plan.point
    result.push({ x: x - 80, y: y - 13, w: 160, h: 26, url: art.plan.source, description: 'Open the source plan' })
  }
  if (art.source) {
    const [x, y] = art.sourcePoint
    result.push({ x: x - 145, y: y - 12, w: 290, h: 24, url: art.source, description: 'Open the source page' })
  }
  return result
}

export function linkedDrawing(art: SheetArtwork) {
  const anchors = drawingLinks(art).map(
    ({ x, y, w, h, url, description }) =>
      `<a href="${escapeXml(url)}" target="_blank" rel="noreferrer"><title>${escapeXml(description)}</title><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="transparent" pointer-events="all"/></a>`,
  )
  return art.svg.replace('</svg>', () => anchors.join('') + '</svg>')
}

/** Focus is a temporary preview aid. It never becomes a source mark on the printed sheet. */
export function focusDrawing(art: SheetArtwork, target?: SheetTarget) {
  if (!target) return art.svg
  const [x, y] = target.point,
    r = target.radius + 11
  const ring = `<circle cx="${x}" cy="${y}" r="${r}" fill="none"`
  return art.svg.replace(
    '</svg>',
    `${ring} stroke="#fff" stroke-width="8"/>${ring} stroke="#0054da" stroke-width="4"/></svg>`,
  )
}
