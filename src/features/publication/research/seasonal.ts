import { area, bin, extent, line, quantileSorted, scaleLinear } from 'd3'
import { humanizeKey } from '@/lib/featureAttributes'
import type { Analysis } from '../analysis'
import { PT, textWidth } from '../layout'
import { box, canvas, dot, num, path, word, type Illustration } from './art'

const palette = [
  { line: '#b05300', inner: '#ffa453', outer: '#ffd0a6', fill: '#ffb16f', edge: '#707070' },
  { line: '#090909', inner: '#656565', outer: '#b9b9b9', fill: '#707070', edge: '#232323' },
]
const width = 240
const height = 100
const plotLeft = 57
const histLeft = 322
const histWidth = 120
const labelWidth = (value: string, size: number) => textWidth(value, size) / PT

/** Each feature contributes up to one observation per field. Keep empty groups
 * in the common order so a missing series leaves a visible break. */
function periods(a: Analysis) {
  if (a.result.kind !== 'vector') throw Error('Select a vector layer with measurements by period.')
  const { field, secondField, groupField } = a.options
  if (!field || !secondField || field === secondField) throw Error('Select two different numeric measures.')
  if (!groupField || groupField === field || groupField === secondField)
    throw Error('Select a separate date, week or period column.')
  const groups = new Map<string, number[][]>()
  let ungrouped = 0
  for (const { properties } of a.result.features) {
    const raw = properties?.[groupField]
    const label = typeof raw === 'string' ? raw.trim() : Number.isFinite(raw) ? String(raw) : ''
    if (!label) {
      ungrouped++
      continue
    }
    const pair = groups.get(label) ?? [[], []]
    if (!groups.has(label)) groups.set(label, pair)
    for (const [i, key] of [field, secondField].entries()) {
      const v = properties?.[key]
      if (typeof v === 'number' && Number.isFinite(v)) pair[i].push(v)
    }
  }
  if (groups.size < 2) throw Error('The graph needs at least two distinct periods.')
  // Roughly one printed pixel per period across the profile at the chosen DPI.
  const limit = Math.floor((170 * width * a.options.dpi) / (458 * 25.4))
  if (groups.size > limit)
    throw Error(`Group readings into at most ${limit} periods at ${a.options.dpi} dpi. Try a week or month column.`)
  const labels = [...groups.keys()]
  const numeric = labels.every((v) => Number.isFinite(Number(v)))
  const compare = new Intl.Collator('en', { numeric: true }).compare
  labels.sort((l, r) => (numeric ? Number(l) - Number(r) : compare(l, r)) || (l < r ? -1 : l > r ? 1 : 0))
  return { labels, samples: labels.map((label) => groups.get(label)!), ungrouped }
}

function summarize(samples: number[][], field: string) {
  const values = samples.flat()
  const spreads = samples.map((group) => {
    group.sort((a, b) => a - b)
    return group.length ? [0.1, 0.25, 0.5, 0.75, 0.9].map((p) => quantileSorted(group, p)!) : []
  })
  const missingPeriods = samples.filter((g) => !g.length).length
  if (samples.length - missingPeriods < 2)
    throw Error(`${humanizeKey(field)} needs numeric readings in at least two periods.`)
  const [lo, hi] = extent(values) as [number, number]
  const pad = lo === hi ? Math.max(0.5, Math.abs(lo) * 0.05) : (hi - lo) * 0.06
  const bounds: [number, number] = [lo - pad, hi + pad]
  const span = bounds[1] - bounds[0]
  const count = lo === hi ? 5 : Math.max(3, Math.min(21, Math.ceil(Math.sqrt(values.length))))
  const cuts = Array.from({ length: count - 1 }, (_, i) => bounds[0] + span * ((i + 1) / count))
  if (!Number.isFinite(span) || !cuts.every((v, i) => v > (cuts[i - 1] ?? bounds[0]) && v < bounds[1]))
    throw Error(`Rescale ${humanizeKey(field)} to give the histogram distinct finite bins.`)
  // Explicit interior cuts give equally wide bins, including the first and last.
  const histogram = bin()
    .domain(bounds)
    .thresholds(cuts)(values)
    .map((b) => ({ low: b.x0!, high: b.x1!, count: b.length }))
  return {
    spreads,
    bounds,
    stats: {
      field,
      n: values.length,
      missingPeriods,
      singletonPeriods: samples.filter((g) => g.length === 1).length,
      histogram,
    },
  }
}

