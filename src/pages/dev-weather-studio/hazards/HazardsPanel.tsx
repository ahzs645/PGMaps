import { useEffect, useRef } from 'react'
import {
  Activity,
  Circle,
  CircleCheck,
  CloudAlert,
  Flame,
  Gauge,
  GitBranch,
  History,
  Loader2,
  LocateFixed,
  MoveLeft,
  Orbit,
  RefreshCw,
  Satellite,
  Scan,
  Siren,
  Spline,
  Tornado,
  TriangleAlert,
  Waves,
  Wind,
  type LucideIcon,
} from 'lucide-react'
import { InlineAlert, MapSteppedLegend } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { FIRE_DANGER_LEGEND_BANDS } from '@/maps/aqmap/lib/fireDangerGrid'
import { HAZARDS, type HazardId, type HazardStatuses, type QuakeHours } from './catalog'
import { NHC_WIND_BANDS } from './cyclones'
import { EarthquakePanel } from './EarthquakePanel'
import { DEPTH_SCALE } from './earthquakes'
import { CWFIS_CITATION, CWFIS_URL } from './fireDanger'
import { GEFS_ARCHIVE, GEFS_BANDS } from './gefs'
import { MILTON_WIND_BANDS, TROPICAL_REPLAY } from './milton'
import { TropicalCharts } from './TropicalCharts'
import { dateLabel } from '../time'
import type { EarthquakeSelection, ReplayCamera } from './useHazards'
import { MET_LICENSE } from './warnings'

const icons: Record<HazardId, LucideIcon> = {
  'warnings-ca': CloudAlert,
  'warnings-us': Siren,
  'warnings-no': CloudAlert,
  fronts: Spline,
  hurricanes: Orbit,
  'tropical-axes': Waves,
  wildfires: Flame,
  'fire-perimeters': Scan,
  'fire-danger': Gauge,
  hotspots: Satellite,
  earthquakes: Activity,
}

function AnalysisControls({ replay }: { replay: ReplayCamera }) {
  const { atlantic, pacific, waveMotion, motionAvailable, convergence } = replay
  return (
    <>
      <ToggleRow
        label="Wind convergence"
        aria-label="Wind convergence"
        icon={Wind}
        active={convergence}
        tone="cyan"
        description="GFS · 10 m marine wind"
        trailing={convergence ? 'On' : 'Off'}
        onClick={() => replay.setConvergence(!convergence)}
      />
      {convergence && (
        <p>
          GFS marine forecast on a 1° grid from 8 Oct 2024 at 12 UTC. Winds can converge near fronts and storms too.
          Only NHC analyses identify the tropical axes here.
        </p>
      )}
      {atlantic && pacific && (
        <>
          <p className="font-medium text-foreground">Tropical surface analyses</p>
          <p>
            The track shows the 8 October forecast. Tropical axes use NHC analyses from the latest discussion in each
            basin by this replay frame. Select a line for its source.
          </p>
          {(
            [
              ['Atlantic', atlantic],
              ['E Pacific', pacific],
            ] as const
          ).map(([name, entry]) => (
            <div key={name} className="flex flex-wrap items-center justify-between gap-x-1">
              <ExternalLink href={entry.url}>
                {name} · {dateLabel(entry.analysis, 'utc', 'short')} UTC
              </ExternalLink>
              <span>Bulletin {dateLabel(entry.issued, 'utc', 'hour')} UTC</span>
            </div>
          ))}
          <MapSteppedLegend
            bands={[
              { label: 'Trough', color: '#34d399' },
              { label: 'ITCZ', color: '#51d9f8' },
              { label: 'Wave', color: '#f3aa64' },
              { label: 'History', color: '#ffd295' },
              ...(motionAvailable ? [{ label: '+6 h', color: '#ff94ed' }] : []),
            ]}
          />
          <p>
            Orange dots mark northern wave limits where the south end is unspecified. Gold lines connect successive
            limits over up to 24 hours.
          </p>
          <ToggleRow
            label="Wave motion"
            aria-label="Wave motion"
            icon={MoveLeft}
            active={waveMotion}
            tone="violet"
            description="Experimental · 6 h westward estimate"
            trailing={waveMotion ? 'On' : 'Off'}
            onClick={() => replay.setWaveMotion(!waveMotion)}
          />
          {waveMotion &&
            (motionAvailable ? (
              <p>
                PGMaps moves each eligible northern limit due west for six hours at the reported speed or range. Pink
                dots show the result. This exercise starts at the analysis time and can end before the discussion. NHC
                did not issue these estimates.
              </p>
            ) : (
              <p>Timing or motion is uncertain at this frame. No estimate is shown.</p>
            ))}
        </>
      )}
    </>
  )
}

