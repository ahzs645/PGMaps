import { PatternZones, SECTION_TIP, sectionFigure, type Layer, type Rule } from '@/lib/section'
import { CorridorPlot } from '../shell/CorridorPlot'
import { levelColors } from './model'
import { isPast, yearKind, type LimitRecord, type RawYear } from './record'

interface Props {
  record: LimitRecord
  /** The replay's day. Its year and the ones after it are drawn faded. */
  today: string
  unit: string
  name: string
}
const kinds = [
  { level: 'low', name: 'Year under both limits', color: '#8c9196', print: '#57534e' },
  { level: 'medium', name: 'Year past the medium limit', color: levelColors.medium, print: '#b45309' },
  { level: 'high', name: 'Year past the high limit', color: levelColors.high, print: '#b91c1c' },
] as const
const levelOf = (record: LimitRecord, value: number) =>
  isPast(record.limits, 'high', value) ? 'high' : isPast(record.limits, 'medium', value) ? 'medium' : 'low'
const amount = (value: number, unit: string) => `${value}${unit === '%' ? '%' : ` ${unit}`}`

const limitRules = ({ limits }: LimitRecord, unit: string, labels: boolean): Rule[] =>
  (['high', 'medium'] as const).map((level) => ({
    y: limits[level],
    color: levelColors[level],
    print: level === 'high' ? '#b91c1c' : '#b45309',
    size: 1.5,
    dash: [4, 3],
    ...(labels ? { label: `${level === 'high' ? 'High' : 'Medium'} limit, ${amount(limits[level], unit)}` } : {}),
  }))

function layersOf(record: LimitRecord, years: readonly RawYear[], look: Partial<Layer>, top?: number): Layer[] {
  const read = years.filter((year): year is [number, number, number, number, number] => year[4] !== null)
  return kinds.map(({ level, ...kind }) => ({
    kind: 'stems',
    ...kind,
    ...look,
    points: read
      .filter((year) => levelOf(record, year[4]) === level)
      .map((year) => ({ x: year[0], y: year[4], ...(top === undefined ? {} : { to: top }) })),
  }))
}
const dotsOf = (moments: LimitRecord['moments'] = [], look: Partial<Layer> = {}): Layer => ({
  kind: 'dots',
  name: 'Highest moment of a year',
  color: '#7fc4ff',
  print: '#2563eb',
  size: 1.8,
  ...look,
  points: moments.map(([day, value]) => ({ x: Number(day.slice(0, 4)), y: value })),
})
const titleOf = ({ record, name }: Props) =>
  `${name}, ${record.limits.direction === 'above' ? 'highest' : 'lowest'} ${record.moments ? 'day average' : 'reading'} of each year`

export function recordFigure(props: Props) {
  const { record, today, unit } = props
  const named = (want: string) =>
    record.years
      .filter((year) => yearKind(year) === want)
      .map(([year]) => year)
      .join(', ') || 'none'
  return sectionFigure({
    title: titleOf(props),
    description: `Years with no readings: ${named('none')}. Years read in part: ${named('part')}.`,
    xLabel: 'Year',
    unit,
    layers: [...layersOf(record, record.years, {}), ...(record.moments ? [dotsOf(record.moments)] : [])],
    rules: [...limitRules(record, unit, true), { x: Number(today.slice(0, 4)), label: 'Replay' }],
  })
}

export function RecordChart(props: Props) {
  const { record, today, unit } = props
  const { years, limits, moments = [] } = record
  const own = Number(today.slice(0, 4))
  const [first, last] = [years[0][0], years.at(-1)![0]]
  const values = [
    ...years.flatMap((year) => year[4] ?? []),
    ...moments.map(([, value]) => value),
    limits.high,
    limits.medium,
  ]
  const top = Math.max(...values) * 1.05
  // Where low is the danger, a column hangs from the top, so a longer one is still the worse year.
  const hang = limits.direction === 'below' ? top : undefined
  const size = Math.min(6, Math.max(1.6, 190 / years.length))
  const [past, later] = [years.filter(([year]) => year < own), years.filter(([year]) => year >= own)]
  const spans = (want: string) =>
    years.filter((year) => yearKind(year) === want).map(([year]) => [year - 0.5, year + 0.5] as const)
  const words = (at: number) => {
    const year = years.find((item) => item[0] === at)
    if (!year || year[4] === null) return `${at}: no readings`
    const moment = moments.find(([day]) => day.startsWith(String(at)))
    const days = (count: number) => `${count} day${count === 1 ? '' : 's'}`
    return [
      `${at}: ${limits.direction === 'above' ? 'highest' : 'lowest'} ${amount(year[4], unit)}`,
      moment && `Highest moment ${amount(moment[1], unit)}`,
      `${days(year[2])} past ${amount(limits.medium, unit)}, ${year[3]} past ${amount(limits.high, unit)}`,
      yearKind(year) === 'part' && `only ${days(year[1])} read`,
    ]
      .filter(Boolean)
      .join('. ')
  }
  const step = last - first > 60 ? 20 : last - first > 25 ? 10 : 5
  const ticks = Array.from({ length: Math.floor(last / step) - Math.ceil(first / step) + 1 }, (_, i) => {
    const value = (Math.ceil(first / step) + i) * step
    return { value, label: String(value) }
  })
  return (
    <CorridorPlot
      label={titleOf(props)}
      layers={[
        ...layersOf(record, past, { size }, hang),
        ...layersOf(record, later, { size, opacity: 0.45 }, hang),
        dotsOf(moments.filter(([day]) => day < today)),
        dotsOf(
          moments.filter(([day]) => day >= today),
          { opacity: 0.45 },
        ),
      ]}
      x={[first - 0.7, last + 0.7]}
      y={[0, top]}
      height={132}
      inset={{ left: 34, right: 2, top: 14, bottom: 18 }}
      rules={[
        ...limitRules(record, unit, false),
        { x: own - 0.5, color: '#ffffff', opacity: 0.6, label: 'This replay' },
      ]}
      xAxis={{ ticks }}
      yAxis={{ ticks: [limits.high, limits.medium].map((value) => ({ value, label: String(value) })) }}
      stops={years.map(([year]) => year)}
      describe={(at) => (at === null ? titleOf(props) : words(at))}
      tip={(at) => words(at)}
      tipClassName={`${SECTION_TIP} max-w-48`}
      within={(frame) => (
        <>
          <PatternZones
            frame={frame}
            spans={spans('none')}
            pattern="hatch"
            color="hsl(var(--foreground))"
            opacity={0.45}
          />
          <PatternZones
            frame={frame}
            spans={spans('part')}
            pattern="dots"
            color="hsl(var(--foreground))"
            opacity={0.45}
          />
        </>
      )}
    />
  )
}
