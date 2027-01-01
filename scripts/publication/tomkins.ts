/** Redraw of Tomkins, McDonald, Huck & Tippett (2026), Fig. 4.
 * The published plot coordinates and labels are adapted under CC BY 4.0.
 * https://doi.org/10.1038/s41467-026-75731-0
 */
export const TOMKINS_TITLE = 'Weekly daytime and nighttime temperature change near urban canals'
export const TOMKINS_CAPTION = [
  'Weekly changes in modelled air temperature (ΔPT) near canals in Great Britain and Ireland in 2022, relative to an equivalent asphalt surface.',
  'Panels a and b show daytime (10:00–15:45). Panels c and d show nighttime (22:00–03:45).',
  'The line marks the median. Dark shading spans p25 to p75. Light shading follows the published outer band labelled p25 − 1.5 IQR to p75 + 1.5 IQR.',
  'The histograms preserve the original frequency widths. Their horizontal axes have no numeric labels.',
  'Adapted from M. D. Tomkins, H. McDonald, J. J. Huck and J. Tippett (2026), A national-scale assessment of the impact of canals on urban temperatures, Nature Communications 17, 7849, Fig. 4.',
  'https://doi.org/10.1038/s41467-026-75731-0 • © The Authors 2026 • CC BY 4.0 https://creativecommons.org/licenses/by/4.0/.',
  'Digitized from published vectors and redrawn in PGMaps with substitute type. Values are approximate.',
].join(' ')

type Rows = ReadonlyArray<Readonly<Record<string, string | number | undefined>>>
function numeric(row: Rows[number], field: string) {
  const value = row[field]
  if (value == null || String(value).trim() === '' || !Number.isFinite(+value))
    throw Error(`Missing or invalid ${field} in the canal figure.`)
  return +value
}

const designs = {
  day: {
    top: 53.775,
    min: -3.8954215,
    max: 1.1285092,
    ticks: [-3, -2, -1, 0, 1],
    histTicks: [0, 0.3573672, 0.7147444],
    outer: '#ffd0a6',
    inner: '#ffa453',
    line: '#b05300',
    fill: '#ffb16f',
    edge: '#707070',
  },
  night: {
    top: 164.11,
    min: -1.2029545,
    max: 1.4922957,
    ticks: [-1, -0.5, 0, 0.5, 1],
    histTicks: [0, 0.4460814, 0.8921727],
    outer: '#b9b9b9',
    inner: '#656565',
    line: '#090909',
    fill: '#707070',
    edge: '#232323',
  },
}

const n = (value: number) => +value.toFixed(4)
const escapeXml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const x = (days: number) => 155.143 + (199.969 * (days + 14.0839784)) / 384.9996482
const histogramX = (fraction: number) => 380.314 + 99.984 * fraction
const year = Date.UTC(2022, 0, 1)
const dateTicks = Array.from({ length: 7 }, (_, i) => {
  const date = new Date(Date.UTC(2022, i * 2, 1))
  return [x((date.getTime() - year) / 86400000), date.toISOString().slice(2, 7)] as const
})

/** Pass the weekly, daytime histogram, nighttime histogram and optional event CSV rows.
 * Coordinate units inside the SVG are original page points. Public dimensions are millimetres.
 */
