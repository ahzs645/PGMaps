import { ShareBars } from '@/components/ui/share-bars'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { bins } from '../forest-patches/project'
import { CLASS_COLOURS, scheduleColour, sizeLabel, UNCLASSIFIED_COLOUR } from './colors'

const colours = [...bins.map((bin) => CLASS_COLOURS[bin]), UNCLASSIFIED_COLOUR]
const area = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
const count = new Intl.NumberFormat()
type Series = { name: string; values: (number | null)[] }
export type Metric = 'share' | 'area' | 'count'

/** Keep the order of labels, bars and values identical, including on a narrow sidebar.
 * The two sides can have different denominators. Never stack them into one total. */
export function PatchClassChart({
  label,
  labels,
  series,
  metric,
}: {
  label: string
  labels: readonly string[]
  series: Series[]
  metric: Metric
}) {
  const dark = useTheme().resolvedTheme === 'dark'
  const lines = series.map(({ name }, i) => ({
    name,
    color: i === 2 ? 'hsl(var(--muted-foreground))' : scheduleColour(i, dark),
  }))
  const max = metric === 'share' ? 100 : Math.max(...series.flatMap((s) => s.values.map((v) => v ?? 0))) || 1
  const format = (value: number | null) => {
    if (value === null) return '—'
    if (metric === 'count') return count.format(value)
    if (metric === 'share') return value > 0 && value < 0.05 ? '<0.1%' : value.toFixed(1) + '%'
    return (value > 0 && value < 0.005 ? '<0.01' : area.format(value)) + ' ha'
  }
  return (
    <figure aria-label={label} className="space-y-2">
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 font-medium">
        {lines.map(({ name, color }) => (
          <span className="inline-flex items-center gap-1.5" key={name}>
            <span aria-hidden className="h-1.5 w-3 rounded-full" style={{ backgroundColor: color }} />
            {name}
          </span>
        ))}
      </figcaption>
      <ShareBars
        className="space-y-2.5 text-xs"
        layout="stacked"
        series={lines}
        max={max}
        items={labels.map((name, i) => {
          const values = series.map((s) => s.values[i])
          return {
            key: name,
            label: (
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ backgroundColor: colours[i] }} />
                {sizeLabel(i, name)}
              </span>
            ),
            values,
            display: (
              <span className="inline-flex gap-1.5">
                {values.map((value, j) => (
                  <span key={j}>
                    {j > 0 && (
                      <span aria-hidden className="mr-1.5 text-muted-foreground">
                        /
                      </span>
                    )}
                    <span className="sr-only">{lines[j].name} </span>
                    {format(value)}
                  </span>
                ))}
              </span>
            ),
          }
        })}
      />
    </figure>
  )
}
