/**
 * The reader's choice of the temperature weather readouts lead with (settings, **Weather**), kept in the app's
 * state as `temperatureDisplay` and provided once round the app, like the bearing reference.
 */
import { createContext, useContext } from 'react'
import { DEFAULT_TEMPERATURE_DISPLAY, type TemperatureDisplay } from '@/lib/weather/forecastUnits'

export const TemperatureDisplayContext = createContext<TemperatureDisplay>(DEFAULT_TEMPERATURE_DISPLAY)

export function useTemperatureDisplay(): TemperatureDisplay {
  return useContext(TemperatureDisplayContext)
}
