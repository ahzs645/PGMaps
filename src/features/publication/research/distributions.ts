import { scaleLinear, ticks } from 'd3'
import { PT, textWidth } from '../layout'
import { humanizeKey } from '@/lib/featureAttributes'
import type { Analysis } from '../analysis'
import { box, canvas, dot, finiteValues, niceRange, num, path, word } from './art'
import { power } from './regression'

/** Empirical survivor function evaluated at each unique positive observation, including ties. */
export function exceedance(values: number[]) {
  const sorted = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b)
  const points = sorted.flatMap((x, i) =>
    i && x === sorted[i - 1] ? [] : [{ x, p: (sorted.length - i) / sorted.length }],
  )
  if (points.length < 2) throw Error('Each curve needs two distinct positive values.')
  const lx = points.map((d) => Math.log10(d.x)),
    lp = points.map((d) => Math.log10(d.p))
  const mean = (a: number[]) => a.reduce((s, d) => s + d, 0) / a.length
  const mx = mean(lx),
    my = mean(lp)
  const slope = lx.reduce((s, v, i) => s + (v - mx) * (lp[i] - my), 0) / lx.reduce((s, v) => s + (v - mx) ** 2, 0)
  if (!Number.isFinite(slope)) throw Error('The graph needs distinct values on a log scale.')
  return { n: sorted.length, points, slope, intercept: my - slope * mx }
}
export function ranks(a: Analysis) {
  const { title, credit, field, secondField } = a.options
  const fields = [field, secondField]
  const series = fields.map((key) => exceedance(finiteValues(a, key)))
  const low = Math.min(...series.map((s) => Math.floor(Math.log10(s.points[0].x))))
  const from = low > 3 ? low : Math.min(0, low)
  const to = Math.max(from + 1, ...series.map((s) => Math.ceil(Math.log10(s.points[s.points.length - 1].x))))
  const depth = Math.max(1, ...series.map((d) => Math.ceil(Math.log10(d.n))))
  if (to - from > 10) throw Error('Rescale the measures to span at most ten orders of magnitude.')
  const w = 815,
    h = 618
  const x = scaleLinear([from, to], [0, w]),
    y = scaleLinear([0, -depth], [0, h])
  const body = series
    .map(({ points, slope, intercept }, i) => {
      const pieces = [`<g transform="translate(${132 + 1064 * i} 25)">`, box(0, 0, w, h, 'none', '#000', 2.6)]
      const marks: string[] = []
      for (let v = from; v <= to; v++) {
        pieces.push(word(x(v), h + 43, power(v), Math.min(34, 100 / power(v).length)))
        for (let k = 1; k <= (v === to ? 1 : 9); k++) {
          const t = num(x(v + Math.log10(k))),
            sz = k === 1 ? 9 : 5
          marks.push(`M${t} 0v${sz}M${t} ${h}v-${sz}`)
        }
      }
      for (let v = 0; v >= -depth; v--) {
        pieces.push(word(-11, y(v) + 10, power(v), 30, 'end'))
        for (let k = 1; k <= (v === -depth ? 1 : 9); k++) {
          const t = num(y(v - Math.log10(k))),
            sz = k === 1 ? 9 : 5
          marks.push(`M0 ${t}h${sz}M${w} ${t}h-${sz}`)
        }
      }
      const name = a.fieldLabels.get(fields[i]) || humanizeKey(fields[i])
      if (name.length > 45) throw Error('Shorten the labels for the two log axes.')
      const lx0 = Math.max(Math.log10(points[0].x), -intercept / slope),
        lx1 = Math.min(Math.log10(points[points.length - 1].x), (-depth - intercept) / slope)
      pieces.push(
        path(marks.join(''), 'black', 1.6),
        word(w - 50, 68, i ? '(b)' : '(a)', 40, 'end'),
        word(w / 2, h + 99, name, Math.min(40, 1050 / name.length)),
        word(0, 0, 'Pr(X ≥ x)', 38, 'middle', false, `transform="translate(-97 ${h / 2}) rotate(-90)"`),
        ...points.map((d) => dot(x(Math.log10(d.x)), y(Math.log10(d.p)), 9.8, 'none', '#0000bf', 2)),
        path(
          `M${num(x(lx0))} ${num(y(slope * lx0 + intercept))}L${num(x(lx1))} ${num(y(slope * lx1 + intercept))}`,
          '#000',
          3.4,
          'none',
          'stroke-dasharray="19 9"',
        ),
        '</g>',
      )
      return pieces.join('')
    })
    .join('')
  return canvas(
    'ranks',
    title,
    credit,
    `Empirical Pr(X ≥ x) for ${series[0].n} and ${series[1].n} positive observations. Dashed lines are descriptive log–log least squares fits across distinct values. They do not establish power laws.`,
    170,
    2045,
    753,
    body,
    {
      curves: series.map(({ n, points, slope, intercept }, i) => ({
        field: fields[i],
        n,
        unique: points.length,
        omitted: a.count - n,
        slope,
        intercept,
      })),
    },
  )
}

export function coordinates(a: Analysis) {
  if (a.result.kind !== 'vector') throw Error('Select a point layer.')
  const [west, south, east, north] = a.geo
  const xr = niceRange(west, east, 5),
    yr = niceRange(south, north, 9)
  const x = scaleLinear(xr, [89, 887]),
    y = scaleLinear(yr, [611, 13])
  const body = [box(89, 13, 798, 598, 'white', '#222', 1.35)]
  const marks: string[] = []
  for (const [isY, range, steps] of [
    [false, xr, 5],
    [true, yr, 9],
  ] as const) {
    const values = ticks(...range, steps)
    const labels = values.map((t) => String(t).replace('-', '−'))
    const widest = Math.max(...labels.map((t) => textWidth(t, 1, true) / PT))
    const available = isY ? 76 : Math.min(118, (x(values[1]) - x(values[0])) * 0.92)
    const font = num(Math.min(21, available / widest))
    if (font < 10) throw Error('The axes would overlap at this scale. Use a coarser coordinate precision.')
    for (const [i, value] of values.entries()) {
      if (isY) {
        const p = num(y(value))
        marks.push(`M89 ${p}h9M887 ${p}h-9`)
        body.push(word(80, p + font * 0.35, labels[i], font, 'end', true))
      } else {
        const p = num(x(value))
        marks.push(`M${p} 13v9M${p} 611v-9`)
        body.push(word(p, 641, labels[i], font, 'middle', true))
      }
    }
  }
  body.push(path(marks.join(''), '#252525', 1.2))
  let count = 0
  for (const { geometry } of a.result.features) {
    const coords =
      geometry.type === 'Point' ? [geometry.coordinates] : geometry.type === 'MultiPoint' ? geometry.coordinates : []
    if ((count += coords.length) > 50000) throw Error('Filter the graph to 50,000 point marks or fewer.')
    for (const [lon, lat] of coords) body.push(dot(x(lon), y(lat), 2.5, '#000'))
  }
  return canvas(
    'coordinates',
    a.options.title,
    a.options.credit,
    `${count} points. Horizontal axis longitude and vertical axis latitude in decimal degrees (WGS 84). Axes are scaled independently.`,
    135,
    950,
    648,
    body.join(''),
    { marks: count, x: xr, y: yr },
  )
}
