import { crossingTime, valueAt, type WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import { parseStatement, printStatement, type WatchStatement } from '@pgmaps/geo-toolkit/calculations/watch-statement'
import { clock, inHours, midSentence, type TwinAsset, type TwinCondition, type TwinSite } from './model'
import { dayRain } from './models'

/** One set of readings the Ask page can be asked for. */
export interface Metric {
  id: string
  label: string
  unit: string
  digits: number
  from: string
  source: string
  series: (site: TwinSite, asset: string | null) => WatchSample[] | null
  condition?: (site: TwinSite, asset: string | null) => TwinCondition | undefined
}
const station = (
  id: string,
  label: string,
  unit: string,
  digits: number,
  pick: 'temp' | 'humidity' | 'wind' | 'rain',
): Metric => ({
  id,
  label,
  unit,
  digits,
  from: 'Measured',
  source: 'Environment Canada hourly climate',
  series: (site) => site.stations[0][pick],
})
export const metrics: Metric[] = [
  station('temperature', 'Air temperature', '°C', 0, 'temp'),
  station('humidity', 'Humidity', '%', 0, 'humidity'),
  station('wind', 'Wind', 'km/h', 0, 'wind'),
  station('rain', 'Rain', 'mm/h', 1, 'rain'),
  {
    ...station('rain_24h', 'Rain in 24 h', 'mm', 0, 'rain'),
    from: 'Derived',
    series: (site) => dayRain(site.stations[0]),
  },
]

export interface Answer {
  id: number
  question: string
  statement: string
  /** One plain sentence. */
  says: string
  gauges: { label: string; value: number; min: number; max: number; unit: string; digits: number; threshold?: number }[]
  charts: {
    label: string
    series: WatchSample[]
    unit: string
    digits: number
    threshold?: { value: number; label: string }
    time: number
  }[]
  rows: { name: string; value: string; note: string }[]
  provenance: string
  /** Set when a statement could not be run. */
  error?: string
  follow: string[]
  took: number
}

/** The metrics of a place: its stations' and every condition's own. */
export function metricsAt(site: TwinSite): Metric[] {
  const own = new Map<string, Metric>()
  for (const condition of site.conditions) {
    if (metrics.some((metric) => metric.id === condition.metric)) continue
    own.set(condition.metric, {
      id: condition.metric,
      label: condition.readingOf[0].toUpperCase() + condition.readingOf.slice(1),
      unit: condition.unit,
      digits: condition.digits,
      from: condition.provenance,
      source: condition.sources.map((source) => source.label).join(', '),
      series: () => condition.series,
      condition: () => condition,
    })
  }
  return [...metrics, ...own.values()]
}

export function placeSite(
  sites: TwinSite[],
  assets: TwinAsset[],
  place: string | null,
  fallback: TwinSite,
): TwinSite | null {
  if (!place) return fallback
  const name = place.toLowerCase()
  const site = sites.find((item) => [item.id, item.name.toLowerCase(), item.region.toLowerCase()].includes(name))
  if (site) return site
  const asset = assets.find((item) => item.id.toLowerCase() === name || item.name.toLowerCase() === name)
  return asset ? sites.find((item) => item.id === asset.site)! : null
}

const suggestions = (site: TwinSite) => {
  const [first] = site.conditions
  return [
    `Why is ${midSentence(first.name)} watched?`,
    'What needs my attention?',
    'How much rain in the last 3 days?',
    'What gets worse first?',
  ]
}

/** Turns plain words into a statement, by the words in them. Nothing is guessed at: no match says so. */
export function toStatement(question: string, site: TwinSite): string | null {
  const text = question.toLowerCase()
  const place = `where place = '${site.id}'`
  const window = /week|7 d|(last|past) (few|\d+) days/.test(text)
    ? " between '-3d' and 'now'"
    : /tomorrow|next|ahead|will|when/.test(text)
      ? " between 'now' and '+3d'"
      : ''
  const has = (pattern: RegExp) => pattern.test(text)
  const metric = metricsAt(site).find((item) => has(new RegExp(`\\b${item.id.replace(/_/g, '[ _]')}\\b`)))
  if (metric) return `select ${window ? '' : 'latest '}${metric.id} ${place}${window}`
  if (has(/rain|wet|storm/)) return `select ${window ? 'rain_24h' : 'latest rain, rain_24h'} ${place}${window}`
  if (has(/wind|gust|blow/)) return `select ${window ? 'wind' : 'latest wind'} ${place}${window}`
  const named = (item: TwinCondition) =>
    site.lines.some(
      (line) =>
        line.asset === item.asset && [line.id, line.name, item.asset].some((name) => text.includes(name.toLowerCase())),
    )
  const byKind = (kinds: string[]) =>
    kinds
      .flatMap((kind) => site.conditions.filter((item) => item.kind === kind))
      // The line asked about, where one is named.
      .sort((a, b) => Number(named(b)) - Number(named(a)))[0] as TwinCondition | undefined
  const found = has(/fire|front|burn/)
    ? byKind(['fire', 'fuel'])
    : has(/river|flood|flow/)
      ? byKind(['river'])
      : has(/bank|erosion|expos/)
        ? byKind(['erosion'])
        : has(/slope|slide|ground|stab/)
          ? byKind(['slope'])
          : has(/\bdig|excavat|work|activity/)
            ? byKind(['digging', 'rupture'])
            : has(/tree|clear|canopy|veget/)
              ? byKind(['clearance'])
              : has(/dry|fuel/)
                ? byKind(['fuel'])
                : undefined
  if (found) return `select ${found.metric} ${place} between '-1d' and '+3d'`
  if (has(/hot|temperature|cold|warm|weather/)) return `select latest temperature, humidity, wind, rain ${place}`
  return null
}

let next = 0
const base = (question: string, statement: string, site: TwinSite): Answer => ({
  id: ++next,
  question,
  statement,
  says: '',
  gauges: [],
  charts: [],
  rows: [],
  provenance: '',
  follow: suggestions(site)
    .filter((item) => item !== question)
    .slice(0, 3),
  took: 0,
})

export function answer(question: string, sites: TwinSite[], assets: TwinAsset[], site: TwinSite): Answer {
  const started = performance.now()
  const finish = (value: Answer): Answer => ({ ...value, took: performance.now() - started })
  const text = question.trim()
  if (/attention|priorit|worst|worse|urgent|open condition/i.test(text) && !/^(select|watch)\s/i.test(text)) {
    const rows = site.conditions
      .map((condition) => ({
        condition,
        value: valueAt(condition.series, 0),
        at: crossingTime(condition.series, condition.rule.high, condition.rule.direction, 0),
      }))
      .sort((a, b) => (a.at ?? 1e6) - (b.at ?? 1e6))
    const past = rows.filter((row) => row.at === 0)
    const soon = rows.find((row) => row.at)
    return finish({
      ...base(
        text,
        `select latest ${[...new Set(rows.map((row) => row.condition.metric))].join(', ')} where place = '${site.id}'`,
        site,
      ),
      says: `${past.length ? `${past.length} ${past.length === 1 ? 'reading is' : 'readings are'} past the high-risk threshold` : 'Nothing is past its high-risk threshold'}${soon ? `; ${midSentence(soon.condition.name)} at ${soon.condition.place} is next, ${inHours(soon.at!)}` : ''}.`,
      rows: rows.map(({ condition, value, at }) => ({
        name: `${condition.name}, ${condition.place}`,
        value: `${value.toFixed(condition.digits)} ${condition.unit}`.trim(),
        note:
          at === null ? 'stays under high risk' : at === 0 ? 'past the threshold' : `reaches high risk ${inHours(at)}`,
      })),
      provenance: 'Every condition at this place, at its best estimate.',
    })
  }
  if (/^why/i.test(text)) {
    const words = text.toLowerCase()
    const condition =
      site.conditions.find(
        (item) => words.includes(item.name.toLowerCase()) || words.includes(item.place.toLowerCase()),
      ) ?? site.conditions[0]
    return finish({
      ...run(
        text,
        `select ${condition.metric} where place = '${site.id}' between '-1d' and '+3d'`,
        sites,
        assets,
        site,
      ),
      says: `${condition.about} ${condition.drivers.map((driver) => `${driver.label}: ${driver.now}.`).join(' ')}`,
    })
  }
  if (/(clos|near).*(river|creek|bank)|(river|creek).*(clos|near)/i.test(text) && site.clearance) {
    const rows = site.lines
      .flatMap((line) => (site.clearance![line.id] ?? []).map(([km, metres]) => ({ line: line.name, km, metres })))
      .sort((a, b) => a.metres - b.metres)
      // One place a kilometre, or the closest bend fills the list.
      .filter(
        (row, i, all) => all.findIndex((other) => other.line === row.line && Math.abs(other.km - row.km) < 1) === i,
      )
      .slice(0, 6)
    return finish({
      ...base(text, '', site),
      says: `The mapped river comes closest to ${rows[0].line} at km ${rows[0].km.toFixed(1)}, ${rows[0].metres.toFixed(0)} m away. Where it reads 0 the pipe crosses it.`,
      rows: rows.map((row) => ({
        name: `${row.line}, km ${row.km.toFixed(1)}`,
        value: `${row.metres.toFixed(0)} m`,
        note: 'river to the pipe',
      })),
      provenance:
        'Measured every 250 m between the mapped river and the mapped pipe. The bank moves; the map does not.',
    })
  }
  if (/how much rain/i.test(text) && /last|past|since|week|days/i.test(text)) {
    const [{ name, rain }] = site.stations
    const asked = /week|7 d/i.test(text) ? 168 : 24 * Number(/(\d+) days?/i.exec(text)?.[1] ?? 3)
    const from = Math.max(-asked, Math.ceil(rain[0][0]))
    const total = rain.reduce((sum, [time, value]) => (time > from && time <= 0 ? sum + value : sum), 0)
    return finish({
      ...run(text, `select rain where place = '${site.id}' between '${from}h' and 'now'`, sites, assets, site),
      says: `${total.toFixed(0)} mm fell at ${name} in the ${-from} h to now.${-from < asked ? ' That is as far back as this replay holds.' : ''}`,
    })
  }
  // What a report says is told from the report, not from a chart of a number that never changes.
  const dig = site.conditions.find((item) => item.kind === 'digging')
  if (
    dig &&
    !/^(select|watch)\s/i.test(text) &&
    /\bdig|excavat|locate|consent|contravention|against the law|illegal/i.test(text)
  )
    return finish({
      ...base(text, `select latest ${dig.metric} where place = '${site.id}'`, site),
      says: `${dig.about} ${/who|own|land|serve|name/i.test(text) ? 'The report does not name the party digging or the landowner. ' : ''}${/law|illegal|allow|consent/i.test(text) ? 'Work within 30 m of a pipeline needs a locate and written consent first. Whether this breaks the law is for counsel. ' : ''}`.trim(),
      rows: (dig.clues ?? []).map((clue, i) => ({ name: `On record ${i + 1}`, value: '', note: clue })),
      provenance: 'From the public report. Its position is good to about 1 km.',
    })
  const statement = /^(select|watch)\s/i.test(text) ? text : toStatement(text, site)
  if (!statement)
    return finish({
      ...base(text, '', site),
      error:
        'I match words to readings, and none of these words is one I hold. Ask about rain, wind, the river, the fire, a slope, digging or trees, or write a statement.',
    })
  return finish(run(text, statement, sites, assets, site))
}

const ratios: Record<string, number> = {
  'm/s>km/h': 3.6,
  'km/h>m/s': 1 / 3.6,
  'm>km': 0.001,
  'km>m': 1000,
  'cm>m': 0.01,
}
function run(question: string, text: string, sites: TwinSite[], assets: TwinAsset[], here: TwinSite): Answer {
  const parsed = parseStatement(text)
  const blank = base(question, text, here)
  if (!parsed.ok) return { ...blank, error: parsed.error }
  const { statement } = parsed
  const site = placeSite(sites, assets, statement.place, here)
  const printed = { ...blank, statement: printStatement(statement as WatchStatement) }
  if (!site)
    return {
      ...printed,
      error: `There is no place called '${statement.place}'. Try ${sites.map((item) => `'${item.id}'`).join(', ')}.`,
    }
  const held = metricsAt(site)
  const wanted = statement.kind === 'watch' ? [statement.metric] : statement.metrics
  const found = wanted.map((id) => held.find((metric) => metric.id === id.toLowerCase()))
  const missing = wanted.find((_, i) => !found[i])
  if (missing)
    return {
      ...printed,
      error: `${site.name} has no reading called ${missing}. It has ${held.map((metric) => metric.id).join(', ')}.`,
    }
  const list = found as Metric[]
  // A limit in another unit is turned into the reading's own, or turned down: never read as if it were.
  const asked = statement.kind === 'watch' ? statement.unit.toLowerCase() : ''
  const factor = !asked || asked === list[0].unit.toLowerCase() ? 1 : ratios[`${asked}>${list[0].unit}`]
  if (!factor) return { ...printed, error: `${list[0].label} is held in ${list[0].unit || 'no unit'}, not ${asked}.` }
  const show = (metric: Metric, value: number) => `${value.toFixed(metric.digits)} ${metric.unit}`.trim()
  const provenance = list
    .map((metric) => `${metric.label}: ${metric.from.toLowerCase()} to now, ${metric.source}`)
    .join('. ')

  if (statement.kind === 'watch') {
    const [metric] = list
    const series = metric.series(site, null)!
    const limit = Math.round(statement.threshold * factor * 100) / 100
    const at = crossingTime(series, limit, statement.direction, 0)
    return {
      ...printed,
      says:
        at === null
          ? `${metric.label} stays ${statement.direction === 'above' ? 'under' : 'over'} ${limit} ${metric.unit} through this outlook.`
          : at === 0
            ? `${metric.label} is already ${statement.direction} ${limit} ${metric.unit}.`
            : `${metric.label} goes ${statement.direction} ${limit} ${metric.unit} ${inHours(at)}, ${clock(site, at)}.`,
      charts: [
        {
          label: metric.label,
          series: series.filter(([time]) => time >= -24 && time <= 96),
          unit: metric.unit,
          digits: metric.digits,
          threshold: { value: limit, label: `${statement.direction} ${limit}` },
          time: at ?? 0,
        },
      ],
      provenance,
    }
  }
  const window = statement.window
  if (statement.reduce === 'latest' || (!window && statement.reduce === 'series')) {
    return {
      ...printed,
      says: `${list.map((metric) => `${metric.label.toLowerCase()} is ${show(metric, valueAt(metric.series(site, null)!, 0))}`).join(', ')} at ${site.name}, ${clock(site, 0)}.`.replace(
        /^./,
        (letter) => letter.toUpperCase(),
      ),
      gauges: list.slice(0, 4).map((metric) => {
        const series = metric.series(site, null)!
        const values = series.map(([, value]) => value)
        const condition = metric.condition?.(site, null)
        return {
          label: metric.label,
          value: valueAt(series, 0),
          min: Math.min(0, Math.floor(Math.min(...values))),
          max: Math.max(1, Math.ceil(Math.max(...values, condition?.rule.high ?? 0) * 1.05)),
          unit: metric.unit,
          digits: metric.digits,
          threshold: condition?.rule.high,
        }
      }),
      rows: list.map((metric) => ({
        name: metric.label,
        value: show(metric, valueAt(metric.series(site, null)!, 0)),
        note: metric.from,
      })),
      provenance,
    }
  }
  const [from, to] = window ? [window.fromHours, window.toHours] : [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]
  const cut = list.map((metric) => {
    const series = metric.series(site, null)!
    const [start, end] = [Math.max(from, series[0][0]), Math.min(to, series[series.length - 1][0])]
    const inner = series.filter(([time]) => time > start && time < end)
    return { metric, series: [[start, valueAt(series, start)], ...inner, [end, valueAt(series, end)]] as WatchSample[] }
  })
  const rows = cut.map(({ metric, series }) => {
    const values = series.map(([, value]) => value)
    const top = series.reduce((a, b) => (b[1] > a[1] ? b : a))
    const bottom = series.reduce((a, b) => (b[1] < a[1] ? b : a))
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length
    return { metric, top, bottom, mean }
  })
  const words = rows.map(({ metric, top, bottom, mean }) =>
    statement.reduce === 'min'
      ? `${metric.label} is lowest at ${show(metric, bottom[1])}, ${clock(site, bottom[0])}`
      : statement.reduce === 'mean'
        ? `${metric.label} averages ${show(metric, mean)}`
        : `${metric.label} runs from ${show(metric, bottom[1])} to ${show(metric, top[1])}, highest ${clock(site, top[0])}`,
  )
  return {
    ...printed,
    says: `${words.join('. ')}.`,
    charts: cut.map(({ metric, series }) => {
      const condition = metric.condition?.(site, null)
      return {
        label: metric.label,
        series,
        unit: metric.unit,
        digits: metric.digits,
        threshold: condition && { value: condition.rule.high, label: condition.thresholdLabel },
        time: Math.min(series[series.length - 1][0], Math.max(series[0][0], 0)),
      }
    }),
    rows: rows.flatMap(({ metric, top, bottom, mean }) => [
      { name: `${metric.label}, highest`, value: show(metric, top[1]), note: clock(site, top[0]) },
      { name: `${metric.label}, lowest`, value: show(metric, bottom[1]), note: clock(site, bottom[0]) },
      { name: `${metric.label}, mean`, value: show(metric, mean), note: `${cut[0].series.length} readings` },
    ]),
    provenance,
  }
}

export function questions(site: TwinSite): string[] {
  const kinds = new Set(site.conditions.map((item) => item.kind))
  return [
    'What needs my attention?',
    `Why is ${midSentence(site.conditions[0].name)} watched?`,
    ...(kinds.has('fire') ? ['When will the fire reach the line?'] : []),
    ...(kinds.has('river') ? ['How high will the river go?'] : []),
    ...(kinds.has('erosion') ? ['How much bank is left?'] : []),
    ...(kinds.has('slope') ? ['Is the slope stable?'] : []),
    ...(kinds.has('clearance') ? ['How close are the trees?'] : []),
    'How much rain in the last week?',
    `select latest temperature, humidity, wind, rain where place = '${site.id}'`,
    `watch wind at '${site.id}' above 25 km/h`,
  ].slice(0, 8)
}
