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