/** Always show both endpoints. Thin the interior tick labels to fit long ISO dates. */
function periodTicks(labels: string[], x: (i: number) => number) {
  const last = labels.length - 1
  // Preserve the date and clock instead of collapsing different times on the same date.
  const rows = labels.map((label) =>
    /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(label) ? [label.slice(0, 10), label.slice(11)] : [label],
  )
  const widths = rows.map((lines) => Math.max(...lines.map((s) => labelWidth(s, 1))))
  const size = Math.min(7.2, 61 / Math.max(...widths))
  if (size < 5.8) throw Error('Use shorter period labels, for example YYYY-MM-DD or YYYY-W01.')
  for (let n = Math.min(8, labels.length); n >= 2; n--) {
    const indices = Array.from({ length: n }, (_, i) => Math.round((last * i) / (n - 1)))
    if (indices.every((i, j) => !j || x(i) - x(indices[j - 1]) > ((widths[i] + widths[indices[j - 1]]) * size) / 2 + 4))
      return { indices, size: num(size), rows }
  }
  throw Error('The period labels are too wide to print.')
}

function measureLabel(name: string, top: number) {
  const transform = `transform="translate(13 ${top + height / 2}) rotate(-90)"`
  const size = Math.min(8, 103 / labelWidth(name, 1))
  if (size >= 6) return word(0, 0, name, num(size), 'middle', false, transform)
  const words = name.split(' ')
  const split = words
    .map((_, i) => [words.slice(0, i).join(' '), words.slice(i).join(' ')])
    .find((pair) => pair.every((s) => labelWidth(s, 6) <= 103))
  if (!split) throw Error('Use a shorter measure name or unit to fit the vertical axis.')
  return split.map((s, i) => word(0, i * 7 - 3, s, 6, 'middle', false, transform)).join('')
}

/** Tomkins et al. (2026), Fig. 4 adapted to two user-selected measures.
 * Empirical central bands and a count histogram make no assumptions about
 * unobserved extremes, uncertainty or the date interval between groups. */
