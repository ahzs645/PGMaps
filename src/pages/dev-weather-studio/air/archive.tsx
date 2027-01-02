import { usePictureLight } from '@/lib/theme/picture'
import { useEffect, useMemo, useState } from 'react'
import type { Map as MapLibre } from 'maplibre-gl'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, SearchInput } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { withBase } from '@/lib/dataUrl'
import { dateLabel } from '../time'
import {
  ARCHIVE_NETWORKS,
  DIRECTORY,
  MANIFEST,
  isMonitoring,
  loadDirectory,
  type ArchiveNetwork,
  type ArchiveSite,
} from './directory'
import { BC_STATIONS, useStationPick } from './layer'
import { showAirCard } from './StationCard'

export { ARCHIVE_NETWORKS, type ArchiveNetwork }

const layer = 'weather-studio-air-archive'
const labels: Partial<Record<ArchiveNetwork, string>> = { PA: 'PurpleAir', FEM: 'Agency · FEM', EGG: 'Air Quality Egg' }
const empty: ArchiveSite[] = []

function mount(map: MapLibre, sites: ArchiveSite[], light: boolean) {
  const data: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type: 'FeatureCollection',
    features: sites.map(({ id, lat, lng }) => ({
      type: 'Feature',
      properties: { id },
      geometry: { type: 'Point', coordinates: [lng, lat] },
    })),
  }
  function install() {
    if (map.getSource(layer)) return
    map.addSource(layer, {
      type: 'geojson',
      data,
      attribution: `<a href="${withBase(MANIFEST)}" target="_blank" rel="noopener noreferrer">PGMaps · AQMap archive</a>`,
    })
    map.addLayer(
      {
        id: layer,
        type: 'circle',
        source: layer,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 3, 9, 7],
          'circle-color': '#00000000',
          'circle-stroke-color': light ? '#7e22ce' : '#d5adff',
          'circle-stroke-width': 1.7,
        },
      },
      map.getLayer(BC_STATIONS) ? BC_STATIONS : undefined,
    )
  }
  if (map.getStyle()) install()
  map.on('style.load', install)
  return () => {
    map.off('style.load', install)
    if (!map.getStyle()) return
    if (map.getLayer(layer)) map.removeLayer(layer)
    if (map.getSource(layer)) map.removeSource(layer)
  }
}

function ArchiveDetails({ site }: { site: ArchiveSite }) {
  return (
    <div className="space-y-1 text-xs">
      <p className="break-words">
        {labels[site.network] ?? site.network} · {site.id}
        {site.region && ' · ' + site.region}
      </p>
      {isMonitoring(site.network) ? (
        <>
          <p>{site.pm25 === null ? 'No archived PM2.5' : 'Archived PM2.5 · ' + site.pm25 + ' µg/m³'}</p>
          {site.sourceTime && (
            <p className="text-muted-foreground">Reported {site.sourceTime} · Time zone unspecified</p>
          )}
        </>
      ) : (
        <p>Location only{site.status && ' · Listed as ' + site.status}</p>
      )}
      <p className="text-muted-foreground">
        {site.lat.toFixed(4)}°, {site.lng.toFixed(4)}°
      </p>
    </div>
  )
}

export function useAirArchive({ map, network }: { map: MapLibre | null; network: ArchiveNetwork | null }) {
  const light = usePictureLight()
  const [id, select] = useStationPick(map, layer)
  const enabled = !!network
  // The directory is a single static file. Reuse it across networks and scene changes.
  const [directory, setDirectory] = useState<Awaited<ReturnType<typeof loadDirectory>> | null>()
  useEffect(() => {
    if (!enabled || directory !== undefined) return
    const controller = new AbortController()
    loadDirectory(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setDirectory(data)
      },
      () => {
        if (!controller.signal.aborted) setDirectory(null)
      },
    )
    return () => controller.abort()
  }, [enabled, directory])
  const sites = (network && directory?.sites.get(network)) ?? empty
  const current = id ? sites.find((site) => site.id === id) : undefined
  const stamp = useMemo(() => (directory ? dateLabel(directory.generated, 'utc', 'date') : ''), [directory])
  const state: 'idle' | 'loading' | 'ready' | 'error' = !network
    ? 'idle'
    : directory === undefined
      ? 'loading'
      : sites.length
        ? 'ready'
        : 'error'
  const status = {
    state,
    message: !network
      ? ''
      : state === 'loading'
        ? 'Reading station archive…'
        : state === 'error'
          ? 'Archive unavailable for ' + network
          : stamp + ' · ' + (labels[network] ?? network) + ' · ' + sites.length + ' sites',
    url: withBase(MANIFEST),
  } as const
  useEffect(() => {
    if (map && sites.length) return mount(map, sites, light)
  }, [map, sites, light])
  useEffect(() => {
    if (!map || !current) return
    return showAirCard(
      map,
      current,
      {
        eyebrow: <span style={{ color: 'var(--ws-violet)' }}>AQMap archive · {stamp}</span>,
        children: <ArchiveDetails site={current} />,
      },
      () => select(undefined),
    )
  }, [map, current, stamp, select])
  function inspect(id: string) {
    const site = sites.find((item) => item.id === id)
    select(site?.id)
    if (site && map) map.easeTo({ center: [site.lng, site.lat], zoom: Math.max(9, map.getZoom()), duration: 500 })
  }
  return { network, sites, current, status, inspect, retry: () => setDirectory(undefined) }
}

