import { useEffect, useRef, useState } from 'react'
import { CalendarClock, FileUp, History, LocateFixed, Palette, RadioTower, RefreshCw } from 'lucide-react'
import type { Map as MapLibre } from 'maplibre-gl'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { InfoTip } from '@/components/ui/info-tip'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { radarReplay, radarReplays } from './replay'
import fraser from './fraser.json'
import { MAX_FILES, SITE_PATTERN, type ScanReply, type ScanRequest } from './sources'
import { nearestSite, radarSites, siteGroups } from './sites'
import { CORE_DBZ, CORE_KM2, MAX_KMH, MAX_MINUTES } from './cores'
import type { RadarSelection, RadarVolume } from './types'
import type { RadarPalette } from './useRadarPalette'
import { StationProducts } from './StationProducts'
import { WXTOOLS_TABLES, wxtoolsUrl, type WxtoolsTable } from './wxtoolsTables'

interface Props {
  selection: RadarSelection
  volume?: RadarVolume | null
  map?: MapLibre | null
  velocity?: boolean
  palette?: RadarPalette
  onSelect: (selection: RadarSelection) => void
}

const examples = [
  { name: 'Joplin · 2011', site: 'KSGF', time: '2011-05-22T22:44' },
  { name: 'Milton · 2024', site: 'KTBW', time: '2024-10-10T00:17' },
]
const input = FORM_INPUT_CLASS + ' md:text-xs'
const action = 'w-full bg-[var(--ws-accent)] text-slate-950 hover:bg-cyan-200'
const secondary = 'text-[11px] leading-4 text-[var(--ws-dim)]'

function NearestStation({ map, choose }: { map: MapLibre; choose: (code: string) => void }) {
  const [nearest, setNearest] = useState(() => nearestSite(map.getCenter()))
  useEffect(() => {
    const resolve = () => setNearest(nearestSite(map.getCenter()))
    map.on('moveend', resolve)
    return () => {
      map.off('moveend', resolve)
    }
  }, [map])
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <TextButton
          onClick={() => choose(nearest.site)}
          title="Choose the nearest US radar site to the centre of the map"
        >
          <LocateFixed className="size-3.5" aria-hidden="true" /> Nearest · {nearest.site}
        </TextButton>
        <span className={secondary}>{nearest.km} km to map centre</span>
      </div>
      {!nearest.inside && (
        <p className={secondary}>
          The map centre is outside {nearest.site}’s 220 km grid. Loading scans moves to the selected radar.
        </p>
      )}
    </div>
  )
}

function DopplerDetails({ volume }: { volume: RadarVolume }) {
  const cut = volume.velocity
  if (!cut)
    return (
      <InlineAlert tone="warning">
        This volume has no usable Doppler sweep. Choose reflectivity or load another scan.
      </InlineAlert>
    )
  const { time, endTime, nyquistMin: low, nyquistMax: high } = cut
  const {
    radar,
    bounds: [west, south, east, north],
  } = volume
  // The El Reno crop excludes the antenna. Give the direction so the
  // velocity sign is still meaningful with no site marker on the map.
  const direction =
    radar &&
    (radar.latitude > north ? 'north' : radar.latitude < south ? 'south' : '') +
      (radar.longitude > east ? 'east' : radar.longitude < west ? 'west' : '')
  const limit =
    low === null || high === null ? null : low === high ? low.toFixed(2) : low.toFixed(2) + '–' + high.toFixed(2)
  return (
    <div className="space-y-1.5 border-t border-border pt-2">
      <div className="flex flex-wrap items-center justify-between gap-1 tabular-nums">
        <strong>{cut.angle.toFixed(2)}° Doppler</strong>
        <span className={secondary} title={time + ' – ' + endTime}>
          {time.slice(11, 19)}–{endTime.slice(11, 19)} UTC
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold">
        <span className="text-[#69edff]">− Toward radar</span>
        <span className="text-[#ffcb71]">+ Away</span>
        <span className="text-[#ceabff]">Range folded</span>
      </div>
      <p className={secondary}>
        {direction && `${volume.site} is ${direction} of the grid. `}
        Motion along the beam can wrap at {limit ? 'the Nyquist limit of ±' + limit + ' m/s' : 'the Nyquist limit'}. No
        velocity correction is applied. Blank areas lack measurements.
      </p>
    </div>
  )
}