export function seasonal(a: Analysis): Illustration {
  const { field, secondField, groupField, units, title, credit } = a.options
  const { labels, samples, ungrouped } = periods(a)
  const x = scaleLinear([0, labels.length - 1], [plotLeft + 10, plotLeft + width - 10])
  const { indices, size, rows } = periodTicks(labels, x)
  const pieces: string[] = []
  const series = [field, secondField].map((key, i) => {
    const { spreads, bounds, stats } = summarize(
      samples.map((pair) => pair[i]),
      key,
    )
    const c = palette[i]
    const top = i ? 161 : 24
    const bottom = top + height
    const y = scaleLinear(bounds, [bottom, top])
    const maxCount = Math.max(...stats.histogram.map((b) => b.count))
    const frequency = scaleLinear([0, maxCount * 1.05], [histLeft, histLeft + histWidth])
    const ys = y.ticks(4)
    const counts = frequency.ticks(maxCount >= 1000 ? 3 : 4).filter(Number.isInteger)
    const name = humanizeKey(field) === humanizeKey(secondField) ? key : humanizeKey(key)
    const label = name + (units.trim() ? ` (${units.trim()})` : '')
    pieces.push(
      `<g id="profile-${i + 1}" stroke-linejoin="round">`,
      word(plotLeft - 17, top - 8, i ? 'c' : 'a', 10, 'start', true),
      word(histLeft - 17, top - 8, i ? 'd' : 'b', 10, 'start', true),
      measureLabel(label, top),
      path(`M${plotLeft + 6} ${top - 11}h14`, c.line, 1.3),
      word(plotLeft + 25, top - 8.5, 'Median', 7, 'start'),
      box(plotLeft + 76, top - 14, 14, 6, c.inner, 'none'),
      word(plotLeft + 95, top - 8.5, 'p25 – p75', 7, 'start'),
      box(plotLeft + 160, top - 14, 14, 6, c.outer, 'none'),
      word(plotLeft + 179, top - 8.5, 'p10 – p90', 7, 'start'),
      box(histLeft + 5, top - 14, 14, 6, c.fill, c.edge, 0.42),
      word(histLeft + 24, top - 8.5, `All readings (n = ${stats.n})`, 7, 'start'),
    )
    const band = area<number[]>()
      .defined((q) => q.length > 0)
      .x((_, j) => x(j))
    for (const [j, color] of [c.outer, c.inner].entries())
      pieces.push(path(band.y0((q) => y(q[j])).y1((q) => y(q[4 - j]))(spreads)!, 'none', 0, color))
    const steps = stats.histogram.map((b) => `H${num(frequency(b.count))}V${num(y(b.high))}`)
    pieces.push(path(`M${histLeft} ${bottom}${steps.join('')}H${histLeft}Z`, c.edge, 0.42, c.fill))
    if (bounds[0] < 0 && bounds[1] > 0)
      pieces.push(
        path(
          `M${plotLeft} ${num(y(0))}h${width}M${histLeft} ${num(y(0))}h${histWidth}`,
          '#000',
          0.76,
          'none',
          'stroke-dasharray="3.1 1.35"',
        ),
      )
    const median = line<number[]>()
      .defined((q) => q.length > 0)
      .x((_, j) => x(j))
      .y((q) => y(q[2]))
    pieces.push(path(median(spreads)!, c.line, 1.3))
    // An isolated group has no neighbouring line segment. Show its observed spread explicitly.
    spreads.forEach((q, j) => {
      if (!q.length || spreads[j - 1]?.length || spreads[j + 1]?.length) return
      for (const [k, color] of [c.outer, c.inner].entries())
        pieces.push(path(`M${num(x(j))} ${num(y(q[k]))}V${num(y(q[4 - k]))}`, color, 3))
      pieces.push(dot(x(j), y(q[2]), 1.6, c.line))
    })
    const marks: string[] = []
    for (const [left, w, locations] of [
      [plotLeft, width, indices.map((j) => x(j))],
      [histLeft, histWidth, counts.map((v) => frequency(v))],
    ] as const) {
      pieces.push(box(left, top, w, height, 'none', '#000', 0.67))
      for (const at of locations) marks.push(`M${num(at)} ${top}v3M${num(at)} ${bottom}v-3`)
      for (const v of ys) marks.push(`M${left} ${num(y(v))}h3M${left + w} ${num(y(v))}h-3`)
    }
    pieces.push(path(marks.join(''), '#000', 0.67))
    let axis = ys.map(y.tickFormat(4))
    if (axis.some((s) => labelWidth(s, 7.4) > 32) || new Set(axis).size !== ys.length)
      axis = ys.map((v) => (v === 0 ? '0' : v.toExponential().replace('e+', 'e').replace(/-/g, '−')))
    const tickSize = Math.min(7.4, ...axis.map((s) => 32 / labelWidth(s, 1)))
    if (!axis.length || new Set(axis).size !== ys.length || tickSize < 6)
      throw Error(`Rescale ${name} so its axis labels fit the printed figure.`)
    ys.forEach((v, j) => pieces.push(word(plotLeft - 4, y(v) + 2.6, axis[j], num(tickSize), 'end')))
    for (const v of counts) pieces.push(word(frequency(v), bottom + 10, String(v), 7.2))
    pieces.push('</g>')
    return { ...stats, omitted: a.count - stats.n }
  })
  const axisY = rows.some((row) => row.length > 1) ? 294 : 286
  for (const j of indices) rows[j].forEach((text, k) => pieces.push(word(x(j), 271 + 8 * k, text, size)))
  const group = humanizeKey(groupField)
  const groupSize = Math.min(8, width / labelWidth(group, 1))
  if (groupSize < 6) throw Error('Shorten the period column name to fit the horizontal axis.')
  pieces.push(
    word(plotLeft + width / 2, axisY, group, num(groupSize)),
    word(histLeft + histWidth / 2, axisY, 'Count', 8),
  )
  const amount = (n: number, noun: string) => String(n) + ' ' + noun + (n === 1 ? '' : 's')
  const note = [
    `${labels.length} periods in natural sort order, equally spaced. Each row uses its own vertical scale.`,
    'Each line follows period medians. Dark and light bands show the 25th–75th and 10th–90th percentiles of observations.',
    'Histograms count all usable readings in equal-width bins. Missing values are excluded independently for each field.',
    ungrouped ? amount(ungrouped, 'row') + ' lacked a usable period.' : '',
    ...series.map((s) => {
      const issues = [
        s.omitted && amount(s.omitted, 'row') + ' omitted',
        s.missingPeriods && amount(s.missingPeriods, 'empty period'),
        s.singletonPeriods && amount(s.singletonPeriods, 'single-reading period'),
      ]
        .filter(Boolean)
        .join(', ')
      return `${humanizeKey(s.field)} has ${s.n} readings${issues ? ' (' + issues + ')' : ''}.`
    }),
  ]
    .filter(Boolean)
    .join(' ')
  return canvas('seasonal', title, credit, note, 170, 458, axisY + 8, pieces.join(''), {
    groupField,
    periods: labels.length,
    ungrouped,
    series,
  })
}
