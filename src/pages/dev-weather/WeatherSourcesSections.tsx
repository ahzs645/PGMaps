/**
 * The sidebar's sections for the per-site radars, the surface stations and the city forecasts.
 */
import { CloudSun, ExternalLink, Radar, Thermometer } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { InlineAlert, KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import { AppSelect } from '@/components/ui/select'
import { ToggleRow } from '@/components/ui/toggle-row'
import type { CityForecast } from '@/lib/weather/cityForecasts'
import {
  ECCC_RADAR_SITES,
  SCAN_STEP_MS,
  SITE_IMAGE_KINDS,
  scanTime,
  siteImageUrl,
  type SiteImageKind,
} from '@/lib/weather/ecccSites'
import { NEXRAD_KINDS, NEXRAD_SITES, type NexradKind } from '@/lib/weather/nexrad'
import type { Observation } from '@/lib/weather/observations'
import type { NexradScanState } from './nexradScan'
import { stationRows } from './WeatherPoints'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className="mb-1 block text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

const timeOf = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : '—')

export interface NexradSectionProps {
  site: string
  onSite: (site: string) => void
  kind: NexradKind
  onKind: (kind: NexradKind) => void
  state: NexradScanState
  following: boolean
}

export function NexradSection({ site, onSite, kind, onKind, state, following }: NexradSectionProps) {
  const { scan } = state
  const detail = NEXRAD_KINDS.find((entry) => entry.kind === kind)?.detail
  return (
    <SidebarSection title="US radar site (NEXRAD)" icon={Radar}>
      <div className="space-y-3">
        <Field label="Site">
          <AppSelect
            value={site}
            onValueChange={onSite}
            options={NEXRAD_SITES.map((entry) => ({ value: entry.id, label: `${entry.id} · ${entry.name}` }))}
            triggerAriaLabel="NEXRAD site"
            className="w-full"
          />
        </Field>
        <Field label="Product">
          <AppSelect
            value={kind}
            onValueChange={(value) => onKind(value as NexradKind)}
            options={NEXRAD_KINDS.map((entry) => ({ value: entry.kind, label: entry.label }))}
            triggerAriaLabel="NEXRAD product"
            className="w-full"
          />
        </Field>
        {detail && <p className="text-xs leading-5 text-muted-foreground">{detail}</p>}
        {state.error && <InlineAlert tone="warning">{state.error}</InlineAlert>}
        {state.loading && (
          <p className="text-xs text-muted-foreground">
            Reading the scan{scan ? '; the map still shows the previous one' : ''}…
          </p>
        )}
        {scan && (
          <KeyValueRows
            variant="grid"
            rows={[
              { label: 'Scan', value: timeOf(scan.scanTime) },
              { label: 'Tilt', value: `${scan.elevationDegrees.toFixed(1)}°, the lowest` },
              { label: 'Range', value: `${Math.round(scan.rangeKm)} km` },
              { label: 'Volume pattern', value: `VCP ${scan.vcp}` },
              {
                label: 'Shown for',
                value: following ? 'the latest scan' : 'the timeline’s time, or the scan before it',
              },
            ]}
          />
        )}
        <p className="text-xs leading-5 text-muted-foreground">
          Decoded in the browser from the radar’s own Level 3 file, so the values are the radar’s: reflectivity takes
          the radar colour table above exactly, with no rate conversion. Click a blue site on the map to pick it.
        </p>
      </div>
    </SidebarSection>
  )
}

/** How many scans back an image may be looked for when the one asked for is not published yet. */
const STEPS_BACK = 4

function SiteImage({
  site,
  kind,
  accessible,
  at,
}: {
  site: string
  kind: SiteImageKind
  accessible: boolean
  at: number
}) {
  const scan = scanTime(at).getTime()
  const asked = `${site}|${kind}|${accessible}|${scan}`
  const [failed, setFailed] = useState({ asked, steps: 0 })
  const steps = failed.asked === asked ? failed.steps : 0
  const shown = scan - steps * SCAN_STEP_MS
  const url = siteImageUrl(site, kind, shown, accessible)
  if (steps > STEPS_BACK)
    return (
      <InlineAlert tone="warning">
        Datamart sent no {site} image for this time or the {STEPS_BACK} scans before it: not published, or refused (it
        turns away some browsers, such as headless ones).{' '}
        <a href={url.slice(0, url.lastIndexOf('/') + 1)} target="_blank" rel="noreferrer" className="underline">
          The site’s folder
        </a>
      </InlineAlert>
    )
  return (
    <figure className="space-y-1">
      <a href={url} target="_blank" rel="noreferrer">
        <img
          src={url}
          alt={`${site} radar image, ${new Date(shown).toLocaleString()}`}
          className="w-full rounded border border-border"
          onError={() => setFailed({ asked, steps: steps + 1 })}
        />
      </a>
      <figcaption className="text-2xs text-muted-foreground">
        {new Date(shown).toLocaleString()}
        {steps > 0 ? ` (the latest published; ${steps * 6} min before the timeline)` : ''}
      </figcaption>
    </figure>
  )
}

export interface SiteImagesSectionProps {
  site: string
  onSite: (site: string) => void
  kind: SiteImageKind
  onKind: (kind: SiteImageKind) => void
  accessible: boolean
  onAccessible: (accessible: boolean) => void
  /** The timeline's time; null for the latest. */
  at: string | null
}

