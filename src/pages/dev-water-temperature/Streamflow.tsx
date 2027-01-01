import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { CalendarDays, Check, Download } from 'lucide-react'
import { RangeControls } from '@pgmaps/geo-toolkit/ui'
import { ChartArea, TimeSeriesChart } from './Charts'
import { csvRows } from '@pgmaps/geo-toolkit/export'
import { Button } from '@/components/ui/button'
import { DashboardActions, DashboardWorkspace, useDashboardLayout } from '@/components/ui/dashboard-workspace'
import { StyledSelect } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { ResponsiveToolbar } from '@/components/ui/responsive-toolbar'
import { TilePane } from '@/components/ui/tiled-workspace'
import { downloadText } from '@/lib/download'
import { fetchJson } from '@/lib/fetchJson'
import { DAY, filterRange, finiteValue, isoDate, normalizeObservations, timestamp, type Station } from './data'
import { dailyWaterFile, waterJson } from './source'
import { useSourceResource } from './useSourceResource'
import { barSelectClass, FLOW_COLUMNS, FLOW_DASHBOARD, type FlowPane } from './workspace'

const GAUGES = [
  { id: '08JC001', name: 'Vanderhoof' },
  { id: '08JC002', name: 'Isle Pierre' },
]
const NECHAKO_MAINSTEM = new Set(['01FW005', '01FW013', '01FW017', '01FW025'])
const HYDAT = 'https://api.weather.gc.ca/collections/hydrometric-daily-mean'
const EXAMPLE = ['2024-06-01', '2024-09-30'] as const

interface GaugeCollection {
  features: {
    properties: {
      STATION_NUMBER: string
      DATE: string
      DISCHARGE: number | null
      DISCHARGE_SYMBOL_EN: string | null
    }
  }[]
}

async function loadFlow(gauge: string, start: string, end: string, signal: AbortSignal) {
  const filter = new URLSearchParams({ f: 'json', STATION_NUMBER: gauge, datetime: `${start}/${end}`, limit: '366' })
  const data = await fetchJson<GaugeCollection>(`${HYDAT}/items?${filter}`, signal)
  return new Map(
    data.features.flatMap(({ properties }) =>
      properties.STATION_NUMBER === gauge
        ? ([
            [properties.DATE, { discharge: finiteValue(properties.DISCHARGE), symbol: properties.DISCHARGE_SYMBOL_EN }],
          ] as const)
        : [],
    ),
  )
}

const chartDates = new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' })

