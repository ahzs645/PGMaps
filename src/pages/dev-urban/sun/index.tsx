import { useMemo, useState } from 'react'
import { Download, Sun } from 'lucide-react'
import { solarDay, type SolarSample } from '@pgmaps/geo-toolkit/planning'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { MapFillLayer } from '@/components/ui/map-layers'
import { CollapsibleSection, InlineAlert, MapSwatch } from '@/components/ui/map-panels'
import { COLOR_SCALES } from '@/components/ui/map-styles'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadText } from '@/lib/download'
import { formatArea, formatLength, formatNumber, formatPercent } from '@/lib/format'
import { panelToggle } from '../panels'
import type { Study } from '../types'
import { useStudyWorker } from '../useStudyWorker'
import { useGroundSun } from './GroundSun'
import { clockTime, SunPath } from './SunPath'
import { MIN_ELEVATION, type ShadeInput, type ShadeResult } from './shadows'

const SHADE = COLOR_SCALES.blue[4]
type Mode = 'time' | 'manual'
type SunOptions = { study: Study; active: boolean; baseline: boolean }

const createShadeWorker = () => new Worker(new URL('./sun.worker.ts', import.meta.url), { type: 'module' })

function Metrics({ result, floorHeightM }: { result: ShadeResult; floorHeightM: number }) {
  const { supplied, estimated, missing, openM2, shadedM2, longestM } = result
  if (shadedM2 === null)
    return (
      <InlineAlert tone="warning">
        No usable heights for {formatNumber(missing)} footprints. Enter a height or floor count in the plan.
      </InlineAlert>
    )
  return (
    <>
      <StatGroup
        variant="tiles"
        size="sm"
        columns={3}
        items={[
          { label: 'Shaded area', value: formatArea(shadedM2) || '0 m²' },
          { label: 'Of open ground', value: openM2 > 0 ? formatPercent(shadedM2 / openM2) : '—' },
          { label: 'Longest cast', value: formatLength(longestM) || '0 m' },
        ]}
      />
      <p className="text-muted-foreground">
        {formatNumber(supplied)} supplied heights · {formatNumber(estimated)} estimated at {floorHeightM} m per floor.
        {missing > 0 && ` ${formatNumber(missing)} unknown heights omitted from casts.`}
      </p>
    </>
  )
}