export function SiteImagesSection(props: SiteImagesSectionProps) {
  const { site, kind, accessible } = props
  // With no timeline, the latest: the clock is read again every scan.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (props.at) return
    const timer = setInterval(() => setNow(Date.now()), SCAN_STEP_MS)
    return () => clearInterval(timer)
  }, [props.at])
  const at = props.at ? Date.parse(props.at) : now
  const cappi = kind === 'cappiRain' || kind === 'cappiSnow'
  return (
    <SidebarSection title="ECCC radar site images" icon={Radar}>
      <div className="space-y-3">
        <Field label="Site">
          <AppSelect
            value={site}
            onValueChange={props.onSite}
            options={ECCC_RADAR_SITES.map((entry) => ({ value: entry.id, label: `${entry.name} (${entry.id})` }))}
            triggerAriaLabel="ECCC radar site"
            className="w-full"
          />
        </Field>
        <Field label="Image">
          <AppSelect
            value={kind}
            onValueChange={(value) => props.onKind(value as SiteImageKind)}
            options={SITE_IMAGE_KINDS.map((entry) => ({ value: entry.kind, label: entry.label }))}
            triggerAriaLabel="ECCC site image"
            className="w-full"
          />
        </Field>
        {cappi && (
          <ToggleRow
            label="Colour-blind-safe colours"
            description="ECCC’s accessible version of the reflectivity image"
            active={accessible}
            tone="primary"
            className="text-sm"
            onClick={() => props.onAccessible(!accessible)}
          />
        )}
        <SiteImage site={site} kind={kind} accessible={cappi && accessible} at={at} />
        <p className="text-xs leading-5 text-muted-foreground">
          ECCC publishes each site’s scan every 6 minutes as a picture with its own map and legend, and MSC Datamart
          does not let pages read its files, so these show beside the map, not on it. Click a red site on the map to
          pick it.
        </p>
      </div>
    </SidebarSection>
  )
}

export interface StationsSectionProps {
  count: number
  hour: string | null
  readAt: Date | null
  loading: boolean
  error: string | null
  selected: Observation | null
}

export function StationsSection({ count, hour, readAt, loading, error, selected }: StationsSectionProps) {
  return (
    <SidebarSection title="Surface observations" icon={Thermometer}>
      <div className="space-y-2">
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        <p className="text-xs text-muted-foreground">
          {loading && !count
            ? 'Reading ECCC’s stations…'
            : `${count} stations${hour ? `, the hour from ${new Date(hour).toLocaleTimeString()}` : ''}${readAt ? `; read ${readAt.toLocaleTimeString()}` : ''}.`}
        </p>
        {selected ? (
          <div className="space-y-2 rounded-md border border-border p-3">
            <div className="text-sm font-semibold">{selected.name}</div>
            <div className="text-2xs text-muted-foreground">
              Observed {timeOf(selected.time)}
              {selected.provider ? ` · network ${selected.provider}` : ''}
            </div>
            <KeyValueRows variant="grid" rows={stationRows(selected).map(([label, value]) => ({ label, value }))} />
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Click a station on the map for its readings.</p>
        )}
      </div>
    </SidebarSection>
  )
}

export interface CitySectionProps {
  count: number
  readAt: Date | null
  loading: boolean
  error: string | null
  selected: CityForecast | null
}

export function CitySection({ count, readAt, loading, error, selected }: CitySectionProps) {
  const current = selected?.current
  return (
    <SidebarSection title="City forecasts" icon={CloudSun}>
      <div className="space-y-2">
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        <p className="text-xs text-muted-foreground">
          {loading && !count
            ? 'Reading ECCC’s forecasts…'
            : `${count} places${readAt ? `; read ${readAt.toLocaleTimeString()}` : ''}.`}
        </p>
        {selected ? (
          <div className="space-y-2 rounded-md border border-border p-3">
            <div className="text-sm font-semibold">{selected.name}</div>
            <div className="text-2xs text-muted-foreground">
              {selected.region ? `${selected.region} · ` : ''}Issued {timeOf(selected.updated)}
            </div>
            {selected.warnings.map((warning) => (
              <InlineAlert key={warning} tone="warning">
                {warning}
              </InlineAlert>
            ))}
            {current && (
              <KeyValueRows
                variant="grid"
                rows={[
                  current.condition ? { label: 'Now', value: current.condition } : null,
                  current.temperature !== null && { label: 'Temperature', value: `${current.temperature} °C` },
                  current.humidity !== null && { label: 'Humidity', value: `${current.humidity} %` },
                  current.windSpeed !== null && {
                    label: 'Wind',
                    value:
                      `${current.windDirection ?? ''} ${current.windSpeed} km/h${current.windGust ? `, gusts ${current.windGust}` : ''}`.trim(),
                  },
                  current.pressure !== null && { label: 'Pressure', value: `${current.pressure} kPa` },
                  current.station ? { label: 'Observed at', value: current.station } : null,
                ]}
              />
            )}
            <ul className="max-h-72 space-y-2 overflow-y-auto border-t border-border pt-2">
              {selected.periods.map((period) => (
                <li key={period.name} className="text-xs leading-5">
                  <span className="font-medium">{period.name}:</span> {period.summary}
                </li>
              ))}
            </ul>
            {selected.url && (
              <a
                href={selected.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
              >
                The forecast on weather.gc.ca <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Click a place on the map for its forecast.</p>
        )}
      </div>
    </SidebarSection>
  )
}
