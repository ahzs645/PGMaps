import { readXYChart } from '@/lib/reportFigure'
import type { ReportFacts } from './report'

/** Use the same effective cuts as the adjacent table. Alternatives can overlap, so never stack them. */
export function scheduleFigure({ schedules, projectName }: ReportFacts) {
  if (schedules.length > 64) throw Error('Use the schedule table alone for more than 64 schedules.')
  return readXYChart({
    kind: 'xy',
    version: 1,
    source: projectName.slice(0, 200),
    options: {
      width: 1050,
      height: Math.max(290, 110 + 24 * schedules.length),
      view: 'bar',
      horizontal: true,
      legend: 'none',
      grid: true,
      yLabel: 'Gross hectares',
      description: 'Gross area of effective cuts by schedule. Alternatives can overlap.',
      categories: schedules.map((s, i) => (String(i + 1) + ' · ' + s.name).slice(0, 200)),
    },
    series: [{ name: 'Gross hectares', points: schedules.map((s, i) => [i, s.area]) }],
  })
}