const siteOption = (site: ArchiveSite) => ({ value: site.id, label: site.name + ' · ' + site.id })

function SitePicker({ sites, current, inspect }: ReturnType<typeof useAirArchive>) {
  const [term, setTerm] = useState('')
  const matches = useMemo(() => {
    const query = term.trim().toLowerCase()
    return query
      ? sites.filter((site) => [site.id, site.name, site.region].some((value) => value.toLowerCase().includes(query)))
      : sites
  }, [term, sites])
  // A network has thousands of sites. Build their options once per search, not on every render.
  const options = useMemo(() => {
    const listed = matches.map(siteOption)
    const extra = current && !matches.includes(current) ? [siteOption(current)] : []
    const prompt = matches.length ? 'Choose a site · ' + matches.length : 'No matching sites'
    return [{ value: '', label: prompt }, ...extra, ...listed]
  }, [matches, current])
  return (
    <>
      <SearchInput
        icon
        value={term}
        data-map-search-input="false"
        aria-label="Filter archived stations"
        placeholder="Name, region or ID"
        onChange={(event) => setTerm(event.target.value)}
        onClear={() => setTerm('')}
      />
      <SelectField
        className="ws-select"
        hideLabel
        label="Inspect an archived station"
        value={current?.id ?? ''}
        onChange={(event) => inspect(event.target.value)}
        options={options}
      />
      {current && (
        <div className="rounded-md border p-2">
          <ArchiveDetails site={current} />
        </div>
      )}
    </>
  )
}

export function AirArchivePanel({
  archive,
  onChange,
}: {
  archive: ReturnType<typeof useAirArchive>
  onChange: (network: ArchiveNetwork | null) => void
}) {
  const { network, status } = archive
  return (
    <div className="space-y-2 border-t pt-3 text-xs">
      <SelectField
        label="AQMap station archive"
        className="ws-select"
        value={network ?? ''}
        onChange={(event) => {
          archive.inspect('')
          onChange(ARCHIVE_NETWORKS.find((item) => item === event.target.value) ?? null)
        }}
      >
        <option value="">Off</option>
        {ARCHIVE_NETWORKS.map((item) => (
          <option value={item} key={item}>
            {labels[item] ?? item}
            {!isMonitoring(item) && ' · locations'}
          </option>
        ))}
      </SelectField>
      {status.state === 'loading' && <InlineAlert loading>{status.message}</InlineAlert>}
      {status.state === 'error' && (
        <InlineAlert tone="warning">
          {status.message} <TextButton onClick={archive.retry}>Retry</TextButton>
        </InlineAlert>
      )}
      {status.state === 'ready' && network && (
        <>
          <p style={{ color: 'var(--ws-violet)' }}>○ {status.message}</p>
          <p className="text-[11px] text-muted-foreground">
            Fixed archive.{' '}
            {isMonitoring(network) ? 'Select a site for the reported time.' : 'Locations only. No readings.'}{' '}
            <ExternalLink href={status.url}>PGMaps manifest</ExternalLink> ·{' '}
            <ExternalLink href={withBase(DIRECTORY)}>Site data</ExternalLink>
          </p>
          <SitePicker {...archive} key={network} />
        </>
      )}
    </div>
  )
}
