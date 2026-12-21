import { chartsOptions, type ReportChapter } from './reportSettings'
import { sheetGrades } from './sheetGrades'
import { axisLabels, linePanel, panelsFigure } from '@/lib/analysisFigures'
import { formatStationLabel } from './roadStationing'
import type { RoadAnalysis } from './types'

/** Keep the actual sampled cross-section areas. Quantities across gaps are never reconstructed. */
export function roadProfileFigure({ stations, stationing }: Pick<RoadAnalysis, 'stations' | 'stationing'>) {
  const name = (c: number) => formatStationLabel(c, stationing)
  const line = (
    label: string,
    color: string,
    key: 'groundElevation' | 'designElevation' | 'cutAreaM2' | 'fillAreaM2',
  ) => ({
    label,
    color,
    points: stations.map((s) => ({
      x: s.chainage,
      y: !s.complete && (key === 'cutAreaM2' || key === 'fillAreaM2') ? null : s[key],
      note: name(s.chainage) + ' · ' + s.chainage.toFixed(1) + ' m',
    })),
  })
  return panelsFigure(
    'Road profile and earthwork',
    'Station · chainage in metres in the data file',
    [
      linePanel('Elevation', 'm', [
        line('Ground', '#a07845', 'groundElevation'),
        line('Design', '#0d9488', 'designElevation'),
      ]),
      linePanel('Section area', 'm²', [line('Cut', '#d97706', 'cutAreaM2'), line('Fill', '#3b82f6', 'fillAreaM2')]),
    ],
    {
      ticks: axisLabels(
        stations.map((s) => s.chainage),
        name,
      ),
    },
    'Samples at calculated stations. Incomplete sections have no cut or fill area. Elevation and area have independent scales.',
  )
}

/** The same calculated stations as a charts chapter. Keep the source sheet for scaled engineering output. */
export function chapterFigure(analysis: RoadAnalysis, chapter: ReportChapter) {
  const start = chapter.startM ?? 0,
    end = chapter.endM ?? analysis.length
  const stations = analysis.stations.filter((s) => s.chainage >= start - 1e-6 && s.chainage <= end + 1e-6)
  if (!stations.length) throw Error('There are no calculated stations in this chapter.')
  const label = (x: number) => formatStationLabel(x, analysis.stationing)
  const { designGrades, groundGrades } = sheetGrades(stations)
  function trace(name: string, values: (number | null)[]) {
    return { label: name, points: stations.map((s, i) => ({ x: s.chainage, y: values[i], note: label(s.chainage) })) }
  }
  return panelsFigure(
    chapter.title || 'Road charts',
    'Chainage (m)',
    chartsOptions(chapter).panels.map((panel) => {
      if (panel === 'grade')
        return linePanel('Grade', '%', [trace('Ground', groundGrades), trace('Design', designGrades)])
      if (panel === 'mass')
        return linePanel('Mass haul', 'm³', [
          trace(
            'Balance',
            stations.map((s) => s.massM3),
          ),
        ])
      return linePanel('Elevation', 'm', [
        trace(
          'Ground',
          stations.map((s) => s.groundElevation),
        ),
        trace(
          'Design',
          stations.map((s) => s.designElevation),
        ),
      ])
    }),
    {
      ticks: axisLabels(
        stations.map((s) => s.chainage),
        label,
      ),
    },
    'Calculated stations across the chapter. Use the plot book for scale, interval bands and design limits.',
  )
}
