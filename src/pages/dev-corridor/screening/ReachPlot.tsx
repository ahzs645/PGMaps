import { FigureMenu } from '@/components/FigureMenu'
import { formatNumber } from '@/lib/format'
import { sectionFigure, SECTION_TIP, type Layer } from '@/lib/section'
import { CorridorPlot } from '../shell/CorridorPlot'
import { km2, ANY_SLOPE, type Limits, type Result } from './model'

const stops = Array.from({ length: 100 }, (_, i) => i + 1)
const ticks = [0, 25, 50, 75, 100].map((value) => ({ value, label: String(value) }))

export function ReachPlot({
  result,
  limits,
  choose,
}: {
  result: Result
  limits: Limits
  choose: (distance: number) => void
}) {
  const title = 'Area passing by distance to a line'
  const peak = Math.max(1, result.distanceCurve[100])
  const rules = [{ x: limits.distance, color: '#edf5ef', print: '#115e59', size: 1.5 }]
  const layers: Layer[] = [
    {
      kind: 'line',
      name: 'Passing area',
      color: '#79e6cb',
      print: '#047857',
      size: 2,
      points: result.distanceCurve.map((y, x) => ({ x, y })),
    },
  ]
  const read = (n: number) => n + ' km · ' + km2(result.distanceCurve[n])
  const wind = 'wind ≥ ' + limits.wind.toFixed(1) + ' m/s at 100 m'
  const solar = 'annual solar ≥ ' + formatNumber(limits.solar) + ' kWh/kWp'
  const resources = limits.resource === 'either' ? wind + ' or ' + solar : limits.resource === 'solar' ? solar : wind
  return (
    <div className="bc-chart">
      <h2 className="flex justify-between gap-2 text-xs">
        <span>Passing area (km²)</span>
        <span className="bc-soft">Line reach (km)</span>
      </h2>
      <FigureMenu
        build={() =>
          sectionFigure({
            title,
            // GraphKit labels are limited to 200 characters, including the description.
            description: [
              'BC ' + km2(result.area) + '. ' + km2(result.unknown) + ' unscored.',
              resources + '.',
              limits.parks ? 'BC exclusions on.' : 'BC exclusions off.',
              limits.slope === ANY_SLOPE ? 'Any slope.' : 'Slope < ' + limits.slope + '°.',
              read(limits.distance) + '.',
              'GWA · NRCan · BC · Mapzen.',
            ].join(' '),
            unit: 'km²',
            xLabel: 'Maximum distance to transmission line (km)',
            layers,
            rules: rules.map((rule) => ({ ...rule, label: limits.distance + ' km' })),
          })
        }
      >
        <CorridorPlot
          label={title}
          layers={layers}
          x={[0, 100]}
          y={[0, peak * 1.08]}
          rules={rules}
          height={85}
          inset={{ left: 37, right: 14, top: 9, bottom: 20 }}
          xAxis={{ ticks }}
          yAxis={{
            ticks: [
              { value: 0, label: '0' },
              { value: peak, label: peak > 999 ? Math.round(peak / 1000) + 'k' : String(peak) },
            ],
          }}
          stops={stops}
          describe={(x) => read(x ?? limits.distance)}
          tip={read}
          tipClassName={SECTION_TIP}
          onSelect={choose}
        />
      </FigureMenu>
      <p className="bc-soft text-2xs">
        At 100 km, {km2(result.distanceCurve[100])} pass. Select the curve to change reach.
      </p>
    </div>
  )
}
