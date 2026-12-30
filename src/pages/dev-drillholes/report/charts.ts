import { bars, scatter } from '@/lib/plotExport'
import type { XYChart } from '@/lib/reportFigure'
import { classLabels, NOT_DETECTED } from '@/lib/drillholes/grades'
import { GROUPS } from '@/lib/drillholes/sites'
import type { ReportData } from '@/lib/drillholes/reportData'
import { gradeColors } from '../paints'

export interface ReportChart {
  key: string
  label: string
  caption: string
  chart: XYChart
}

const MAX_ROWS = 24
const count = (n: number) => n.toLocaleString('en-CA')
const limited = (n: number) =>
  n > MAX_ROWS ? ` Showing the first ${MAX_ROWS} of ${count(n)}. All rows are in the evidence file.` : ''
const teal = '#116f74',
  red = '#af3329'

export function reportCharts(d: ReportData): ReportChart[] {
  const figures: ReportChart[] = []
  const first = d.status.slice(0, MAX_ROWS)
  const element = d.element?.column
  if (d.logged > 0 || d.sampled > 0) {
    const label = 'Coverage by hole'
    const caption =
      'Metres covered, counting overlaps once. Coverage stops at the recorded end where known.' +
      limited(d.status.length)
    const data = [{ name: 'Geology', color: teal, values: first.map((s) => s.log.metres) }]
    if (element) data.push({ name: element + ' assayed', color: '#ce772e', values: first.map((s) => s.assays.metres) })
    if (data.some((s) => s.values.some((v) => v > 0)))
      figures.push({
        key: 'coverage',
        label,
        caption,
        chart: bars(
          label,
          'Length (m)',
          first.map((s) => s.hole.site.name),
          data,
          false,
          caption,
          true,
        ),
      })
  }
  if (d.metal === null || !element) return figures
  if (d.rock.length) {
    const label = `${element} by rock group`
    const caption =
      'Assayed length where geology is logged. Shorter samples take precedence in overlaps. Ties are averaged and overlapping rocks share the length.'
    const classes = [NOT_DETECTED, ...classLabels(d.metal)]
    const series = classes
      .map((name, i) => ({ name, color: gradeColors('light')[i], values: d.rock.map((r) => r.classes[i]) }))
      .filter((s) => s.values.some((v) => v > 0))
    figures.push({
      key: 'rock',
      label,
      caption,
      chart: bars(
        label,
        'Length (m)',
        d.rock.map((r) => GROUPS[r.group].label),
        series,
        true,
        caption,
        true,
      ),
    })
  }
  if (d.gold.length) {
    const rows = d.gold.slice(0, MAX_ROWS)
    const label = 'Gold in reported intersections'
    const caption =
      'Length-weighted gold, highest first. Ochre marks an incomplete certificate match. Only contiguous groups with every expected positive result can be recalculated.' +
      limited(d.gold.length)
    figures.push({
      key: 'rank',
      label,
      caption,
      chart: bars(
        label,
        'Au (g/t)',
        rows.map((v) => v.id + ' · ' + v.hole.name),
        [
          {
            name: 'Recalculated gold',
            values: rows.map((r) => r.grade),
            colors: rows.map((v) => (v.allLinked ? teal : '#c47a28')),
          },
        ],
        false,
        caption,
        true,
      ),
    })
  }
  const usable = d.holes.flatMap((h) =>
    h.assays.flatMap((a) => {
      const v = a.values[d.metal!]
      if (v == null || v <= 0) return []
      return [{ x: (a.from + a.to) / 2, y: v, recovery: a.evidence?.recovery }]
    }),
  )
  if (usable.length && usable.length <= 50000) {
    const label = `${element} by sample depth`
    const caption = `${count(usable.length)} detections at downhole midpoints. Non-detects and unsampled intervals are omitted. Each sample is plotted separately.`
    figures.push({
      key: 'depth',
      label,
      caption,
      chart: scatter(label, 'Depth (m)', element + ' (ppm)', [{ name: element, color: teal, points: usable }], caption),
    })
  }
  const recovered = usable.flatMap((p) => (p.recovery === undefined ? [] : [{ x: p.recovery, y: p.y }]))
  if (recovered.length && recovered.length <= 50000) {
    const label = `${element} and core recovery`
    const caption = `${count(recovered.length)} individual samples with both a detection and recovery. Values above 100% are retained for review.`
    const series = [
      { name: 'Up to 100%', color: teal, points: recovered.filter((p) => p.x <= 100) },
      { name: 'Above 100%', color: red, points: recovered.filter((p) => p.x > 100) },
    ].filter((s) => s.points.length)
    figures.push({
      key: 'recovery',
      label,
      caption,
      chart: scatter(label, 'Recovery (%)', element + ' (ppm)', series, caption),
    })
  }
  return figures
}
