import { monitorDensity } from '../../maps/airquality/density'
import { bcerDensity } from '../../maps/pgdata/bcerData'
import { crimeDensity } from '../../maps/pgdata/crimeData'
import { litterDensity } from '../../maps/pgdata/litterStyle'
import { sectionedLegend, type LegendEntry } from './legend'

export type DensityMetric = 'animals' | 'reports' | 'crashes'
type Ramp = readonly (readonly [number, string])[]

// The zero stop is transparent background, never a measured low value.
function densityKey(title: string, ramp: Ramp, minLabel = 'Lower density', maxLabel = 'Higher density') {
  const colors = ramp.filter(([value]) => value > 0).map(([, color]) => color)
  return {
    title,
    gradient: { colors, minLabel, maxLabel },
    colors,
    minLabel,
    maxLabel,
    entries: [
      { color: colors[0], label: minLabel, symbol: 'area' as const },
      { color: colors.at(-1)!, label: maxLabel, symbol: 'area' as const },
    ],
  }
}

export function densityScale(metric: DensityMetric, ramp: Ramp) {
  return densityKey('Density by ' + metric, ramp)
}

export const pointDensityKeys = {
  air: densityKey('Monitor density', monitorDensity.colorRamp),
  bcer: densityKey('Gas production · 5 years', bcerDensity.colorRamp, 'Lower production', 'Higher production'),
  crime: densityKey('Crime density', crimeDensity.colorRamp),
  openLitterMap: densityKey('Litter density', litterDensity.colorRamp),
}

export function withPointDensity(
  id: keyof typeof pointDensityKeys,
  key: { title: string; subtitle: string; bins: readonly LegendEntry[] },
  showPoints: boolean,
) {
  const density = pointDensityKeys[id]
  return sectionedLegend(
    showPoints ? 'Legend' : density.title,
    [
      ...(showPoints ? [{ title: key.title, entries: key.bins }] : []),
      { ...density, title: showPoints ? density.title : '' },
    ],
    showPoints ? key.subtitle : '',
  )
}