export function Streamflow({
  stations,
  catalogError,
  retryCatalog,
}: {
  stations: Station[]
  catalogError: string
  retryCatalog: () => void
}) {
  const layout = useDashboardLayout(FLOW_DASHBOARD)
  const waterStations = stations.filter((station) => NECHAKO_MAINSTEM.has(station.station_id))
  const [gauge, setGauge] = useState(GAUGES[0].id)
  const [stationId, setStationId] = useState('01FW013')
  const station = waterStations.find((option) => option.station_id === stationId)
  const [draft, setDraft] = useState<readonly [string, string]>(EXAMPLE)
  const [range, setRange] = useState(draft)
  const [zoom, setZoom] = useState<readonly [number, number] | null>(null)
  const start = timestamp(draft[0])
  const end = timestamp(draft[1])
  const valid = Number.isFinite(start) && Number.isFinite(end) && start <= end && end - start < 366 * DAY
  const loadDischarge = useCallback(
    (signal: AbortSignal) => loadFlow(gauge, range[0], range[1], signal),
    [gauge, range],
  )
  const flow = useSourceResource(loadDischarge)
  const water = useDailyWater(station?.filename)
  const rows = useMemo(() => {
    const waterDays = new Map(filterRange(water.data ?? [], range).map((day) => [day.date, day.temp_c]))
    const first = timestamp(range[0])
    const dayCount = Math.round((timestamp(range[1]) - first) / DAY) + 1
    return Array.from({ length: dayCount }, (_, index) => {
      const x = first + index * DAY
      const date = isoDate(x)
      return { x, discharge: flow.data?.get(date)?.discharge ?? null, water: waterDays.get(date) ?? null }
    })
  }, [flow.data, water.data, range])
  const gaugeName = GAUGES.find((option) => option.id === gauge)?.name ?? gauge
  const paired = rows.filter((row) => row.discharge !== null && row.water !== null).length

  const stationPicker = (
    <StyledSelect
      aria-label="Water temperature station"
      title="Water temperature station"
      className={barSelectClass('w-64 shrink')}
      value={station?.station_id ?? ''}
      onChange={(event) => setStationId(event.target.value)}
    >
      <option value="">No water station</option>
      {waterStations.map((option) => (
        <option key={option.station_id} value={option.station_id}>
          {option.station_description}
        </option>
      ))}
    </StyledSelect>
  )
  const heading = (title: string, picker: ReactNode) => (
    <>
      <span className="shrink-0 text-sm font-semibold">{title}</span>
      {picker}
    </>
  )

  const contents: Record<FlowPane, ReactNode> = {
    discharge: (
      <TilePane
        title="Daily discharge"
        heading={heading(
          'Daily discharge',
          <StyledSelect
            aria-label="Streamflow gauge"
            title="Streamflow gauge"
            className={barSelectClass('w-48 shrink')}
            value={gauge}
            onChange={(event) => setGauge(event.target.value)}
          >
            {GAUGES.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name} ({option.id})
              </option>
            ))}
          </StyledSelect>,
        )}
        // With no water station its pane is gone, so the picker that brings it back is here.
        actions={!station && waterStations.length > 0 && stationPicker}
        help="Compares historical daily discharge from Water Survey of Canada with UNBC water temperatures by date. The gauge and temperature station can be on different reaches. Drag across either chart or its navigator to zoom both."
      >
        {() =>
          flow.loading ? (
            <InlineAlert loading>Loading historical discharge…</InlineAlert>
          ) : flow.error ? (
            <InlineAlert tone="error">
              Discharge unavailable.{' '}
              <Button variant="outline" size="sm" onClick={flow.retry}>
                Retry discharge
              </Button>
            </InlineAlert>
          ) : rows.some(({ discharge }) => discharge !== null) ? (
            <ChartArea>
              {(height) => (
                <TimeSeriesChart
                  rows={rows}
                  height={height}
                  range={zoom}
                  onRange={setZoom}
                  label={`Daily discharge at ${gaugeName}`}
                  series={[{ id: 'discharge', label: gaugeName, color: '#0369a1' }]}
                  xAxis={{ format: (time) => chartDates.format(time) }}
                  formatTooltipX={isoDate}
                  yAxis={{ label: 'm³/s' }}
                  formatValue={(value) => `${value.toFixed(1)} m³/s`}
                />
              )}
            </ChartArea>
          ) : (
            <p className="py-3 text-sm text-muted-foreground">No archived discharge for this date range.</p>
          )
        }
      </TilePane>
    ),
    temperature: station && (
      <TilePane title="Daily water temperature comparison" heading={heading('Water temperature', stationPicker)}>
        {() =>
          water.loading ? (
            <InlineAlert loading>Loading water temperatures…</InlineAlert>
          ) : water.error ? (
            <InlineAlert tone="error">
              Temperature unavailable.{' '}
              <Button variant="outline" size="sm" onClick={water.retry}>
                Retry temperature
              </Button>
            </InlineAlert>
          ) : rows.some((row) => row.water !== null) ? (
            <ChartArea>
              {(height) => (
                <TimeSeriesChart
                  rows={rows}
                  height={height}
                  range={zoom}
                  onRange={setZoom}
                  label={`Daily water temperature at ${station.station_description}`}
                  series={[{ id: 'water', label: station.station_code, color: '#b45309' }]}
                  xAxis={{ format: (time) => chartDates.format(time) }}
                  formatTooltipX={isoDate}
                  yAxis={{ label: '°C' }}
                  formatValue={(value) => `${value.toFixed(1)} °C`}
                />
              )}
            </ChartArea>
          ) : (
            <p className="py-3 text-sm text-muted-foreground">No water observations for this date range.</p>
          )
        }
      </TilePane>
    ),
  }

  return (
    <section aria-label="Streamflow comparison" className="contents">
      <DashboardActions width={640}>
        <RangeControls
          label="Streamflow dates"
          start={{ label: 'Streamflow from', type: 'date', value: draft[0] }}
          end={{ label: 'Streamflow to', type: 'date', value: draft[1] }}
          onChange={(field, value) => setDraft(field === 'start' ? [value, draft[1]] : [draft[0], value])}
        />
        {!valid && (
          <span role="status" className="text-xs text-muted-foreground">
            Enter a date range of up to 366 days.
          </span>
        )}
        <ResponsiveToolbar
          size="field"
          tight
          label="Streamflow actions"
          moreLabel="More streamflow actions"
          className="min-w-0 flex-1 basis-40 justify-end"
          actions={[
            {
              id: 'apply',
              label: 'Apply dates',
              icon: Check,
              variant: 'default',
              disabled: !valid || draft.join() === range.join(),
              onSelect: () => {
                setRange(draft)
                setZoom(null)
              },
            },
            {
              id: 'example',
              label: 'Summer 2024',
              ariaLabel: 'Summer 2024 example',
              title: 'Summer 2024 example, with readings from both sources',
              icon: CalendarDays,
              iconOrder: 2,
              disabled: range.join() === EXAMPLE.join() && draft.join() === EXAMPLE.join(),
              onSelect: () => {
                setDraft(EXAMPLE)
                setRange(EXAMPLE)
                setZoom(null)
              },
            },
            {
              id: 'csv',
              label: 'CSV',
              ariaLabel: 'Download daily comparison',
              title: 'Download daily comparison',
              icon: Download,
              iconOrder: 1,
              disabled:
                flow.loading || water.loading || !rows.some((row) => row.discharge !== null || row.water !== null),
              onSelect: () =>
                downloadText(
                  csvRows([
                    ['date', 'gauge', 'discharge_m3_s', 'discharge_symbol', 'water_station', 'water_temp_c'],
                    ...rows.map((row) => [
                      isoDate(row.x),
                      gauge,
                      row.discharge,
                      flow.data?.get(isoDate(row.x))?.symbol,
                      station?.station_id,
                      row.water,
                    ]),
                  ]),
                  `nechako-daily-${gauge}-${range[0]}-to-${range[1]}.csv`,
                  'text/csv;charset=utf-8',
                ),
            },
          ]}
        />
      </DashboardActions>
      {catalogError && (
        <InlineAlert tone="warning">
          UNBC water station catalog unavailable.{' '}
          <Button variant="outline" size="sm" onClick={retryCatalog}>
            Retry catalog
          </Button>
        </InlineAlert>
      )}
      <DashboardWorkspace
        columns={FLOW_COLUMNS}
        contents={contents}
        layout={layout}
        alsoHidden={station ? [] : ['temperature']}
      />
      <footer className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-muted-foreground">
        {flow.data && water.data && (
          <p role="status">
            {paired} paired {paired === 1 ? 'date' : 'dates'} in the applied range.
          </p>
        )}
        <p>The gauge and temperature station can be on different reaches.</p>
        <a className="underline sm:ml-auto" href={HYDAT} target="_blank" rel="noreferrer">
          Water Survey of Canada archive
        </a>
        <a
          className="underline"
          href={`https://wateroffice.ec.gc.ca/report/real_time_e.html?stn=${gauge}`}
          target="_blank"
          rel="noreferrer"
        >
          Current gauge readings
        </a>
      </footer>
    </section>
  )
}

function useDailyWater(filename: string | undefined) {
  const load = useCallback(
    (signal: AbortSignal) =>
      filename ? waterJson(dailyWaterFile(filename), signal).then(normalizeObservations) : Promise.resolve([]),
    [filename],
  )
  return useSourceResource(filename ? load : null)
}
