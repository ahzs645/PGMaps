import { extent, scaleLinear, schemeTableau10, ticks } from 'd3'
import { textWidth, PT } from '../layout'
import { humanizeKey } from '@/lib/featureAttributes'
import type { Analysis } from '../analysis'
import { box, canvas, dot, niceRange, num, path, word } from './art'

export interface ScatterPoint {
  x: number
  y: number
  color: string
}
export interface RegressionPanel {
  points: ScatterPoint[]
  name: string
  /** Coordinates on the first axis are already log10 transformed. */
  bounds?: [number, number]
  published?: { line: [[number, number], [number, number]]; annotation: [string, string] }
}

/** Signed standard major axis, appropriate when both axes have measurement error.
 * Pearson r and the coefficients are descriptive. Do not assume independent sites. */
export function fitMajorAxis(points: ScatterPoint[]) {
  if (points.length < 3) throw Error('At least three numeric pairs are required in each panel.')
  let n = 0,
    mx = 0,
    my = 0,
    xx = 0,
    yy = 0,
    xy = 0
  for (const { x, y } of points) {
    n++
    const dx = x - mx,
      dy = y - my
    mx += dx / n
    my += dy / n
    xx += dx * (x - mx)
    yy += dy * (y - my)
    xy += dx * (y - my)
  }
  if (!(xx > 0 && yy > 0 && Number.isFinite(xx + yy)) || xy === 0)
    throw Error('A major axis needs two varying measurements with nonzero correlation.')
  const slope = Math.sign(xy) * Math.sqrt(yy / xx)
  return { n, intercept: my - slope * mx, slope, r: Math.max(-1, Math.min(1, xy / Math.sqrt(xx) / Math.sqrt(yy))) }
}
function range(values: number[]): [number, number] {
  const [min, max] = extent(values) as [number, number]
  return niceRange(min, max, 6)
}

export function power(n: number) {
  return '10' + [...String(n)].map((v) => (v === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[+v])).join('')
}
function nameSize(value: string) {
  if (value.length > 38) throw Error('Shorten the graph field names to 38 characters or fewer.')
  return Math.min(7, 190 / Math.max(1, value.length))
}

// Avoid rounding different tick values to the same number on offset or very small axes.
function axisLabels(values: number[], maxWidth: number) {
  for (let places = 3; places <= 15; places++) {
    const labels = values.map((v) => String(+v.toPrecision(places)).replace('-', '−'))
    if (new Set(labels).size !== labels.length) continue
    const longest = Math.max(...labels.map((l) => textWidth(l, 1) / PT))
    const size = num(Math.min(7, maxWidth / longest))
    if (size >= 5) return { labels, size }
  }
  throw Error('Rescale the measurements so the graph can display distinct axis labels.')
}

function groupKey(groups: Record<string, string>, width: number) {
  const rows: { key: string; fill: string; w: number }[][] = [[]]
  let remaining = width
  for (const [key, fill] of Object.entries(groups)) {
    const w = 18 + textWidth(key, 7) / PT
    if (w > width) throw Error('Shorten the group labels to fit the graph.')
    if (remaining < w) {
      rows.push([])
      remaining = width
    }
    rows[rows.length - 1].push({ key, fill, w })
    remaining -= w
  }
  const items = rows.map((row, i) => {
    let x = (width - row.reduce((sum, d) => sum + d.w, 0)) / 2 + 4
    const y = 198 + i * 12
    return row
      .map(({ key, fill, w }) => {
        const item = box(x, y, 6, 6, fill, 'none') + word(x + 9, y + 5.5, key, 7, 'start')
        x += w
        return item
      })
      .join('')
  })
  return { height: rows.length * 12, svg: `<g id="group-key">${items.join('')}</g>` }
}

