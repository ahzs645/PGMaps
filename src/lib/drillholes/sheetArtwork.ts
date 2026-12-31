import { scaleBarFor } from '@pgmaps/geo-toolkit/map/map-scale'
import { escapeXml } from '@/lib/escapeXml'
import { reportPage } from './evidence'
import type { Sheet, SheetMark, XY } from './sheets'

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
import { planInset, rockNames } from './mineSection'
import { stripProfile } from './stripProfile'
export type { PlateOptions, SheetArtwork, SheetTarget } from './plate'

type Box = { x: number; y: number; w: number; h: number }
function project(sheet: Sheet, box: Box, minimumScale = 0) {
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity
  for (const m of sheet.marks)
    for (const [x, y] of m.points) {
      x0 = Math.min(x, x0)
      x1 = Math.max(x, x1)
      y0 = Math.min(y, y0)
      y1 = Math.max(y, y1)
    }
  if (sheet.ends && sheet.kind === 'section') {
    const [a, b] = sheet.ends
    x0 = Math.min(0, x0)
    x1 = Math.max(x1, Math.hypot(b[0] - a[0], b[1] - a[1]))
  }
  const minimum = x0 === x1 && y0 === y1 ? 100 : 1
  const metres = Math.max(minimumScale, minimum / box.w, (x1 - x0) / (box.w - 145), (y1 - y0) / (box.h - 128))
  if (!Number.isFinite(metres) || metres <= 0) throw Error('No usable extent for this sheet.')
  const left = (x0 + x1 - box.w * metres) / 2
  const top = (y0 + y1 + box.h * metres) / 2
  const px = ([x, y]: XY): XY => [box.x + (x - left) / metres, box.y + (top - y) / metres]
  return { metres, px, left, top }
}
function grid(box: Box, view: ReturnType<typeof project>, show: boolean, east = 0) {
  const { metres, top } = view
  const left = view.left + east
  const tick = scaleBarFor(metres, 240)!.meters
  const label = (value: number) => String(Number(value.toFixed(Math.max(0, -Math.floor(Math.log10(tick))))))
  let s = ''
  const gridLine = 'stroke-width="0.75" stroke-dasharray="2 3" opacity=".62"'
  for (let i = Math.ceil(left / tick); i * tick < left + box.w * metres; i++) {
    const x = box.x + (i * tick - left) / metres
    if (show) s += line(x, box.y, 0, box.h, gridLine)
    s +=
      line(x, box.y + box.h, 0, 6) +
      text(x, box.y + box.h + 25, label(i * tick), 15, false, x > box.x + box.w - 38 ? 'end' : 'middle')
  }
  for (let i = Math.floor(top / tick); i * tick > top - box.h * metres; i--) {
    const y = box.y + (top - i * tick) / metres
    if (show) s += line(box.x, y, box.w, 0, gridLine)
    s += line(box.x - 6, y, 6, 0) + text(box.x - 10, y + 5, label(i * tick), 15, false, 'end')
  }
  return s
}

/** Match the source ticks in their own units. An oblique section may give grid
 * eastings along the bottom edge, but they do not determine its horizontal scale. */
function measuredGrid(sheet: Sheet, box: Box, px: (p: XY) => XY, show: boolean) {
  const ticks = sheet.ticks!
  const ends = sheet.ends
  const cosine = ends ? (ends[1][0] - ends[0][0]) / Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]) : 0
  const dash = 'stroke-width="0.82" stroke-dasharray="2 3" opacity=".72"'
  let s = '',
    last = -Infinity
  for (const u of ticks.x) {
    const x = px([u, 0])[0]
    if (x < box.x || x > box.x + box.w || x - last < 76) continue
    const value = ends && ticks.easting ? Math.round(ends[0][0] + u * cosine) : n(u)
    if (show) s += line(x, box.y, 0, box.h, dash)
    s += line(x, box.y + box.h, 0, 6) + text(x, box.y + box.h + 25, String(value), 15, false, 'middle')
    last = x
  }
  last = Infinity
  for (const v of ticks.y) {
    const y = px([0, v])[1]
    if (y < box.y || y > box.y + box.h || last - y < 24) continue
    if (show) s += line(box.x, y, box.w, 0, dash)
    s += line(box.x - 6, y, 6, 0) + text(box.x - 10, y + 5, String(n(v)), 15, false, 'end')
    last = y
  }
  return s
}