function WxToolsCredit({ table }: { table: WxtoolsTable }) {
  return (
    <ExternalLink href={wxtoolsUrl(table.page)} className="text-[11px]">
      {table.name}
      {table.id === 'bens-br' && ' by Ben Mitchell'} · WxTools
    </ExternalLink>
  )
}

function PaletteControl({ palette }: { palette: RadarPalette }) {
  const input = useRef<HTMLInputElement>(null)
  const current = palette.table?.source
  const [choice, setChoice] = useState(current?.id ?? WXTOOLS_TABLES[0].id)
  const selected = WXTOOLS_TABLES.find((entry) => entry.id === choice) ?? WXTOOLS_TABLES[0]
  return (
    <div className="space-y-1 border-t border-border pt-2">
      <input
        ref={input}
        type="file"
        accept=".pal,.txt,text/plain"
        aria-label="Reflectivity palette (.pal)"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void palette.load(file)
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-1">
        <TextButton onClick={() => input.current?.click()}>
          <Palette aria-hidden="true" className="size-3.5" />
          {palette.table ? 'Replace .pal' : 'Open .pal file'}
        </TextButton>
        {(palette.table || palette.error || palette.loading) && (
          <TextButton onClick={palette.reset}>Reset palette</TextButton>
        )}
        <InfoTip label="About reflectivity palettes">
          Open a local GRLevelX colour table or load one from WxTools in dBZ, up to 64 KiB. It colours only the 2D
          column maximum. Radar values and the 3D view stay unchanged. Saved scenes exclude custom palettes.
        </InfoTip>
      </div>
      <details className="space-y-1">
        <summary className="cursor-pointer font-medium">WxTools palettes</summary>
        <SelectField
          label="WxTools palette"
          className={FORM_INPUT_CLASS + ' md:text-xs'}
          value={choice}
          disabled={palette.loading}
          onChange={(event) => setChoice(event.target.value)}
        >
          {WXTOOLS_TABLES.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </SelectField>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <TextButton disabled={palette.loading} onClick={() => void palette.load(selected.id)}>
            {palette.loading ? 'Loading palette…' : 'Load palette'}
          </TextButton>
          {current !== selected && <WxToolsCredit table={selected} />}
        </div>
        <p className={secondary}>Loading requests this file directly from wxtools.org.</p>
      </details>
      {palette.table && (
        <>
          {current ? <WxToolsCredit table={current} /> : <p className="break-all font-medium">{palette.table.name}</p>}
          <p className={secondary}>This tab only. Saved scenes exclude custom palettes.</p>
          {palette.hidden && (
            <InlineAlert tone="warning">
              No colours remain above this minimum. Lower the threshold or reset the palette.
            </InlineAlert>
          )}
        </>
      )}
      {palette.error && (
        <InlineAlert tone="error" className="text-red-300">
          {palette.error}
        </InlineAlert>
      )}
    </div>
  )
}

/** Keep the current scene labelled and intact until the entire new batch validates. */
export function RadarSource({ selection, onSelect, volume, map, velocity = false, palette }: Props) {
  const [mode, setMode] = useState(selection.kind)
  const mrms = selection.site === 'MRMS'
  const [station, setStation] = useState(selection.kind === 'recent' ? selection.site : 'KATX')
  const [count, setCount] = useState(1)
  const [archive, setArchive] = useState(false)
  const [when, setWhen] = useState('')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const active = useRef<Worker | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  useEffect(
    () => () => {
      active.current?.terminate()
      active.current = null
    },
    [],
  )

  function cancel() {
    active.current?.terminate()
    active.current = null
    setProgress('')
    setError('')
  }

  function load(request: ScanRequest) {
    cancel()
    if ('files' in request && request.files.length > MAX_FILES) {
      setError(`Choose up to ${MAX_FILES} scans at once.`)
      return
    }
    if ('at' in request && (!Number.isFinite(request.at) || request.at > Date.now() + 60_000)) {
      setError('Choose a UTC time in the past.')
      return
    }
    try {
      const worker = new Worker(new URL('./radar.worker.ts', import.meta.url), {
        type: 'module',
      })
      active.current = worker
      setProgress('files' in request ? 'Opening scans…' : 'Checking Unidata…')
      worker.onmessage = ({ data }: MessageEvent<ScanReply>) => {
        if (worker !== active.current) return
        if ('progress' in data) return setProgress(data.progress)
        cancel()
        if ('error' in data) setError(data.error)
        else onSelect(data.selection)
      }
      worker.onerror = () => {
        if (worker !== active.current) return
        cancel()
        setError('The radar reader stopped. Try a smaller batch.')
      }
      worker.postMessage(request)
    } catch {
      cancel()
      setError('This browser could not start the radar reader.')
    }
  }

  return (
    <div className="space-y-2.5 text-xs">
      <SegmentedControl<RadarSelection['kind']>
        label="Radar source"
        value={mode}
        size="sm"
        options={[
          { value: 'replay', label: 'Replay', icon: History },
          { value: 'recent', label: 'Station', icon: RadioTower },
          { value: 'file', label: 'Files', icon: FileUp },
        ]}
        onChange={(next) => {
          cancel()
          setMode(next)
          if (next === 'replay' && selection.kind !== 'replay') onSelect(radarReplay)
        }}
      />
      {mode === 'replay' && (
        <>
          <SelectField
            label="Radar replay"
            className={input}
            value={selection.site}
            onChange={(event) => {
              const archive = radarReplays.find((item) => item.site === event.target.value)
              if (archive) onSelect(archive)
            }}
          >
            {radarReplays.map((item) => (
              <option value={item.site} key={item.site}>
                {item.title}
              </option>
            ))}
          </SelectField>
          <div className="flex items-baseline justify-between gap-1.5">
            <span className={secondary}>
              {selection.site} ·{' '}
              {new Date(selection.times[0]).toLocaleDateString('en-GB', {
                timeZone: 'UTC',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}{' '}
              · {selection.times.length} scans
            </span>
            {selection.site === 'KTLX' && (
              <ExternalLink className="text-[11px]" href="https://www.weather.gov/oun/events-20130531#elreno">
                NWS report
              </ExternalLink>
            )}
          </div>
          {mrms && <p className={secondary}>{fraser.credit}</p>}
          {selection.site === 'KTBW' && (
            <p className={secondary}>
              Open the 3D volume to compare radar echoes with GOES-16 cloud tops from overlapping scan times.
            </p>
          )}
        </>
      )}
      {mode === 'recent' && (
        <fieldset className="min-w-0 space-y-2" disabled={!!progress}>
          <SelectField
            label="NEXRAD station"
            className={input}
            value={radarSites[station] ? station : ''}
            onChange={(event) => setStation(event.target.value)}
          >
            {siteGroups.map(({ title, sites }) => (
              <optgroup key={title} label={title}>
                {sites.map((site) => (
                  <option key={site} value={site}>
                    {site} · {radarSites[site]}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value="">Other station…</option>
          </SelectField>
          {!radarSites[station] && (
            <FormField label="Station code">
              <input
                className={input}
                placeholder="KICT"
                value={station}
                autoCapitalize="characters"
                maxLength={4}
                onChange={(event) => setStation(event.target.value.toUpperCase())}
              />
            </FormField>
          )}
          {map && <NearestStation map={map} choose={setStation} />}
          <div className="flex items-center justify-between gap-2">
            <SegmentedControl
              label="Scans to load"
              size="sm"
              value={String(count)}
              options={[1, 3, 6].map((n) => ({
                value: String(n),
                label: n === 1 ? '1 scan' : String(n),
                title: `Up to ${n} scans`,
              }))}
              onChange={(value) => setCount(Number(value))}
              fullWidth={false}
            />
            <TextButton aria-expanded={archive} onClick={() => setArchive(!archive)}>
              <CalendarClock className="size-3.5" aria-hidden="true" />
              {archive ? 'Use latest' : 'Archive time'}
            </TextButton>
          </div>
          {archive && (
            <div className="space-y-1">
              <FormField label="At or before (UTC)">
                <input
                  type="datetime-local"
                  className={input}
                  value={when}
                  onChange={(event) => setWhen(event.target.value)}
                />
              </FormField>
              <div className="flex flex-wrap items-center gap-2">
                <span className={secondary}>Examples</span>
                {examples.map((example) => (
                  <TextButton
                    key={example.site}
                    onClick={() => {
                      setStation(example.site)
                      setWhen(example.time)
                      setError('')
                    }}
                  >
                    {example.name}
                  </TextButton>
                ))}
              </div>
            </div>
          )}
          <Button
            className={action}
            size="sm"
            type="button"
            disabled={!SITE_PATTERN.test(station) || (archive && !when)}
            onClick={() =>
              load({
                site: station,
                count,
                at: archive ? Date.parse(when + ':59.999Z') : Date.now(),
              })
            }
          >
            <RefreshCw aria-hidden="true" /> {archive ? 'Load archive' : 'Load latest'}
          </Button>
          <p className={secondary}>
            NOAA Level II via Unidata. Up to {count} {count === 1 ? 'scan' : 'scans'} from the preceding three hours,
            typically 2–25 MB each.
          </p>
        </fieldset>
      )}
      {mode === 'recent' && <StationProducts site={station} when={archive ? when : null} />}
      {mode === 'file' && (
        <>
          <input
            type="file"
            multiple
            hidden
            ref={fileInput}
            aria-label="NEXRAD Level II files"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? [])
              event.target.value = ''
              if (files.length) load({ files })
            }}
          />
          <Button
            className={action}
            type="button"
            size="sm"
            disabled={!!progress}
            onClick={() => fileInput.current?.click()}
          >
            <FileUp aria-hidden="true" /> Open Level II files
          </Button>
          <p className={secondary}>
            Choose up to {MAX_FILES} WSR-88D scans (V03–V06) from one station, raw or gzip, up to 96 MiB each. Files
            stay on this device.
          </p>
        </>
      )}
      {progress && (
        <div className="flex items-center gap-2">
          <InlineAlert loading className="min-w-0 flex-1">
            {progress}
          </InlineAlert>
          <TextButton onClick={cancel}>Cancel</TextButton>
        </div>
      )}
      {error && (
        <InlineAlert tone="error" className="text-red-300">
          {error}
        </InlineAlert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-1">
        {selection.source ? (
          <ExternalLink className="text-[11px]" href={selection.source}>
            {mrms ? 'NOAA MRMS' : 'NOAA Level II · Unidata'}
          </ExternalLink>
        ) : (
          <span className={secondary}>Local Level II</span>
        )}
        <div className="flex items-center gap-1">
          {volume?.elevations && <span className={secondary}>{volume.elevations.length} tilts</span>}
          <InfoTip label="About radar volumes and tracks">
            {mrms ? (
              'NOAA merges quality-controlled radar observations at 26 heights from 0.5 to 12 km above sea level. The map shows each column’s peak. Gaps can mean blocked beams, missing data or no coverage.'
            ) : (
              <>
                PGMaps grids the closest reflectivity gate at each tilt and interpolates between heights. Times mark the
                start of a multi-minute scan. Reflectivity shows each column’s peak. A cyan dot locates the radar. White
                rings mark areas of at least {CORE_KM2} km² at {CORE_DBZ} dBZ or higher. Trails link nearby centres up
                to {MAX_MINUTES} minutes apart and {MAX_KMH} km/h. Splits, mergers and clutter can shift them. Use
                official weather warnings for safety decisions.
              </>
            )}
          </InfoTip>
        </div>
      </div>
      {volume?.endTime && (
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className={secondary + ' tabular-nums'} title={volume.time + ' – ' + volume.endTime}>
            {volume.time.slice(11, 19)}–{volume.endTime.slice(11, 19)} UTC
          </span>
          {volume.sourceUrl && (
            <ExternalLink className="text-[11px]" href={volume.sourceUrl} title="Open the original Level II file">
              Original scan
            </ExternalLink>
          )}
        </div>
      )}
      {velocity && volume && <DopplerDetails volume={volume} />}
      {palette && !velocity && <PaletteControl palette={palette} />}
      {mode !== 'replay' && (
        <p className={secondary} role="status">
          Showing {selection.title} · {selection.times.length} {selection.times.length === 1 ? 'scan' : 'scans'} ·{' '}
          {selection.kind === 'replay' ? 'replay' : selection.kind === 'file' ? 'local' : 'Unidata'}
        </p>
      )}
    </div>
  )
}
