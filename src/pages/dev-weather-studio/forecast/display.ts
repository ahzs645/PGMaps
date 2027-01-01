import { fieldLegend, type FieldSettings } from '../fields/scales'
import type { ForecastField, ForecastFrame, ForecastRun } from './types'

/** Only use values at this level and hour to name the map. Leave the user's
 * selection intact so a missing frame doesn't change later playback. */
export function forecastDisplay(run: ForecastRun | null, frame: ForecastFrame | null, selected: FieldSettings) {
  const fields = { ...selected }
  const missing = new Set<string>()
  const outlines = fields.scalar === 'ivt' && fields.rivers
  if (!fields.opacity && !fields.extremes && !outlines) fields.scalar = 'none'
  if (run && frame) {
    const available = (key: ForecastField) =>
      run.availableFields.includes(key) && frame.fields[key].some(Number.isFinite)
    const { scalar } = fields
    if (scalar !== 'none' && !available(scalar)) {
      const label = fieldLegend(scalar)!.label
      const total = scalar === 'precipitation' || scalar === 'rain' || scalar === 'snow'
      missing.add(total ? label + ' · ' + frame.accumulationHours + ' h' : label)
      fields.scalar = 'none'
    }
    if (fields.wind !== 'off' && !available('wind')) {
      fields.wind = 'off'
      missing.add(fieldLegend('wind')!.label)
    }
    if ((fields.isobars || fields.centers) && !available('pressure')) {
      fields.isobars = fields.centers = false
      missing.add(fieldLegend('pressure')!.label)
    }
  }
  const warning = missing.size ? [...missing].join(', ') + ' unavailable for this frame.' : null
  return { fields, warning }
}
