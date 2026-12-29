import { useCallback, useMemo, useRef, useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { CartesianChart } from '@/components/CartesianChart'
import { Button } from '@/components/ui/button'
import {
  DashboardActions,
  DashboardLayoutPicker,
  DashboardWorkspace,
  useDashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { CheckboxField, NumberField, SelectField } from '@/components/ui/form-field'
import { MapPaneLegend } from '@/components/ui/map-key'
import { InlineAlert } from '@/components/ui/map-panels'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { StyledSelect } from '@/components/ui/styled-select'
import { TilePane } from '@/components/ui/tiled-workspace'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { useElementSize } from '@/hooks/useElementSize'
import type { StorageRequest } from '@/lib/goldflow/runs.worker'
import { cappedShare, shelterNeeded } from '@/lib/goldflow/storage'
import type { Season, Study } from '@/lib/goldflow/study'
import { inventory, stayedBySize, zonesBetween, ZONES } from '@/lib/goldflow/zones'
import { Timeline } from '../../../vendor/graph-kit/src/interactive/Timeline'
import { CreekMap, type ReachLook } from './CreekMap'
import { digits, FIELD, NONE, percent, RAMP, rampColor, REST_LOOK, sizeText, STAYED } from './look'
import { SIZES, storageDefaults, waterOf, type StorageSettings } from './settings'
import type { Done, useRun } from './useRun'
import { STORAGE, STORAGE_COLUMNS, type StoragePane } from './workspaces'

const AXIS = { stroke: 'hsl(var(--muted-foreground))', fontFamily: 'inherit' }

function StorageFields({
  study,
  settings,
  onSettings,
}: {
  study: Study
  settings: StorageSettings
  onSettings: (settings: StorageSettings) => void
}) {
  const set = (more: Partial<StorageSettings>) => onSettings({ ...settings, ...more })
  const { cracks } = settings
  const crack = (more: Partial<StorageSettings['cracks']>) => set({ cracks: { ...cracks, ...more } })
  const field = 'commit' as const
  return (
    <div className="max-h-[70vh] space-y-3 overflow-y-auto p-2.5">
      <SelectField label="Water" value={settings.water} onChange={(event) => set({ water: event.target.value })}>
        {study.waters.map(({ id, label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
        <option value="reach">Worked out here, reach by reach</option>
      </SelectField>
      <SelectField
        label="Stones on the bed"
        value={settings.stone}
        onChange={(event) => set({ stone: event.target.value })}
      >
        {study.stones.map(({ id, label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </SelectField>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        <NumberField
          label="Times the days repeat"
          min={1}
          max={6}
          value={settings.repeats}
          updateOn={field}
          onValueChange={(repeats) => set({ repeats })}
        />
        <NumberField
          label="Let go over (days)"
          min={1}
          max={10}
          value={settings.releaseDays}
          updateOn={field}
          onValueChange={(releaseDays) => set({ releaseDays })}
        />
        <NumberField
          label="Open gaps (%)"
          min={0}
          max={100}
          value={settings.open * 100}
          updateOn={field}
          onValueChange={(open) => set({ open: open / 100 })}
        />
        <NumberField
          label="Layers to fall through"
          min={1}
          max={6}
          value={settings.layers}
          updateOn={field}
          onValueChange={(layers) => set({ layers })}
        />
        <NumberField
          label="Average the pull over (m)"
          min={10}
          max={1000}
          step={10}
          value={settings.span}
          updateOn={field}
          onValueChange={(span) => set({ span })}
        />
      </div>
      <CheckboxField
        label="High water stirs the gravel"
        checked={settings.exchange}
        onCheckedChange={(exchange) => set({ exchange })}
      />
      <CheckboxField
        label="Stir different spots each repeat"
        checked={settings.renew}
        onCheckedChange={(renew) => set({ renew })}
        description="Otherwise the same grains lie where the gravel is stirred each time."
      />
      <CheckboxField
        label="Try cracks in the rock"
        checked={cracks.on}
        onCheckedChange={(on) => crack({ on })}
        description="A what-if: nobody has measured cracks in this bed."
      />
      {cracks.on && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          <NumberField
            label="Bed with cracks (%)"
            min={0}
            max={100}
            value={cracks.open * 100}
            updateOn={field}
            onValueChange={(open) => crack({ open: open / 100 })}
          />
          <NumberField
            label="Crack width (mm)"
            min={0.1}
            max={200}
            step={0.5}
            value={cracks.aperture}
            updateOn={field}
            onValueChange={(aperture) => crack({ aperture })}
          />
          <NumberField
            label="Crack depth (m)"
            min={0.01}
            max={2}
            step={0.01}
            value={cracks.depth}
            updateOn={field}
            onValueChange={(depth) => crack({ depth })}
          />
          <NumberField
            label="Gravel over rock (m)"
            min={0}
            max={2}
            step={0.01}
            value={cracks.mantle}
            updateOn={field}
            onValueChange={(mantle) => crack({ mantle })}
          />
          <NumberField
            label="Pull felt inside (%)"
            min={0}
            max={100}
            value={cracks.shear * 100}
            updateOn={field}
            onValueChange={(shear) => crack({ shear: shear / 100 })}
          />
        </div>
      )}
      <Button size="xs" variant="outline" onClick={() => onSettings(storageDefaults(study))}>
        Start over
      </Button>
    </div>
  )
}

/** Days of a real or made-up season run over and over: which grains stay where the water left them. */
export function Storage({
  study,
  settings,
  onSettings,
  season,
  runs,
  problem,
  size,
}: {
  study: Study
  settings: StorageSettings
  onSettings: (settings: StorageSettings) => void
  season: Season | null
  runs: ReturnType<typeof useRun<StorageRequest>>
  /** Why there is nothing to run, such as a water table that would not load. */
  problem: string | null
  size: number | null
}) {
  const layout = useDashboardLayout(STORAGE)
  const { done, busy } = runs
  const error = problem ?? runs.error
  return (
    <>
      <DashboardActions width={560}>
        {season && (
          <StyledSelect
            aria-label="Days to run"
            value={season.id}
            onChange={(event) =>
              onSettings({ ...settings, season: event.target.value, water: waterOf(study, event.target.value) })
            }
            className={`${FIELD} w-56`}
          >
            {study.seasons.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </StyledSelect>
        )}
        <ToolbarPopover
          label="Storage settings"
          caption="Settings"
          icon={<SlidersHorizontal className="size-4" aria-hidden />}
          width={340}
          align="end"
          buttonSize="sm"
        >
          <StorageFields study={study} settings={settings} onSettings={onSettings} />
        </ToolbarPopover>
        <DashboardLayoutPicker config={STORAGE} layout={layout} label="Flood storage layout" />
      </DashboardActions>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {!season ? (
        <InlineAlert>This study has no daily flows, so there are no days to run. Add a daily.csv to it.</InlineAlert>
      ) : done ? (
        <Panes key={`${done.request.options.days.length}`} {...{ study, done, busy, season, size, layout }} />
      ) : (
        !error && <p className="p-4 text-sm text-muted-foreground">Running the days…</p>
      )}
    </>
  )
}

function Panes({
  study,
  done: { request, result: run },
  busy,
  season,
  size,
  layout,
}: {
  study: Study
  done: Done<StorageRequest>
  busy: boolean
  season: Season
  size: number | null
  layout: ReturnType<typeof useDashboardLayout<StoragePane, 'all' | 'zones'>>
}) {
  const { options } = request
  const { network, bed, days } = options
  // The last day anything is let go: the first on which every grain has had its chance to settle.
  const first = Math.min(options.releaseDays, run.days) - 1
  const [day, setDay] = useState(run.days - 1)
  const [playing, setPlaying] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const { width, height } = useElementSize(box)
  const seen = Math.max(first, Math.min(day, run.days - 1))

  const { rests, stayed } = useMemo(() => inventory(run, first), [run, first])
  const rows = useMemo(
    () =>
      days.map(({ discharge }, index) => ({
        x: index + 1,
        flow: discharge,
        stayed: stayed[index],
        surface: rests[2][index],
        buried: rests[3][index],
        ...(bed.slots && { slot: rests[4][index] }),
      })),
    [days, rests, stayed, bed],
  )
  const zones = useMemo(() => zonesBetween(run, network.length, first, seen), [run, network, first, seen])
  const sizes = useMemo(() => stayedBySize(run, SIZES.length, first, seen), [run, first, seen])
  const most = zones.reduce((top, zone) => Math.max(top, zone.stayed), 0)
  const zoneOf = useCallback(
    (reach: number) => {
      const middle = network.station[reach] + network.reaches[reach].length / 2
      return Math.min(ZONES - 1, Math.floor((middle / network.length) * ZONES))
    },
    [network],
  )
  const look = useCallback<ReachLook>(
    (reach) => {
      if (!network.stem.includes(reach)) return { color: NONE, rows: [['Not run', 'Side stream']] }
      const zone = zones[zoneOf(reach)]
      return {
        color: rampColor(most ? zone.stayed / most : 0),
        rows: [
          ['Zone', String(zoneOf(reach) + 1)],
          [`At rest on day ${first + 1}`, digits(zone.group)],
          [`Still there on day ${seen + 1}`, digits(zone.stayed)],
        ],
      }
    },
    [network, zones, zoneOf, most, first, seen],
  )
  const shelterSize = size ?? 3
  const shelter = useMemo(() => {
    const needed = shelterNeeded(days, SIZES[shelterSize], options.kind)
    return network.stem.map((reach) => needed[reach] * 100)
  }, [days, shelterSize, options, network])
  const stations = useMemo(() => network.stem.map((reach) => network.station[reach]), [network])
  const capped = useMemo(() => cappedShare(network, days, bed), [network, days, bed])
  const [group, left] = [stayed[first] ?? 0, stayed[seen] ?? 0]
  const dateOf = (index: number) => season.days[index % season.days.length]?.date ?? ''
  return (
    <DashboardWorkspace
      columns={STORAGE_COLUMNS}
      layout={layout}
      contents={{
        days: (
          <TilePane
            title="Day by day"
            className="p-2"
            loading={busy}
            aside={
              group
                ? `${digits(left)} of ${digits(group)} grains (${percent(left / group)}) not moved since day ${first + 1}`
                : 'No grain had settled'
            }
            help={`Grains are let go over the first ${options.releaseDays} days. Those that have moved and are at rest at the end of day ${first + 1} are followed: one is counted as still there only while it never moves again. The gravel is stirred as deep as the formula goes on ${percent(capped)} of reaches and days, so more water would not stir it deeper in this model.`}
          >
            {() => (
              <div className="flex min-h-0 flex-1 flex-col gap-2">
                <div ref={box} className="min-h-0 flex-1 overflow-hidden">
                  {width > 0 && height > 60 && (
                    <Timeline
                      label="Daily flow and grains at rest"
                      width={width}
                      height={height}
                      rows={rows}
                      series={[
                        { id: 'flow', label: 'Flow (m³/s)', color: '#2563eb', axis: 'right' },
                        { id: 'surface', label: REST_LOOK[2].label, color: REST_LOOK[2].color },
                        { id: 'buried', label: REST_LOOK[3].label, color: REST_LOOK[3].color },
                        ...(bed.slots ? [{ id: 'slot', label: REST_LOOK[4].label, color: REST_LOOK[4].color }] : []),
                        { id: 'stayed', label: `Not moved since day ${first + 1}`, color: STAYED },
                      ]}
                      xAxis={{ label: 'Day', format: (value) => String(Math.round(value)) }}
                      yAxis={{ label: 'Grains', width: 52 }}
                      rightAxis={{ label: 'm³/s', width: 44, color: '#2563eb' }}
                      axisStyle={AXIS}
                      cursor={seen}
                      onCursor={(index) => {
                        if (index === null || playing) return
                        setDay(index)
                      }}
                      formatTooltipX={(value) => `Day ${value} (${dateOf(value - 1)})`}
                      formatValue={(value, { id }) => digits(value, id === 'flow' ? 2 : 0)}
                    />
                  )}
                </div>
                <PlaybackControls
                  label="Play the days"
                  frame={seen - first}
                  frameCount={run.days - first}
                  onFrameChange={(frame) => setDay(first + frame)}
                  playing={playing}
                  onPlayingChange={setPlaying}
                  intervalMs={160}
                  loop={false}
                  frameLabel={`Day ${seen + 1}, ${dateOf(seen)}`}
                />
              </div>
            )}
          </TilePane>
        ),
        zones: (
          <TilePane
            title="Along the creek"
            className="p-2"
            aside={`day ${first + 1} to day ${seen + 1}`}
            help="The creek is cut into 20 equal zones. Each bar is the grains at rest in a zone on the first day, by what became of them. “Moved and back” settled again in the same zone."
          >
            {() => (
              <div className="min-h-0 flex-1">
                <CartesianChart
                  label="Grains at rest in each zone, by what became of them"
                  labels={zones.map((_, index) => String(index + 1))}
                  labelForRow={(index) =>
                    `Zone ${index + 1}, ${digits(zones[index].from)} to ${digits(zones[index].to)} m`
                  }
                  xTitle="Zone, from the top of the creek"
                  stacked
                  series={[
                    { id: 'stayed', label: 'Never moved', color: STAYED, values: zones.map((zone) => zone.stayed) },
                    {
                      id: 'back',
                      label: 'Moved and back',
                      color: '#f59e0b',
                      values: zones.map((zone) => zone.reworked),
                    },
                    { id: 'left', label: 'Left the zone', color: NONE, values: zones.map((zone) => zone.departed) },
                  ].map((each) => ({ ...each, kind: 'bar' as const }))}
                  formatValue={(value) => digits(value)}
                />
              </div>
            )}
          </TilePane>
        ),
        map: (
          <TilePane title="Map" className="p-2" aside={`still there on day ${seen + 1}`}>
            {() => (
              <CreekMap study={study} look={look}>
                <MapPaneLegend
                  legend={{
                    title: 'Grains still there',
                    items: [],
                    scale: {
                      colors: RAMP,
                      minLabel: '0',
                      maxLabel: `${digits(most)} grains`,
                      description: `Grains never moved in each zone, from 0 to ${digits(most)}`,
                    },
                  }}
                />
              </CreekMap>
            )}
          </TilePane>
        ),
        sizes: (
          <TilePane title="By size" className="p-2" aside={`day ${first + 1} to day ${seen + 1}`}>
            {() => (
              <div className="min-h-0 flex-1 overflow-auto">
                <EngineeringTable rowHeaders>
                  <thead className="sticky top-0">
                    <tr>
                      <ColumnHeader label="Size" className="text-left" />
                      <ColumnHeader label="At rest" unit={`day ${first + 1}`} />
                      <ColumnHeader label="Still there" unit={`day ${seen + 1}`} />
                      <ColumnHeader label="Share" />
                      <ColumnHeader label="Of those," unit="under gravel" />
                    </tr>
                  </thead>
                  <tbody>
                    {sizes.map((row, index) => (
                      <tr key={SIZES[index]}>
                        <th scope="row">{sizeText(SIZES[index])}</th>
                        <td>{digits(row.group)}</td>
                        <td>{digits(row.stayed)}</td>
                        <td>{row.group ? percent(row.stayed / row.group) : '–'}</td>
                        <td>{digits(row.buried)}</td>
                      </tr>
                    ))}
                  </tbody>
                </EngineeringTable>
              </div>
            )}
          </TilePane>
        ),
        shelter: (
          <TilePane
            title="Shelter needed"
            className="p-2"
            aside={`${sizeText(SIZES[shelterSize])} grain`}
            help="How much of the water’s strongest pull something would have to keep off a grain in a crack for it never to move. It does not say there are cracks."
          >
            {() => (
              <div className="min-h-0 flex-1">
                <CartesianChart
                  label="Share of the strongest pull to keep off, along the creek"
                  labels={stations.map((metres) => digits(metres))}
                  x={stations}
                  xTitle="Metres along the creek"
                  series={[
                    { id: 'shelter', label: 'Pull to keep off', color: '#7c3aed', kind: 'line', values: shelter },
                  ]}
                  domain={[0, 100]}
                  legend={false}
                  formatValue={(value) => `${digits(value)}%`}
                />
              </div>
            )}
          </TilePane>
        ),
      }}
    />
  )
}