interface HazardsPanelProps {
  earthquakes: EarthquakeSelection
  replay?: ReplayCamera
  enabled: HazardId[]
  onChange: (ids: HazardId[]) => void
  statuses: HazardStatuses
  quakeHours: QuakeHours
  onQuakeHoursChange: (value: QuakeHours) => void
  minMagnitude: number
  onMinMagnitudeChange: (value: number) => void
  tornadoOnly: boolean
  onTornadoOnlyChange: (value: boolean) => void
  onRefresh: () => void
  tropicalReplay: boolean
  onTropicalReplayChange: (active: boolean) => void
}

export function HazardsPanel({
  earthquakes,
  replay,
  enabled,
  onChange,
  statuses,
  quakeHours,
  onQuakeHoursChange,
  minMagnitude,
  onMinMagnitudeChange,
  tornadoOnly,
  onTornadoOnlyChange,
  onRefresh,
  tropicalReplay,
  onTropicalReplayChange,
}: HazardsPanelProps) {
  const live = enabled.some((id) => !tropicalReplay || (id !== 'hurricanes' && id !== 'tropical-axes'))
  const toggle = (id: HazardId) => {
    const active = enabled.includes(id)
    if (active && id === 'earthquakes') earthquakes.select(null)
    if (active && id === 'hurricanes' && tropicalReplay) onTropicalReplayChange(false)
    onChange(active ? enabled.filter((item) => item !== id) : [...enabled, id])
  }
  const pinned = enabled.includes('earthquakes') ? HAZARDS.find((layer) => layer.id === 'earthquakes') : undefined
  const firstLayer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Enabling earthquakes moves the row above the other hazard controls.
    // Bring it into view even in a scrolled, compact sidebar.
    if (pinned) firstLayer.current?.scrollIntoView({ block: 'start' })
  }, [pinned])
  function renderLayer(layer: (typeof HAZARDS)[number]) {
    const { id, label, description, url, source, color } = layer
    const Icon = icons[id]
    const active = enabled.includes(id)
    const status = statuses[id]
    const loading = active && (!status || status.state === 'loading')
    const warning = status?.state === 'error' || status?.state === 'stale'
    return (
      <div key={id}>
        <ToggleRow
          active={active}
          tone="cyan"
          className="px-2.5"
          onClick={() => toggle(id)}
          label={label}
          title={description}
          aria-label={label}
          leading={<Icon aria-hidden size={16} color={color} />}
          trailing={
            <span className="flex items-center gap-2 tabular-nums">
              {active && !loading && status && status.state !== 'error' && status.count.toLocaleString()}
              {!active ? (
                <Circle size={15} />
              ) : loading ? (
                <Loader2 className="animate-spin" size={15} />
              ) : warning ? (
                <TriangleAlert className="text-warning" size={15} />
              ) : (
                <CircleCheck size={15} />
              )}
            </span>
          }
        />
        {active && (
          <div className="space-y-2 px-2 pb-2 pt-1.5 text-[11px] leading-4 text-muted-foreground">
            <div className="flex flex-wrap items-center justify-between gap-x-1">
              <ExternalLink href={status?.bulletin ?? url} className="text-[11px]">
                {status?.bulletin ? 'NHC bulletin' : source}
              </ExternalLink>
              {status?.asOf != null && (
                <time
                  title="Provider time, or retrieval time when unavailable"
                  dateTime={new Date(status.asOf).toISOString()}
                >
                  {dateLabel(status.asOf, 'utc')}
                </time>
              )}
            </div>
            {warning ? (
              <InlineAlert tone={status.state === 'error' ? 'error' : 'warning'}>{status.message}</InlineAlert>
            ) : (
              <p>{status?.message === 'Mapped features' ? description : status?.message || 'Loading…'}</p>
            )}
            {id === 'hurricanes' && !tropicalReplay && !!status?.count && (
              <>
                <p>Advisory wind extent, where reported</p>
                <MapSteppedLegend bands={NHC_WIND_BANDS} />
              </>
            )}
            {id === 'tropical-axes' && !tropicalReplay && (
              <>
                {status?.fit && (
                  <TextButton tone="accent" onClick={status.fit}>
                    <LocateFixed size={13} /> View tropical axes
                  </TextButton>
                )}
                <TropicalCharts />
              </>
            )}
            {id === 'fire-danger' && (
              <>
                {status?.fit && (
                  <>
                    <TextButton tone="accent" onClick={status.fit}>
                      <LocateFixed size={13} /> View rated areas
                    </TextButton>
                    <MapSteppedLegend bands={FIRE_DANGER_LEGEND_BANDS} variant="rows" showBandLabels={false} />
                  </>
                )}
                <p>
                  The classes describe fire potential. Interpretations vary by province and territory. Check local
                  authorities for current conditions.
                </p>
                <p>Esri Canada reported a maintenance pause with updates scheduled to resume in January 2027.</p>
                <details>
                  <summary className="cursor-pointer text-primary">Source and licence</summary>
                  <p className="mt-1">
                    {CWFIS_CITATION} <ExternalLink href={CWFIS_URL}>{CWFIS_URL}</ExternalLink>
                  </p>
                  <ExternalLink href="https://open.canada.ca/en/open-government-licence-canada">
                    Open Government Licence – Canada
                  </ExternalLink>
                </details>
              </>
            )}
            {id === 'warnings-no' && (
              <>
                {status?.fit && (
                  <TextButton tone="accent" onClick={status.fit}>
                    <LocateFixed size={13} /> View Norway alerts
                  </TextButton>
                )}
                <p>
                  Adapted from MET Norway · <ExternalLink href={MET_LICENSE}>CC BY 4.0</ExternalLink>. Refresh manually
                  for updates.
                </p>
              </>
            )}
            {id === 'warnings-us' && (
              <SegmentedControl
                size="sm"
                label="US alert types"
                value={tornadoOnly ? 'tornado' : 'all'}
                options={[
                  { value: 'all', label: 'All alerts' },
                  { value: 'tornado', label: 'Tornado only', icon: Tornado },
                ]}
                onChange={(value) => onTornadoOnlyChange(value === 'tornado')}
              />
            )}
            {id === 'earthquakes' && (
              <>
                <SegmentedControl
                  size="sm"
                  label="Earthquake time range"
                  value={String(quakeHours)}
                  options={[
                    { value: '1', label: '1 hour' },
                    { value: '24', label: '24 hours' },
                    { value: '168', label: '7 days' },
                  ]}
                  onChange={(value) => onQuakeHoursChange(value === '1' ? 1 : value === '24' ? 24 : 168)}
                />
                <NumericRangeField
                  label="Minimum magnitude"
                  min={2.5}
                  max={7}
                  step={0.5}
                  value={minMagnitude}
                  display={`M${minMagnitude.toFixed(1)}+`}
                  onChange={onMinMagnitudeChange}
                />
                <p>Time follows each earthquake’s origin. USGS may revise a report after the selected time.</p>
                <p>Colour shows depth. Larger circles indicate greater magnitudes.</p>
                <MapSteppedLegend bands={DEPTH_SCALE} />
                <EarthquakePanel {...earthquakes} />
              </>
            )}
          </div>
        )}
      </div>
    )
  }
  return (
    <div className="space-y-2 text-xs">
      {pinned && <div ref={firstLayer}>{renderLayer(pinned)}</div>}
      <ToggleRow
        label={TROPICAL_REPLAY.label}
        description="NHC archive · 8 Oct 2024"
        aria-label={tropicalReplay ? 'Exit Hurricane Milton replay' : 'Replay Hurricane Milton'}
        icon={History}
        active={tropicalReplay}
        tone="violet"
        trailing={tropicalReplay ? 'Exit' : 'Replay'}
        onClick={() => {
          if (!tropicalReplay && !enabled.includes('hurricanes')) onChange([...enabled, 'hurricanes'])
          onTropicalReplayChange(!tropicalReplay)
        }}
      />
      {tropicalReplay && (
        <div className="space-y-2 px-1 text-[11px] leading-4 text-muted-foreground">
          <p>
            Move the timeline to see forecast wind extent along the dashed track. The solid line shows the earlier path.
          </p>
          <MapSteppedLegend bands={MILTON_WIND_BANDS} />
          {replay && enabled.includes('hurricanes') && (
            <>
              <ToggleRow
                label="GEFS tracks"
                aria-label="GEFS tracks"
                description="30 members, control and mean"
                icon={GitBranch}
                active={replay.ensemble}
                tone="cyan"
                onClick={() => replay.setEnsemble(!replay.ensemble)}
                trailing={replay.ensemble ? 'On' : 'Off'}
              />
              {replay.ensemble && replay.ensembleTime === undefined && (
                <InlineAlert tone={replay.ensembleFailed ? 'warning' : undefined} loading={!replay.ensembleFailed}>
                  {replay.ensembleFailed
                    ? 'GEFS tracks unavailable. Switch them off and on to retry.'
                    : 'Loading GEFS tracks…'}
                </InlineAlert>
              )}
              {replay.ensembleTime !== undefined && (
                <>
                  <MapSteppedLegend bands={Object.values(GEFS_BANDS)} />
                  <p>
                    <ExternalLink href={GEFS_ARCHIVE}>NOAA GEFS</ExternalLink> initialized 8 Oct at 12 UTC. The NHC
                    advisory followed at 15 UTC.
                  </p>
                  <p>
                    Dots mark the latest six-hourly sample through this frame, {dateLabel(replay.ensembleTime, 'utc')}.
                    Tracks illustrate the spread of model forecasts.
                  </p>
                </>
              )}
            </>
          )}
          {replay && (
            <ToggleRow
              label="Follow storm"
              title="Keep the forecast centre in view during playback"
              icon={LocateFixed}
              active={replay.follow}
              tone="cyan"
              aria-label="Follow storm"
              onClick={() => replay.setFollow(!replay.follow)}
              trailing={replay.follow ? 'On' : 'Off'}
            />
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {replay && (
              <TextButton tone="accent" onClick={() => replay.fit(false)}>
                Fit track
              </TextButton>
            )}
            {replay && enabled.includes('tropical-axes') && (
              <TextButton tone="accent" onClick={() => replay.fit(true)}>
                Fit tropics
              </TextButton>
            )}
            <ExternalLink href="https://www.nhc.noaa.gov/archive/2024/MILTON.shtml">Advisories</ExternalLink>
          </div>
          {replay && <AnalysisControls replay={replay} />}
        </div>
      )}
      <div className="flex items-center justify-between gap-2 text-muted-foreground">
        <span>
          {enabled.length} of {HAZARDS.length} layers
        </span>
        <TextButton disabled={!live} onClick={onRefresh}>
          <RefreshCw size={12} /> Refresh feeds
        </TextButton>
      </div>
      <div className="space-y-1">{HAZARDS.filter((layer) => layer !== pinned).map(renderLayer)}</div>
      <p className="text-[11px] leading-4 text-muted-foreground">
        Choose Latest available on the timeline for current reports. Select a map feature for details and check official
        bulletins before acting.
      </p>
    </div>
  )
}