export function pairedScatter(
  panels: [RegressionPanel, RegressionPanel],
  response: string,
  title: string,
  credit: string,
  options: { limits?: [number, number]; note?: string; groups?: Record<string, string> } = {},
) {
  const fits = panels.map((panel) => fitMajorAxis(panel.points))
  const yr = options.limits ?? range(panels.flatMap(({ points }) => points.map((p) => p.y)))
  const size = 141.07
  const y = scaleLinear().domain(yr).range([size, 0])
  const pieces: string[] = []
  const fmt = (x: number) => String(+x.toPrecision(3)).replace('-', '−')
  const published = panels.every((p) => p.published)
  const width = published ? 349 : 405
  const ys = ticks(yr[0], yr[1], 6)
  const yLabels = axisLabels(ys, 25)
  for (const [i, p] of panels.entries()) {
    const fit = fits[i]
    const xr = p.bounds ?? range(p.points.map((d) => d.x))
    if (i === 0 && !p.bounds) {
      xr[0] = Math.floor(xr[0])
      xr[1] = Math.ceil(xr[1])
    }
    const x = scaleLinear().domain(xr).range([0, size])
    const letter = published ? ['b', 'c'][i] : ['a', 'b'][i]
    const dx = published ? i * 175.25 : 19 + i * 195
    pieces.push(
      `<g id="panel-${letter}" transform="translate(${26 + dx} 9)">`,
      word(published ? -21 : -40, -0.6, letter, 10, 'start', true),
      box(0, 0, size, size, 'white', '#000', 0.5),
      word(size / 2, size + 22, p.name, nameSize(p.name)),
      word(
        0,
        0,
        response,
        nameSize(response),
        'middle',
        false,
        `transform="translate(${published ? -15.8 : -33} ${size / 2}) rotate(-90)"`,
      ),
    )
    const marks: string[] = []
    const tick = (loc: number, h: number) => marks.push(`M${num(loc)} 0v${h}M${num(loc)} ${size}v-${h}`)
    for (const [j, v] of ys.entries()) {
      marks.push(`M0 ${num(y(v))}h1.41M${size} ${num(y(v))}h-1.41`)
      pieces.push(word(-4, y(v) + 2.1, yLabels.labels[j], yLabels.size, 'end'))
    }
    const xs = i === 0 ? ticks(...xr, Math.min(5, xr[1] - xr[0])) : ticks(...xr, published ? 6 : 5)
    const xLabels = axisLabels(xs, Math.min(25, (x(xs[1]) - x(xs[0])) * 0.93))
    for (const [j, t] of xs.entries()) {
      tick(x(t), 1.41)
      if (i === 0 && xr[1] - xr[0] <= 6 && t < xr[1]) for (let j = 2; j < 10; j++) tick(x(t + Math.log10(j)), 0.705)
      pieces.push(word(x(t), size + 10, i === 0 ? power(t) : xLabels.labels[j], i === 0 ? 7 : xLabels.size))
    }
    const ends = yr.map((v) => (v - fit.intercept) / fit.slope).sort((a, b) => a - b)
    const span = [Math.max(ends[0], xr[0]), Math.min(ends[1], xr[1])]
    const [[x0, y0], [x1, y1]] = p.published?.line ?? span.map((v) => [v, fit.intercept + v * fit.slope])
    const [eq, stats] = p.published?.annotation ?? [
      `y = ${fmt(fit.intercept)} ${fit.slope >= 0 ? '+' : '−'} ${fmt(Math.abs(fit.slope))} ${i ? 'x' : 'log₁₀(x)'}`,
      `r = ${fmt(fit.r)}   n = ${fit.n}`,
    ]
    pieces.push(
      path(marks.join(''), '#000', published ? 0.5 : 0.4),
      `<defs><clipPath id="cut-${i}">${box(0, 0, size, size, '#fff', 'none')}</clipPath></defs><g clip-path="url(#cut-${i})">`,
      ...p.points.map((d) => dot(x(d.x), y(d.y), 1.9865, d.color)),
      path(
        `M${num(x(x0))} ${num(y(y0))}L${num(x(x1))} ${num(y(y1))}`,
        published ? '#202020' : '#121212',
        i ? 0.936 : 0.636,
      ),
      '</g>',
    )
    // The published panels reserve opposite corners. New data get their
    // statistics below the axes so the text cannot cover observations.
    const ax = published ? (i ? 94 : 59) : size / 2
    const ay = published ? (i ? size - 14 : 10.82) : size + 33
    pieces.push(
      `<g transform="translate(${ax} ${ay}) scale(${published ? 0.842 : 1} 1)">`,
      word(0, 0, eq, 5.65),
      word(0, 7.2, stats, 5.8),
      '</g></g>',
    )
  }
  const key = options.groups ? groupKey(options.groups, width) : undefined
  if (key) pieces.push(key.svg)
  return canvas(
    'regression',
    title,
    credit,
    options.note ??
      'Standard major axis fits with Pearson r. The first predictor is log10 transformed. Each panel uses complete pairs.',
    published ? (349 * 25.4) / 72 : 125,
    width,
    published ? 176 : 195 + (key?.height ?? 0),
    pieces.join(''),
    { fits, groups: options.groups },
  )
}

export function regression(a: Analysis) {
  const { field, secondField, thirdField, groupField, title, units, credit } = a.options
  if (a.result.kind !== 'vector') throw Error('Select a vector layer for scatterplots.')
  const groups = new Map<string, string>()
  const panels: RegressionPanel[] = []
  for (const [i, key] of [secondField, thirdField].entries()) {
    const points: ScatterPoint[] = []
    for (const f of a.result.features) {
      const raw = f.properties?.[key],
        y = f.properties?.[field]
      if (!Number.isFinite(raw) || !Number.isFinite(y) || (i === 0 && raw <= 0)) continue
      const group = groupField ? String(f.properties?.[groupField] ?? '').trim() || 'Missing' : 'All'
      if (!groups.has(group)) groups.set(group, schemeTableau10[groups.size] ?? '#222222')
      if (groups.size > 10) throw Error('Choose at most ten colour groups.')
      points.push({ x: i === 0 ? Math.log10(raw) : raw, y, color: groups.get(group)! })
    }
    panels.push({ name: a.fieldLabels.get(key) || humanizeKey(key), points })
  }
  const response = (a.fieldLabels.get(field) || humanizeKey(field)) + (units ? ` (${units})` : '')
  const skipped = panels.map((p) => a.count - p.points.length)
  const note =
    `Standard major axis fits with Pearson r. First predictor on a log10 scale. Pairs omitted for missing or nonpositive log inputs in a and b: ${skipped.join(', ')}.` +
    (groupField ? ' Groups: ' + [...groups].map(([key, c]) => key + ' ' + c).join(', ') + '.' : '')
  return pairedScatter([panels[0], panels[1]], response, title, credit, {
    groups: groupField ? Object.fromEntries(groups) : undefined,
    note,
  })
}
