import { MapGradientLegendItem } from '@/components/ui/map-panels'
import type { FieldLegend } from './scales'

/** A Studio scale in a legend: the shared ramp, with each label at its value's place. `masked` is the percent hidden by a threshold. */
export function ScaleRamp({ legend, masked = 0 }: { legend: FieldLegend; masked?: number }) {
  return (
    <div className="ws-ramp" role="group" aria-label={legend.label + ' · ' + legend.unit}>
      <MapGradientLegendItem
        variant="bar"
        aria-hidden="true"
        colors={legend.stops.map(({ color, position }) => color + ' ' + position + '%')}
      />
      {masked > 0 && <div className="ws-ramp-masked" style={{ width: masked + '%' }} />}
      {legend.ticks.map((tick) => (
        <span key={tick.value} style={{ left: tick.position + '%' }}>
          {tick.value}
        </span>
      ))}
    </div>
  )
}