export function useSun({ study, active, baseline }: SunOptions) {
  const [enabled, setEnabled] = useState(false)
  const [mode, setMode] = useState<Mode>('time')
  const [open, setOpen] = useState(false)
  const [zone, setZone] = useState('America/Vancouver')
  const [date, setDate] = useState(() => new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(new Date()))
  const [selection, setSelection] = useState<Pick<SolarSample, 'wallMinutes'> & { utcMs?: number }>({
    wallMinutes: 13 * 60,
  })
  const [azimuth, setAzimuth] = useState(225)
  const [altitude, setAltitude] = useState(35)
  const [failed, setFailed] = useState(false)
  const [west, south, east, north] = study.bounds
  const buildings = baseline ? study.baseline : study.proposed
  const scenario = baseline ? 'Baseline' : 'Proposal'
  const show = active && enabled
  const lng = (west + east) / 2
  const lat = (south + north) / 2
  const day = useMemo(
    () => (show && mode === 'time' ? solarDay(date, zone, { lng, lat }) : null),
    [show, mode, date, zone, lng, lat],
  )
  // Preserve the clock setting across dates, with absolute time to distinguish
  // the two occurrences of a repeated autumn hour. Skip a missing spring hour.
  const selected =
    day?.samples.find((p) => p.utcMs === selection.utcMs && p.wallMinutes === selection.wallMinutes) ??
    day?.samples.find((p) => p.wallMinutes >= selection.wallMinutes) ??
    day?.samples[day.samples.length - 1]
  const time = selected ? clockTime(selected.wallMinutes) : '—'
  const sun = useMemo(() => {
    if (!show) return null
    return mode === 'manual' ? { azimuth, altitude } : selected
  }, [show, mode, azimuth, altitude, selected])
  const ground = useGroundSun({ study, day, baseline, date, zone })
  const input = useMemo(() => {
    if (!sun || sun.altitude < MIN_ELEVATION || !buildings.length) return null
    const { site, floorHeightM } = study
    return { sun, site, buildings, floorHeightM }
  }, [sun, study, buildings])
  const reply = useStudyWorker<ShadeInput, ShadeResult>(input, createShadeWorker, 'shade')
  const result = reply && 'result' in reply ? reply.result : null
  const data = useMemo<GeoJSON.FeatureCollection<GeoJSON.MultiPolygon> | null>(() => {
    if (!result?.geometry.coordinates.length) return null
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: result.geometry }],
    }
  }, [result])

  const exportShade = () => {
    if (!data || !result || !sun) return
    setFailed(false)
    const metadata = {
      scenario,
      method: 'Flat ground, constant heights, intersecting footprints only. Shade excludes all footprint interiors.',
      sun_azimuth_deg: sun.azimuth,
      sun_elevation_deg: sun.altitude,
      local_time: mode === 'time' ? `${date}T${time}` : null,
      zone: mode === 'time' ? zone : null,
      utc_time: selected ? new Date(selected.utcMs).toISOString() : null,
      floor_height_m: study.floorHeightM,
      heights_supplied: result.supplied,
      heights_estimated: result.estimated,
      heights_unknown: result.missing,
      open_m2: result.openM2,
      shaded_m2: result.shadedM2,
      longest_unclipped_cast_m: result.longestM,
    }
    try {
      downloadText(JSON.stringify({ ...data, metadata }), 'urban-shade.geojson', 'application/geo+json')
    } catch {
      setFailed(true)
    }
  }

  return {
    panel: active && (
      <CollapsibleSection
        icon={Sun}
        label="Sun and shade"
        open={open}
        onOpenChange={setOpen}
        toggleProps={{ ...panelToggle('sun'), 'aria-label': 'Sun and shade' }}
        summary={enabled ? `${scenario} · ${mode === 'time' ? time : 'Manual'}` : 'Building shadows'}
        summaryWhenCollapsedOnly
        contentClassName="space-y-3 px-3 pb-3 text-xs leading-5"
      >
        <ToggleRow
          label="Show building shadows"
          icon={Sun}
          active={enabled}
          tone="amber"
          onClick={() => setEnabled(!enabled)}
        />
        {enabled && (
          <>
            <SegmentedControl<Mode>
              label="Sun position"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'time', label: 'Date and time' },
                { value: 'manual', label: 'Manual' },
              ]}
            />
            {mode === 'time' ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <FormField label="Sun date">
                    <input
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className={FORM_INPUT_CLASS}
                    />
                  </FormField>
                  <SelectField label="Sun time zone" value={zone} onChange={(e) => setZone(e.target.value)}>
                    <option value="America/Vancouver">Vancouver</option>
                    <option value="UTC">UTC</option>
                  </SelectField>
                </div>
                {open && day && selected && (
                  <SunPath
                    key={`${date}-${zone}-${scenario}`}
                    day={day}
                    selected={selected}
                    date={date}
                    zone={zone}
                    lng={lng}
                    lat={lat}
                    loading={!!input && !reply}
                    onDate={setDate}
                    onSelect={setSelection}
                  />
                )}
              </>
            ) : (
              <>
                <NumericRangeField
                  label="Sun azimuth"
                  min={0}
                  max={359}
                  unit="°"
                  value={azimuth}
                  onChange={setAzimuth}
                />
                <NumericRangeField
                  label="Sun elevation"
                  min={MIN_ELEVATION}
                  max={90}
                  unit="°"
                  value={altitude}
                  onChange={setAltitude}
                />
              </>
            )}
            <p className="flex items-center gap-2">
              <MapSwatch color={SHADE} />
              {scenario} · Estimated ground shade
            </p>
            <div aria-live="polite" className="space-y-2">
              {!sun ? (
                <InlineAlert tone="warning">Check the date and time. Daylight saving can skip local times.</InlineAlert>
              ) : sun.altitude < MIN_ELEVATION ? (
                <InlineAlert tone="warning">
                  {sun.altitude <= 0 ? 'The sun is below the horizon.' : 'The sun is too low.'} Choose an elevation of
                  at least {MIN_ELEVATION}°.
                </InlineAlert>
              ) : !buildings.length ? (
                <InlineAlert tone="warning">This site has no mapped footprints in the selected scenario.</InlineAlert>
              ) : !reply ? (
                'Projecting building shadows…'
              ) : 'error' in reply ? (
                <InlineAlert tone="error">{reply.error}</InlineAlert>
              ) : (
                <Metrics result={reply.result} floorHeightM={study.floorHeightM} />
              )}
            </div>
            {data && (
              <TextButton onClick={exportShade}>
                <Download className="size-3.5" />
                Export shade GeoJSON
              </TextButton>
            )}
            {ground.panel}
            {failed && <InlineAlert tone="error">Could not save the shade results.</InlineAlert>}
            <p className="text-muted-foreground">
              Azimuth runs clockwise from true north. Flat ground and constant heights for footprints intersecting the
              site. Ignores trees, terrain and buildings outside the site. Area excludes footprints and counts overlap
              once. Cast length is measured before clipping.
            </p>
          </>
        )}
      </CollapsibleSection>
    ),
    layers: (
      <>
        {data && (
          <MapFillLayer
            data={data}
            sourceKey="urban-shade"
            layerOrder={25}
            fillColor={SHADE}
            fillOpacity={0.49}
            lineColor={COLOR_SCALES.blue[1]}
            lineWidth={0.7}
            lineOpacity={0.6}
            interactive={false}
          />
        )}
        {ground.layers}
      </>
    ),
  }
}
