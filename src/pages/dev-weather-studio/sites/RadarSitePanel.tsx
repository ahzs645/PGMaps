import { useEffect, useState } from 'react'
import type { Map as MapLibre } from 'maplibre-gl'
import { ChevronLeft, ChevronRight, LocateFixed, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { dateLabel } from '../time'
import {
  ECCC_RADAR_SITES,
  SCAN_STEP_MS,
  SITE_IMAGE_KINDS,
  nearestSite,
  scanTime,
  siteImageUrl,
  type SiteImageKind,
} from '@/lib/weather/ecccSites'

const licence = 'https://eccc-msc.github.io/open-data/en/licence/'
const products = 'https://eccc-msc.github.io/open-data/en/msc-data/obs_radar/readme_radarimage-datamart/'
const history = 'https://climate.weather.gc.ca/radar/index_e.html'
const outages =
  'https://www.canada.ca/en/environment-climate-change/services/weather-general-tools-resources/radar-overview/outages-maintenance.html'
const day = 86_400_000
const note = 'text-[11px] leading-4 text-muted-foreground'

/** Keep the original image outside all map and presentation canvases. No CORS access is required. */
function ScanImage({ url, label }: { url: string; label: string }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  useEffect(() => {
    if (status !== 'loading') return
    const timer = setTimeout(() => setStatus('error'), 20_000)
    return () => clearTimeout(timer)
  }, [status])
  if (status === 'error') {
    return (
      <InlineAlert tone="warning">
        This ECCC Datamart scan is unavailable. Try an earlier time or check{' '}
        <ExternalLink href={outages}>ECCC radar outages</ExternalLink>.
      </InlineAlert>
    )
  }
  return (
    <>
      {status === 'loading' && <InlineAlert loading>Loading ECCC scan…</InlineAlert>}
      <ExternalLink href={url} hideIcon className={status === 'ready' ? 'block' : 'hidden'}>
        <img
          src={url}
          alt={label}
          className="w-full rounded border border-border"
          onLoad={() => setStatus('ready')}
          onError={() => setStatus('error')}
        />
      </ExternalLink>
    </>
  )
}

type Request = { at: number; first: number; last: number; sequence: number }

/** Each button requests one scan. Playback, pan, selection changes and errors never start downloads. */
function ScanPicker({
  site,
  kind,
  accessible,
  time,
}: {
  site: string
  kind: SiteImageKind
  accessible: boolean
  time: number | null
}) {
  const [scan, setScan] = useState<Request | null>(null)
  function show(target?: number) {
    const now = Date.now()
    // Datamart keeps 30 dated folders. Allow one scan for publication on a recent request.
    const last = scanTime(now).getTime()
    const first = (Math.floor(now / day) - 29) * day
    const at = target === undefined ? last - SCAN_STEP_MS : scanTime(target).getTime()
    setScan((previous) => ({ at, first, last, sequence: (previous?.sequence ?? 0) + 1 }))
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-1.5">
        <Button size="sm" className="px-1 text-xs" onClick={() => show()}>
          Recent scan
        </Button>
        <Button
          size="sm"
          className="px-1 text-xs"
          variant="secondary"
          disabled={time == null}
          onClick={() => {
            if (time != null) show(time)
          }}
        >
          Use map time
        </Button>
      </div>
      {scan &&
        (scan.at >= scan.first && scan.at <= scan.last ? (
          <figure className="space-y-2">
            <figcaption className="flex items-center justify-between gap-1">
              <TextButton
                aria-label="Previous six-minute scan"
                disabled={scan.at <= scan.first}
                onClick={() => show(scan.at - SCAN_STEP_MS)}
              >
                <ChevronLeft size={16} aria-hidden />
              </TextButton>
              <time className="text-xs font-medium tabular-nums" dateTime={new Date(scan.at).toISOString()}>
                {dateLabel(scan.at, 'utc')}
              </time>
              <TextButton
                aria-label="Next six-minute scan"
                disabled={scan.at >= scan.last}
                onClick={() => show(scan.at + SCAN_STEP_MS)}
              >
                <ChevronRight size={16} aria-hidden />
              </TextButton>
            </figcaption>
            <ScanImage
              key={scan.sequence}
              url={siteImageUrl(site, kind, scan.at, accessible)}
              label={[
                site,
                SITE_IMAGE_KINDS.find((entry) => entry.kind === kind)?.label,
                dateLabel(scan.at, 'utc'),
              ].join(' · ')}
            />
          </figure>
        ) : (
          <InlineAlert tone="warning">
            Choose a map time in the past 30 days or use a recent scan.{' '}
            <ExternalLink href={history}>ECCC radar archive</ExternalLink>
          </InlineAlert>
        ))}
    </>
  )
}

export function RadarSitePanel({ map, time }: { map: MapLibre | null; time: number | null }) {
  const [id, setId] = useState('CASPG')
  const [kind, setKind] = useState<SiteImageKind>('dpqpeRain')
  const [accessible, setAccessible] = useState(false)
  const site = ECCC_RADAR_SITES.find((entry) => entry.id === id)!
  const cappi = kind === 'cappiRain' || kind === 'cappiSnow'
  return (
    <div className="space-y-2 text-xs">
      <SelectField
        label="ECCC radar site"
        className="ws-select"
        value={site.id}
        onChange={(event) => setId(event.target.value)}
      >
        {ECCC_RADAR_SITES.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.name} · {entry.id}
          </option>
        ))}
      </SelectField>
      {map && (
        <div className="flex flex-wrap items-center justify-between gap-1">
          <TextButton
            onClick={() => {
              const { lat, lng } = map.getCenter()
              setId(nearestSite(ECCC_RADAR_SITES, lat, lng)!.id)
            }}
          >
            <LocateFixed size={13} aria-hidden />
            Nearest to centre
          </TextButton>
          <TextButton onClick={() => map.easeTo({ center: [site.longitude, site.latitude], zoom: 6, duration: 550 })}>
            <MapPin size={13} aria-hidden />
            Centre on site
          </TextButton>
        </div>
      )}
      <SelectField
        label="Radar product"
        className="ws-select"
        value={kind}
        onChange={(event) => setKind(event.target.value as SiteImageKind)}
      >
        {SITE_IMAGE_KINDS.map(({ kind, label }) => (
          <option key={kind} value={kind}>
            {label}
          </option>
        ))}
      </SelectField>
      {cappi && (
        <ToggleRow label="Colour-blind-safe palette" active={accessible} onClick={() => setAccessible(!accessible)} />
      )}
      <ScanPicker
        key={[site.id, kind, accessible].join('|')}
        site={site.id}
        kind={kind}
        accessible={cappi && accessible}
        time={time}
      />
      <p className={note}>
        Select an image for full size. Recent scans allow six minutes for publication. The image stays fixed during
        playback and is excluded from map exports.
      </p>
      <p className={note}>
        <ExternalLink href={products} className="text-[11px]">
          Environment and Climate Change Canada
        </ExternalLink>
        {' · '}
        <ExternalLink href={licence} className="text-[11px]">
          End-use licence
        </ExternalLink>
      </p>
    </div>
  )
}
