'use dom'

import type { DOMProps } from 'expo/dom'
import { WeatherChart } from '@/components/map/WeatherChart'
import type { PointForecast } from '@/lib/weather/pointForecast'
import type { TemperatureDisplay } from '@/lib/weather/forecastUnits'

// Only the chart crosses into the bundled DOM view, as with TrailProfileDOM: the forecast request, the model
// picker and the credit stay in the native app.
type Props = {
  dom?: DOMProps
  forecast: PointForecast
  display: TemperatureDisplay
  dark: boolean
}

export default function WeatherChartDOM({ forecast, display, dark }: Props) {
  return (
    <>
      <style>{'body{margin:0;background:transparent}'}</style>
      <WeatherChart forecast={forecast} display={display} dark={dark} />
    </>
  )
}