export function tomkinsFigure(weekly: Rows, dayHistogram: Rows, nightHistogram: Rows, events: Rows = []) {
  const width = (368 * 25.4) / 72
  const height = (247 * 25.4) / 72
  const items: string[] = []
  const label = (x: number, y: number, value: string, size = 7.5, anchor = 'middle', bold = false, rotate = false) => {
    const rotation = rotate ? ` transform="rotate(-90 ${n(x)} ${n(y)})"` : ''
    items.push(
      `<text x="${n(x)}" y="${n(y)}" text-anchor="${anchor}" font-size="${size}" font-weight="${bold ? 700 : 400}" fill="#000000"${rotation}>${escapeXml(value)}</text>`,
    )
  }
  const path = (d: string, stroke = '#000000', weight = 0.67, fill = 'none', dashed = false) => {
    items.push(
      `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${weight}"${dashed ? ' stroke-dasharray="3.1037 1.3421"' : ''}/>`,
    )
  }
  const rect = (x: number, y: number, w: number, h: number, stroke: string, weight = 0.67, fill = 'none') =>
    path(`M${n(x)} ${n(y)}h${n(w)}v${n(h)}h-${n(w)}Z`, stroke, weight, fill)

  for (const period of ['day', 'night'] as const) {
    const day = period === 'day'
    const d = designs[period]
    const { top } = d
    const bottom = top + 100.246
    const y = (v: number) => top + (100.246 * (d.max - v)) / (d.max - d.min)
    const series = weekly
      .filter((row) => row.period === period)
      .sort((a, b) => numeric(a, 'days_from_2022_01_01') - numeric(b, 'days_from_2022_01_01'))
    const histogram = [...(day ? dayHistogram : nightHistogram)].sort(
      (a, b) => numeric(a, 'lower_c') - numeric(b, 'lower_c'),
    )
    if (series.length < 2 || !histogram.length) throw Error(`Incomplete ${period} data for the canal figure.`)
    const points = series.map((row) => {
      const t = x(numeric(row, 'days_from_2022_01_01'))
      const band = ['outer_low_c', 'p25_c', 'p50_c', 'p75_c', 'outer_high_c'].map((k) => numeric(row, k))
      if (t < 155.143 || t > 355.112 || band.some((v, i) => v < d.min || v > d.max || (i > 0 && v < band[i - 1])))
        throw Error(`Invalid weekly ${period} values for the canal figure.`)
      return band.map((v) => `${n(t)} ${n(y(v))}`)
    })
    const line = (i: number) => points.map((p) => p[i])
    const envelope = (i: number, j: number, fill: string) =>
      path(`M${[...line(i), ...line(j).reverse()].join('L')}Z`, fill, 0.84, fill)
    items.push(`<g id="${period}">`)
    envelope(0, 4, d.outer)
    envelope(1, 3, d.inner)

    // The original frequency axis is unnumbered. Use the recorded horizontal
    // spans, preserving equal-width runs even where they cover several bins.
    const steps = histogram.map((row, i) => {
      const fraction = numeric(row, 'fraction_of_frame')
      const low = numeric(row, 'lower_c')
      const high = numeric(row, 'upper_c')
      if (
        fraction < 0 ||
        fraction > 1 ||
        low >= high ||
        low < d.min ||
        high > d.max ||
        (i > 0 && Math.abs(low - numeric(histogram[i - 1], 'upper_c')) > 1e-5)
      )
        throw Error(`Invalid ${period} histogram in the canal figure.`)
      return `${n(histogramX(fraction))} ${n(y(low))}V${n(y(high))}`
    })
    path(`M${steps.join('L')}H380.314Z`, d.edge, 0.42, d.fill)
    for (const [left, right, ticks] of [
      [155.143, 355.112, dateTicks.map(([v]) => v)],
      [380.314, 480.298, d.histTicks.map(histogramX)],
    ] as const) {
      path(`M${left} ${n(y(0))}H${right}`, '#000000', 0.84, 'none', true)
      rect(left, top, right - left, bottom - top, '#000000')
      for (const v of ticks) path(`M${n(v)} ${top}v2.936M${n(v)} ${n(bottom)}v-2.936`)
      for (const v of d.ticks) path(`M${left} ${n(y(v))}h2.936M${right} ${n(y(v))}h-2.936`)
    }
    path(`M${line(2).join('L')}`, d.line, 1.26)
    for (const v of d.ticks) label(151.93, y(v) + 2.75, v.toFixed(day ? 0 : 1).replace('-', '−'), 7.55, 'end')
    label(day ? 135.89 : 128.68, top + 50.123, 'ΔPT (°C)', 7.55, 'middle', false, true)
    label(132.6, top + 2.75, day ? 'a' : 'c', 10, 'start', true)
    label(368.4, top + 2.75, day ? 'b' : 'd', 10, 'start', true)
    for (const row of events) {
      const text = String(row.label ?? '')
      const tx = x(numeric(row, 'days_from_2022_01_01'))
      const ty = y(numeric(row, `${period}_y_c`))
      if (!/^[IVXLCDM]{1,5}$/.test(text) || tx < 155.143 || tx > 355.112 || ty < top || ty > bottom)
        throw Error('Invalid event annotation for the canal figure.')
      label(tx, ty + 2.45, text, 6.7)
    }
    const key = top + 9.898
    path(`M210.16 ${n(key)}h13.422`, d.line, 1.26)
    label(228.8, key + 2.4, 'p50', 6.7, 'start')
    rect(245.727, key - 2.349, 13.422, 4.697, d.inner, 0.84, d.inner)
    label(264.36, key + 2.4, 'p25 – p75', 6.7, 'start')
    rect(301.427, key - 2.349, 13.422, 4.697, d.outer, 0.84, d.outer)
    label(320.1, key - 1.7, 'p75 + 1.5iqr', 4.7, 'start')
    label(320.1, key + 4.44, 'p25 − 1.5iqr', 4.7, 'start')
    rect(day ? 418.68 : 413.75, key - 2.56, 15.1, 5.12, d.edge, 0.42, d.fill)
    label(473.65, key + 2.43, day ? 'Day ΔPT' : 'Night ΔPT', 7.55, 'end')
    items.push('</g>')
  }
  for (const [u, text] of dateTicks) label(u, 273.08, text, 7.55)
  label(255.1275, 283.7, 'Date', 7.55)
  label(430.306, 273.45, 'Frequency', 7.55)

  for (const row of events)
    if (![row.start, row.end].every((value) => /^2022-\d\d-\d\d$/.test(String(value))))
      throw Error('Missing heatwave dates in the canal figure.')
  const eventNotes = events.map((row) => `${row.label} (${row.start} to ${row.end})`)
  const caption = TOMKINS_CAPTION + (eventNotes.length ? ` Heatwave annotations cover ${eventNotes.join(', ')}.` : '')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 368 247" role="img" font-family="DejaVu Sans, sans-serif">
  <title>${escapeXml(TOMKINS_TITLE)}</title>
  <desc>${escapeXml(caption)}</desc>
  <metadata>${escapeXml(caption)}</metadata>
  <rect width="368" height="247" fill="#ffffff"/>
  <g transform="translate(-120 -45)" stroke-linejoin="round">${items.join('\n')}</g>
</svg>`
  return { svg, width, height }
}
