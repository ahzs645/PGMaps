import { useCallback, useState } from 'react'
import { ChartArea, TimeSeriesChart } from './Charts'
import { InlineAlert } from '@/components/ui/map-panels'
import { Button } from '@/components/ui/button'
import { TilePane } from '@/components/ui/tiled-workspace'
import { DAY, isoDate, normalizeObservations, normalizeStations, timestamp, type DateRange } from './data'
import { dailyWaterFile, waterJson } from './source'
import { useSourceResource } from './useSourceResource'
import { dailyMeasuredAir, type WeatherRow, type WeatherStation } from './weatherData'

/** Daily water beside the air measured at the same place, for the stations UNBC runs both at. */
export function MeasuredComparison({
  station,
  range,
  weatherRows,
}: {
  station: WeatherStation
  range: NonNullable<DateRange>
  weatherRows: WeatherRow[]
}) {
  const [zoom, setZoom] = useState<readonly [number, number] | null>(null)
  const load = useCallback(
    async (signal: AbortSignal) => {
      const catalog = await waterJson('stations.json', signal)
      const waterStation = normalizeStations(catalog).find((item) => item.station_id === station.id)
      if (!waterStation) throw new Error('The matching station is unavailable in the water catalog.')
      const series = normalizeObservations(await waterJson(dailyWaterFile(waterStation.filename), signal))
      const water = new Map(series.map((item) => [item.date, item.temp_c]))
      const air = dailyMeasuredAir(weatherRows)
      const start = timestamp(range[0])
      const days = Math.round((timestamp(range[1]) - start) / DAY) + 1
      return Array.from({ length: days }, (_, index) => {
        const x = start + index * DAY
        const date = isoDate(x)
        return { x, water: water.get(date) ?? null, air: air.get(date) ?? null }
      })
    },
    [station, range, weatherRows],
  )
  const source = useSourceResource(load)
  const paired = source.data?.filter((row) => row.water !== null && row.air !== null).length ?? 0

  return (
    <TilePane
      title="Co-located temperature comparison"
      heading={<span className="truncate text-sm font-semibold">Water and air at this station</span>}
      help="Matches UNBC’s daily water dates to the weather station’s source calendar dates. A daily air mean requires at least 72 of 96 quarter-hour readings marked Pass (P)."
    >
      {() => (
        <>
          {source.loading && <InlineAlert loading>Loading co-located water and air readings…</InlineAlert>}
          {source.error && (
            <InlineAlert tone="error">
              {source.error}{' '}
              <Button variant="outline" size="sm" onClick={source.retry}>
                Retry
              </Button>
            </InlineAlert>
          )}
          {source.data && (
            <>
              <p role="status" className="shrink-0 text-xs text-muted-foreground">
                {paired} dates with both temperatures.
              </p>
              {source.data.some((row) => row.water !== null || row.air !== null) ? (
                <ChartArea>
                  {(height) => (
                    <TimeSeriesChart
                      rows={source.data!}
                      series={[
                        { id: 'water', label: 'UNBC water mean', color: '#0284c7' },
                        { id: 'air', label: 'Weather station air mean', color: '#a45304' },
                      ]}
                      range={zoom}
                      onRange={setZoom}
                      height={height}
                      label={`${station.name} daily water and measured air temperature`}
                      xAxis={{ format: isoDate }}
                      yAxis={{ label: '°C' }}
                      showPoints
                      formatValue={(value) => `${value.toFixed(1)} °C`}
                    />
                  )}
                </ChartArea>
              ) : (
                <p className="text-sm text-muted-foreground">No daily temperatures are available in this range.</p>
              )}
            </>
          )}
        </>
      )}
    </TilePane>
  )
}