const ink = (color: string) => (/^#[0-9a-f]{6}$/i.test(color) ? color : '#333333')
function draw(mark: SheetMark, px: (p: XY) => XY, mine = false) {
  const color = ink(mark.color)
  const [x, y] = px(mark.points[0])
  const head = mark.note ? `<title>${escapeXml(mark.note)}</title>` : ''
  if (mark.kind === 'label') return ''
  if (mark.kind === 'dot' || mark.kind === 'collar') {
    const radius = n(mark.radius ?? (mark.kind === 'collar' ? 7 : 3))
    return (
      `<circle cx="${n(x)}" cy="${n(y)}" r="${radius}" fill="${mark.hollow ? '#ffffff' : color}" stroke="${mark.hollow ? color : '#222222'}" stroke-width="${mark.hollow ? 1.1 : 0.8}">${head}</circle>` +
      (mark.kind === 'collar' ? `<circle cx="${n(x)}" cy="${n(y)}" r="2" fill="#000000"/>` : '')
    )
  }
  const route = (points: XY[]) =>
    points
      .map((p, i) => {
        const [a, b] = px(p)
        return `${i ? 'L' : 'M'}${n(a)} ${n(b)}`
      })
      .join('')
  const path = route(mark.points)
  if (mark.kind === 'area')
    return `<path d="${path}Z${(mark.rings ?? []).map((r) => route(r) + 'Z').join('')}" fill-rule="evenodd" fill="${color}" stroke="#333333" stroke-width="0.6">${head}</path>`
  const width = mark.kind === 'band' ? 10 : mark.kind === 'trace' ? 2.2 : 1.3
  const dash = mark.dashed ? (mine ? 'stroke-dasharray="27 8 4 8"' : 'stroke-dasharray="10 6"') : ''
  const strip = mark.kind === 'band' ? `<path d="${path}" fill="none" stroke="#1d1d1d" stroke-width="11"/>` : ''
  return strip + `<path d="${path}" fill="none" stroke="${color}" stroke-width="${width}" ${dash}>${head}</path>`
}

function annotate(sheet: Sheet, box: Box, px: (p: XY) => XY) {
  const occupied: Box[] = []
  // Leave plan samples clickable even when two collars have almost the same coordinates.
  const samples =
    sheet.kind === 'plan'
      ? sheet.marks
          .filter((m) => m.kind === 'dot')
          .map((m) => {
            const [x, y] = px(m.points[0]),
              r = (m.radius ?? 3) + 3
            return { x: x - r, y: y - r, w: 2 * r, h: 2 * r }
          })
      : []
  let labels = '',
    hidden = 0
  const priority = (m: SheetMark) =>
    sheet.kind === 'plan' && m.kind === 'label' && (m.label?.length ?? 0) <= 3 ? 2 : m.kind === 'collar' ? 1 : 0
  const all = sheet.marks.filter((m) => m.label).sort((a, b) => priority(b) - priority(a))
  for (const mark of all) {
    const [x, y] = px(mark.points[0])
    const size = mark.kind === 'collar' ? 17 : 14
    const label = trim(mark.label ?? '', 265, size)
    const details = (mark.details ?? []).map((d) => trim(d, 265, 14))
    const w = Math.max(label.length * size * 0.61, ...details.map((d) => d.length * 8.3)) + 12,
      h = size + 6 + details.length * 17
    let placed = false
    if (mark.kind === 'label' && sheet.kind === 'plan' && label.length <= 3) {
      labels +=
        line(x, y, 0, -6, 'stroke-width="1.4"') +
        text(x, y - 11, label, 17, true, 'middle', 'paint-order="stroke" stroke="#ffffff" stroke-width="3"')
      occupied.push({ x: x - w / 2, y: y - 30, w, h: 30 })
      continue
    }
    if (mark.kind === 'label' && sheet.kind !== 'section' && (sheet.kind !== 'plan' || (mark.label?.length ?? 0) > 4)) {
      const a = x - w / 2,
        b = y - h / 2
      if (
        a > box.x &&
        a + w < box.x + box.w &&
        b > box.y &&
        b + h < box.y + box.h &&
        occupied.length < 360 &&
        !occupied.some((o) => o.x < a + w && o.y < b + h && o.x + o.w > a && o.y + o.h > b)
      ) {
        labels += text(
          x,
          y + size * 0.35,
          label,
          size,
          false,
          'middle',
          `fill="${ink(mark.color)}" paint-order="stroke" stroke="#ffffff" stroke-width="2.5" stroke-linejoin="round"`,
        )
        occupied.push({ x: a, y: b, w, h })
      } else hidden++
      continue
    }
    if (occupied.length < 220)
      for (const d of [-14 - details.length * 17, 20, -44 - details.length * 17, 50, -74 - details.length * 17, 80]) {
        for (const offset of mark.kind === 'collar' && samples.length
          ? [12, -12, 56, -56, 104, -104, 164, -164]
          : [12, -12]) {
          const a = x + (offset > 0 ? offset : offset - w),
            b = y + d - size
          if (a < box.x + 3 || a + w > box.x + box.w - 3 || b < box.y + 2 || b + h > box.y + box.h - 2) continue
          if (occupied.some((o) => o.x < a + w && o.y < b + h && o.x + o.w > a && o.y + o.h > b)) continue
          if (
            mark.kind === 'collar' &&
            samples.some((o) => o.x < a + w && o.y < b + h && o.x + o.w > a && o.y + o.h > b)
          )
            continue
          occupied.push({ x: a, y: b, w, h })
          if (mark.kind !== 'label' || Math.abs(d) > 30)
            labels += line(x, y, offset, d - size * 0.35 + (d < 0 ? details.length * 17 : 0), 'stroke-width="0.8"')
          labels += text(
            a + 4,
            y + d,
            label,
            size,
            mark.kind === 'collar',
            'start',
            'paint-order="stroke" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"',
          )
          for (const [i, v] of details.entries()) {
            labels += text(
              a + 4,
              y + d + (i + 1) * 17,
              v,
              14,
              false,
              'start',
              'paint-order="stroke" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"',
            )
          }
          placed = true
          break
        }
        if (placed) break
      }
    if (!placed) hidden++
  }
  return { labels, hidden }
}

function legend(sheet: Sheet, box: Box, section: boolean) {
  const keys = new Map<string, SheetMark>()
  for (const m of sheet.marks) if (m.key && !keys.has(m.key)) keys.set(m.key, m)
  if (!keys.size) return ''
  const entries = [...keys.entries()]
  if (sheet.kind === 'soil')
    entries.sort(([, a], [, b]) => {
      const rank = (m: SheetMark) => (m.kind === 'dot' ? (m.radius ?? 3) : m.kind === 'collar' ? 20 : 30)
      return rank(a) - rank(b)
    })
  const cols = section && entries.length > 3 ? 2 : 1
  const size = entries.length > 16 ? 13 : 15
  const column = box.w / cols
  const rows = Math.max(1, Math.min(Math.ceil(entries.length / cols), Math.floor((box.h - 38) / 17.5)))
  const step = Math.min(40, (box.h - 38) / rows)
  const capacity = cols * rows
  const count = entries.length > capacity ? capacity - 1 : entries.length
  let s = text(box.x + 3, box.y + 21, 'Legend', 21, true)
  entries.slice(0, count).forEach(([label, m], i) => {
    const x = box.x + 3 + Math.floor(i / rows) * column,
      y = box.y + 37 + (i % rows) * step
    const color = ink(m.color)
    if (m.kind === 'line' || m.kind === 'trace')
      s += `<path d="M${n(x)} ${n(y + 8)}h23" stroke="${color}" stroke-width="2.5" ${m.dashed ? 'stroke-dasharray="6 4"' : ''}/>`
    else if (m.kind === 'dot' || m.kind === 'collar') {
      const r = n(m.radius ?? (m.kind === 'collar' ? 7 : 3))
      s += `<circle cx="${n(x + 11)}" cy="${n(y + 8)}" r="${r}" fill="${m.hollow ? '#ffffff' : color}" stroke="${m.hollow ? color : '#222222'}"/>`
      if (m.kind === 'collar') s += `<circle cx="${n(x + 11)}" cy="${n(y + 8)}" r="2" fill="#000000"/>`
    } else s += rect(x, y, 21, Math.min(16, step - 3), color)
    s += text(x + 31, y + 13, trim(label, column - 39, size), size)
  })
  if (count < entries.length)
    s += text(box.x + 4, box.y + box.h - 1, `+ ${entries.length - count} classes in sheet data`, 14, true)
  return s
}

export function sheetArtwork(sheet: Sheet, options: PlateOptions): SheetArtwork {
  if (
    sheet.profile &&
    (options.format === 'strip' || ((options.format ?? 'auto') === 'auto' && sheet.profile.preferred))
  )
    return stripProfile(sheet, sheet.profile, options)
  const section = sheet.kind === 'section'
  const portrait = sheet.kind === 'location' || sheet.kind === 'tenure'
  const mine =
    section &&
    !!sheet.ends &&
    (options.format === 'mine' || ((options.format ?? 'auto') === 'auto' && !!(sheet.plan || sheet.denominator)))
  const side = section ? 350 : portrait ? 320 : 364
  const box = {
    x: 98,
    y: 86,
    w: (portrait ? 1370 : 1588) - side - 168,
    h: (portrait ? 1440 : 1123) - (section ? 385 : 182),
  }
  let view = project(sheet, box)
  let scaleText = ''
  if ((mine || (sheet.kind === 'plan' && options.format !== 'standard')) && sheet.denominator) {
    // CSS pixels are 1/96 in on the standalone SVG and 0.75 points in the atlas.
    const metres = (sheet.denominator * 0.0254) / 96
    const factor = Math.max(1, view.metres / metres)
    const w = 145 + Math.ceil((box.w - 145) * factor),
      h = 128 + Math.ceil((box.h - 128) * factor)
    if (w <= 3150 && h <= 2650) {
      box.w = w
      box.h = h
      view = project(sheet, box, metres)
      if (Math.abs(view.metres - metres) < 1e-9)
        scaleText = `1:${sheet.denominator.toLocaleString('en-US')} at 100% · standalone sheet`
    }
    if (!scaleText) scaleText = 'Fitted to sheet · use scale bar'
  }
  const right = box.w + 140,
    width = right + side + 28,
    height = box.h + (section ? 385 : 182)
  const east =
    mine && sheet.ends && sheet.ends[0][1] === sheet.ends[1][1] && sheet.ends[0][0] < sheet.ends[1][0]
      ? sheet.ends[0][0]
      : undefined
  const rocks = mine && options.labels !== false ? rockNames(sheet, box, view.px) : { svg: '', hidden: 0 }
  const annotations = options.labels === false ? { labels: '', hidden: 0 } : annotate(sheet, box, view.px)
  annotations.hidden += rocks.hidden
  const title = options.title || sheet.title
  const axis = section
    ? sheet.grid.startsWith('Horizontal')
      ? 'Height from collar (m)'
      : 'Elevation (m)'
    : sheet.grid.startsWith('Local')
      ? 'North (m)'
      : 'Northing (m)'
  const useTicks = !!sheet.ticks && (mine || (!section && options.format !== 'standard'))
  const horizontal = section
    ? useTicks && sheet.ticks?.easting && east === undefined
      ? 'Grid easting (m) · oblique section'
      : east !== undefined
        ? 'Easting (m)'
        : 'Distance along section (m)'
    : sheet.grid.startsWith('Local')
      ? 'East (m)'
      : 'Easting (m)'
  const note =
    sheet.note +
    (annotations.hidden ? ` ${annotations.hidden} label${annotations.hidden === 1 ? '' : 's'} omitted for space.` : '')
  const caption = `${sheet.title}. ${note}`
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Arial, sans-serif" fill="#101010" role="img"><title>${escapeXml(title)}</title><desc>${escapeXml(caption)}</desc>`
  s += rect(0, 0, width, height, '#ffffff', 'none') + rect(22, 22, width - 44, height - 44)
  s += mine
    ? text(box.x + box.w / 2, 61, trim(title, box.w - 22, 32), 32, true, 'middle')
    : text(box.x, 62, trim(title, box.w - 22, 30), 30, true)
  s += rect(box.x, box.y, box.w, box.h, '#ffffff')
  for (const m of sheet.marks) if (m.kind === 'area') s += draw(m, view.px)
  s += useTicks
    ? measuredGrid(sheet, box, view.px, options.grid !== false)
    : grid(box, view, options.grid !== false, east)
  for (const m of sheet.marks) if (m.kind !== 'area') s += draw(m, view.px, mine)
  s += rocks.svg + annotations.labels
  s += text(box.x + box.w / 2, box.y + box.h + 51, horizontal, 15, true, 'middle')
  s += text(box.x, box.y - 8, axis, 14, true)
  s += line(right - 8, 22, 0, height - 44)
  if (section) {
    const [a, b] = sheet.letters ?? ['A', 'B']
    s += text(right + 9, 62, sheet.ends ? 'End points' : 'Section', 22, true)
    if (sheet.ends) {
      const [[x0, y0], [x1, y1]] = sheet.ends
      const width = Math.hypot(x1 - x0, y1 - y0)
      const xA = view.px([0, 0])[0],
        xB = view.px([width, 0])[0]
      if (xB - xA > 60) {
        s += text(xA, box.y + 27, a, 21, true, 'middle') + text(xB, box.y + 27, b, 21, true, 'middle')
        if (mine) s += line(xA, box.y, 0, 8, 'stroke-width="2"') + line(xB, box.y, 0, 8, 'stroke-width="2"')
      }
    }
    if (sheet.ends)
      sheet.ends.forEach(([x, y], i) => {
        s += text(right + 9, 98 + i * 28, `${i ? b : a}     ${n(x)}, ${n(y)}`, 16)
      })
    s += text(right + 9, 165, 'Vertical exaggeration  1×', 16, true)
    s += text(right + 9, 194, 'Axes use equal distances in metres.', 15)
    s += legend(sheet, { x: box.x, y: box.y + box.h + 76, w: box.w, h: 190 }, true)
  } else {
    s += text(right + side / 2, 59, sheet.grid.startsWith('Local') ? 'N' : 'Grid N', 17, true, 'middle')
    s += `<path d="M${right + side / 2} 70l-13 54 13-11 13 11Z" fill="#151515"/><path d="M${right + side / 2} 76v33l9 9Z" fill="#fff"/>`
    s += legend(
      sheet,
      { x: right + 10, y: 149, w: side - 18, h: height - (portrait ? 736 : scaleText ? 716 : 663) },
      false,
    )
  }
  const inset = mine && sheet.plan ? reportPage(options.report, sheet.plan.source) : undefined
  if (inset) s += planInset(sheet, right + 10, 235, side - 24)
  if (scaleText) s += text(right + side / 2, height - 303, scaleText, 15, true, 'middle')
  const noteY = section ? (inset ? 535 : 234) : portrait ? height - 546 : height - (scaleText ? 533 : 480)
  s += text(right + 10, noteY, 'Drawing notes', 17, true)
  s += linesOf(note, side - 30, 15, section ? Math.min(19, Math.floor((height - noteY - 337) / 21)) : portrait ? 11 : 8)
    .map((v, i) => text(right + 10, noteY + 28 + 21 * i, v, 15))
    .join('')
  s += scale(right + 5, height - 258, side - 15, view.metres)
  s += text(
    right + side / 2,
    height - 218,
    sheet.source ? `Source · AR ${options.report}, PDF p. ${sheet.source.split('=').at(-1)}` : 'Source · local package',
    15,
    false,
    'middle',
  )
  s += titleBlock(sheet, options, right + 1, height - 200, side - 2)
  const targets: SheetTarget[] = []
  for (const [index, m] of sheet.marks.entries()) {
    const source = reportPage(options.report, m.source),
      certificate = reportPage(options.report, m.certificate)
    if (!source && !certificate) continue
    const a = view.px(m.points[0]),
      b =
        m.kind === 'band' || (m.kind === 'trace' && m.points.length === 2) ? view.px(m.points[m.points.length - 1]) : a
    targets.push({
      index,
      point: [n((a[0] + b[0]) / 2), n((a[1] + b[1]) / 2)],
      radius: Math.max(3, n(m.radius ?? 5)),
      source,
      certificate,
      description: [m.label, m.note].filter(Boolean).join(' · ') || m.key || m.kind,
    })
  }
  return {
    width,
    height,
    svg: s + '</svg>',
    caption,
    hiddenLabels: annotations.hidden,
    targets,
    source: reportPage(options.report, sheet.source),
    sourcePoint: [right + side / 2, height - 224],
    plan: inset ? { source: inset, point: [right + 243, 406] } : undefined,
  }
}
