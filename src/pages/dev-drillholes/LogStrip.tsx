import { GROUPS, METALS, type Assay, type Interval } from '@/lib/drillholes/sites'

const ASSAY_COLOR = '#0e7490'
const DEPTH_STEPS = [5, 10, 20, 25, 50, 100, 200, 500]
const MOST_DEPTH_LABELS = 9
/** Rock names closer together than this share of the depth would print over each other. */
const NAME_GAP_PERCENT = 4
const PPM_PER_PERCENT = 10_000
const amount = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 })
const grade = (ppm: number) => (ppm >= 1000 ? `${amount.format(ppm / PPM_PER_PERCENT)}%` : `${amount.format(ppm)} ppm`)

/** The geology log and one metal's assays, side by side down the hole. */
export function LogStrip({
  depth,
  log,
  assays,
  metal,
}: {
  depth: number
  log: readonly Interval[]
  assays: readonly Assay[]
  /** Index into `METALS`; null when the hole has no assays. */
  metal: number | null
}) {
  const samples =
    metal === null
      ? []
      : assays.flatMap(({ from, to, values }) => {
          const value = values[metal]
          return value === null ? [] : [{ from, to, value }]
        })
  const highest = samples.reduce((most, { value }) => Math.max(most, value), 0)
  const step = DEPTH_STEPS.find((each) => depth / each <= MOST_DEPTH_LABELS) ?? 1000
  const percent = (meters: number) => (meters / depth) * 100
  const band = ({ from, to }: { from: number; to: number }) => ({
    top: `${percent(from)}%`,
    height: `max(1px, ${percent(to - from)}%)`,
  })
  const names: { at: number; unit: string }[] = []
  for (const { from, to, unit } of log) {
    const at = percent((from + to) / 2)
    if (unit && at - (names.at(-1)?.at ?? -Infinity) >= NAME_GAP_PERCENT) names.push({ at, unit })
  }
  return (
    <div className="mt-3 flex min-h-0 flex-1 flex-col text-xs">
      <div className="relative min-h-80 flex-1">
        {Array.from({ length: Math.floor(depth / step) + 1 }, (_, index) => (
          <div
            key={index}
            className="absolute inset-x-0 border-t border-border/70"
            style={{ top: `${percent(index * step)}%` }}
          >
            <span className="absolute left-0 top-0 tabular-nums text-muted-foreground">{index * step} m</span>
          </div>
        ))}
        <div className="absolute inset-y-0 left-12 w-8">
          {log.map((interval, index) => (
            <div
              key={index}
              className="absolute inset-x-0"
              style={{ ...band(interval), background: GROUPS[interval.group].color }}
              title={`${interval.from} to ${interval.to} m: ${interval.unit || GROUPS[interval.group].label}`}
            />
          ))}
        </div>
        {names.map(({ at, unit }) => (
          <span
            key={at}
            className="absolute left-24 w-24 -translate-y-1/2 truncate bg-card pr-1"
            style={{ top: `${at}%` }}
            title={unit}
          >
            {unit}
          </span>
        ))}
        <div className="absolute inset-y-0 left-52 right-0">
          {samples.map((sample, index) => (
            <div
              key={index}
              className="absolute left-0"
              style={{
                ...band(sample),
                width: highest ? `${(sample.value / highest) * 100}%` : 0,
                background: ASSAY_COLOR,
              }}
              title={`${sample.from} to ${sample.to} m: ${grade(sample.value)}`}
            />
          ))}
        </div>
      </div>
      {metal !== null && (
        <p className="mt-2 text-right text-muted-foreground">
          {METALS[metal].label}, highest sample {grade(highest)}
        </p>
      )}
    </div>
  )
}
