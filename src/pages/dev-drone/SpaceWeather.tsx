import { useCallback, useEffect, useMemo, useState } from 'react'
import { Satellite } from 'lucide-react'
import { SelectField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { StatGroup } from '@/components/ui/stat-group'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useFeed } from './useFeed'
import { KP_URL, ORBITS_URL, SYSTEMS, kpAt, parseKp, parseOrbits, satelliteCounts } from './spaceWeatherData'
import type { Site } from './weather'

const parseKpResponse = async (response: Response) => parseKp(await response.json())

export function useKpForecast() {
  const feed = useFeed(KP_URL, parseKpResponse)
  const at = useCallback((time: number) => kpAt(feed.data, time), [feed.data])
  return { ...feed, at }
}

// CelesTrak asks clients to download at most once per two hours. Store only
// the public orbital data, never the pin, and share in-flight requests.
const CACHE_KEY = 'pgmaps-gnss-v1'
const CACHE_MS = 2 * 60 * 60 * 1000
type Catalogue = { fetched: number; orbits: ReturnType<typeof parseOrbits> }
let request: { started: number; promise: Promise<Catalogue> } | undefined

async function loadCatalogue(now: number): Promise<Catalogue> {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null')
    if (Number.isFinite(saved?.fetched) && now >= saved.fetched && now - saved.fetched < CACHE_MS)
      return { fetched: saved.fetched, orbits: parseOrbits(saved.rows) }
  } catch {
    // Storage may be disabled, full or contain an invalid entry.
  }
  const response = await fetch(ORBITS_URL)
  if (!response.ok) throw Error('GNSS elements unavailable')
  const rows = await response.json()
  const orbits = parseOrbits(rows)
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ fetched: now, rows }))
  } catch {
    // The in-memory cache still works.
  }
  return { fetched: now, orbits }
}

function useCatalogue() {
  const [catalogue, setCatalogue] = useState<Catalogue | null>()
  useEffect(() => {
    let active = true
    let timer: number
    const load = () => {
      const now = Date.now()
      if (!request || now - request.started >= CACHE_MS) request = { started: now, promise: loadCatalogue(now) }
      request.promise.then(
        (data) => {
          if (!active) return
          // A disk hit can be older than the request that read it.
          if (request) request.started = data.fetched
          setCatalogue(data)
          timer = window.setTimeout(load, Math.max(1000, data.fetched + CACHE_MS - Date.now()))
        },
        () => {
          if (active) setCatalogue(null)
        },
      )
    }
    load()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [])
  return catalogue
}

function utc(stamp: number) {
  return new Date(stamp).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
}

export function SpaceWeather({ site, time, kp }: { site: Site; time: number; kp: ReturnType<typeof useKpForecast> }) {
  const current = kp.at(time)
  const catalogue = useCatalogue()
  const [mask, setMask] = useState(10)
  const [selected, setSelected] = useState({ GPS: true, GLONASS: true, Galileo: true, BeiDou: true })
  const sky = useMemo(
    () => catalogue && satelliteCounts(catalogue.orbits, site, time, mask),
    [catalogue, site, time, mask],
  )
  const enabled = SYSTEMS.filter((name) => selected[name])
  const visible =
    sky && enabled.length && enabled.every((name) => sky.counts[name] !== null)
      ? enabled.reduce((sum, name) => sum + (sky.counts[name] ?? 0), 0)
      : '—'

  return (
    <SidebarSection
      title="Space weather"
      icon={Satellite}
      className="space-y-2"
      actions={
        <button
          className="text-xs font-medium underline disabled:opacity-50"
          disabled={kp.loading}
          onClick={kp.refresh}
        >
          Refresh Kp
        </button>
      }
    >
      <StatGroup
        variant="tiles"
        size="sm"
        columns={2}
        items={[
          {
            label: 'Planetary Kp',
            value: current?.value.toFixed(2) ?? '—',
            loading: kp.loading,
            note: current?.status ?? (kp.failed ? 'Feed unavailable' : 'Outside coverage'),
          },
          {
            label: 'Satellites in view',
            value: visible,
            loading: catalogue === undefined,
            note: catalogue === null ? 'Feed unavailable' : 'Open sky ≥ ' + mask + '°',
          },
        ]}
      />
      <p className="text-xs text-muted-foreground">
        <a
          href="https://www.swpc.noaa.gov/products/planetary-k-index"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          NOAA SWPC
        </a>
        {current && ' · 3 h from ' + utc(current.start * 1000)}
      </p>
      <details className="text-xs leading-5">
        <summary className="cursor-pointer font-medium">Satellite settings and sources</summary>
        <div className="mt-2 space-y-2">
          <div className="grid grid-cols-2 gap-1.5">
            {SYSTEMS.map((name) => (
              <ToggleRow
                key={name}
                label={name}
                active={selected[name]}
                trailing={sky?.counts[name] ?? '—'}
                disabled={enabled.length === 1 && selected[name]}
                onClick={() => setSelected((prev) => ({ ...prev, [name]: !prev[name] }))}
              />
            ))}
          </div>
          <SelectField
            label="Minimum elevation above horizon"
            value={mask}
            onChange={(event) => setMask(Number(event.target.value))}
          >
            {[5, 10, 15, 20, 30].map((degrees) => (
              <option key={degrees} value={degrees}>
                {degrees}°
              </option>
            ))}
          </SelectField>
          <p className="text-muted-foreground">
            <a href="https://celestrak.org/NORAD/elements/" target="_blank" rel="noreferrer" className="underline">
              CelesTrak GNSS
            </a>
            {catalogue && ' · fetched ' + utc(catalogue.fetched)}. SGP4 estimates at the selected time assume sea level
            and an open horizon. Terrain, buildings, satellite health and receiver support can reduce usable signals.
            {sky &&
              sky.skipped > 0 &&
              ' Excluded ' + sky.skipped + ' unusable orbits or epochs more than 7 days from the selected time.'}
          </p>
        </div>
      </details>
    </SidebarSection>
  )
}
