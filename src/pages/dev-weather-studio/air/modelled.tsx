import { useEffect, useState } from 'react'
import type { Map as MapLibre } from 'maplibre-gl'
import { CloudFog, LocateFixed } from 'lucide-react'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, MapSteppedLegend } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { withBase } from '@/lib/dataUrl'
import { fetchJson } from '@/lib/fetchJson'
import { PM25_NATIVE_VECTOR_URL } from '@/maps/aqmap/lib/pm25Grid'
import { timed } from './bcFeed'
import {
  contours,
  isSmokeSource,
  parseModelledSmoke,
  parseNativePm25,
  parseVisibleSmoke,
  VISIBLE_WINDOWS,
  type SmokeArchive,
  type SmokeSource,
} from './smokeArchives'

export { isSmokeSource, parseModelledSmoke, type SmokeSource }

const id = 'weather-studio-modelled-smoke'
const footprint = id + '-footprint'
const products = {
  modelled: {
    file: '/data/smoke/modelled.json',
    url: 'https://eer.cmc.ec.gc.ca/mandats/AutoSim/Fire/',
    agency: 'ECCC',
    label: 'ECCC smoke archive',
    legend: 'Smoke PM2.5 at 1 m · µg/m³',
    note: 'Lines show smoke concentration thresholds. CAMS shows total PM2.5 on a separate grid.',
  },
  native: {
    file: PM25_NATIVE_VECTOR_URL,
    url: 'https://eccc-msc.github.io/open-data/en/msc-data/nwp_raqdps/readme_raqdps-datamart/',
    agency: 'ECCC',
    label: 'ECCC RAQDPS PM2.5 archive',
    legend: 'Surface PM2.5 · µg/m³ · 10 km grid',
    note: 'Includes smoke and other sources. Labels give lower limits. Values below 1 µg/m³ are hidden.',
  },
  visible: {
    file: '/data/smoke/visible.json',
    url: 'https://satepsanone.nesdis.noaa.gov/pub/FIRE/web/HMS/Smoke_Polygons/Shapefile/2026/06/',
    agency: 'NOAA HMS',
    label: 'NOAA HMS visible smoke archive',
    legend: 'Visible smoke density',
    note: 'Satellite plumes can be high above the ground. Density does not measure surface PM2.5.',
  },
}

type Product = keyof typeof products
type Options = { map?: MapLibre | null; enabled: boolean; beforeId?: string; source?: SmokeSource }

async function load(product: Product, signal: AbortSignal): Promise<SmokeArchive[]> {
  // A same-tick source change or Strict Mode remount can cancel before fetching.
  await Promise.resolve()
  signal.throwIfAborted()
  const file = products[product].file
  if (product === 'visible') return parseVisibleSmoke(await fetchJson(file, timed(signal)))
  if (product === 'native') return [parseNativePm25(await fetchJson(file, timed(signal)))]
  return [parseModelledSmoke(await fetchJson(file, timed(signal)))]
}

function mount(map: MapLibre, product: Product, data: SmokeArchive['data'], beforeId?: string) {
  const { url, label } = products[product]
  function install() {
    if (map.getSource(id)) return
    map.addSource(id, {
      type: 'geojson',
      data,
      attribution: `<a href="${url}" target="_blank" rel="noopener noreferrer">${label} · AQMap</a>`,
    })
    const anchor = beforeId && map.getLayer(beforeId) ? beforeId : undefined
    if (product !== 'modelled') {
      map.addLayer(
        {
          id,
          type: 'fill',
          source: id,
          paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': 0.5 },
        },
        anchor,
      )
      return
    }
    // These are nested contours. Shade only the outer footprint to avoid
    // blending several different concentration colours over every high value.
    map.addLayer(
      {
        id: footprint,
        type: 'fill',
        source: id,
        filter: ['==', ['get', 'minPm25'], contours[0].label],
        paint: { 'fill-color': contours[0].color, 'fill-opacity': 0.17 },
      },
      anchor,
    )
    map.addLayer(
      {
        id,
        type: 'line',
        source: id,
        layout: { 'line-join': 'round', 'line-sort-key': ['get', 'minPm25'] },
        paint: { 'line-color': ['get', 'fill'], 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.2, 8, 2.4] },
      },
      anchor,
    )
  }
  if (map.getStyle()) install()
  map.on('style.load', install)
  return () => {
    map.off('style.load', install)
    if (!map.getStyle()) return
    for (const layer of [id, footprint]) if (map.getLayer(layer)) map.removeLayer(layer)
    if (map.getSource(id)) map.removeSource(id)
  }
}

/** One fixed snapshot at a time. All four HMS windows share a single lazy file. */
export function useModelledSmoke({ map, enabled, beforeId, source = 'modelled' }: Options) {
  const product = source === 'modelled' || source === 'native' ? source : 'visible'
  const { label, url } = products[product]
  const [cache, setCache] = useState<Partial<Record<Product, SmokeArchive[] | null>>>({})
  const records = cache[product]
  const archive = records?.[product === 'visible' ? VISIBLE_WINDOWS.findIndex((w) => w.source === source) : 0]
  useEffect(() => {
    if (!enabled || records !== undefined) return
    const controller = new AbortController()
    const signal = controller.signal
    load(product, signal).then(
      (result) => {
        if (!signal.aborted) setCache((prev) => ({ ...prev, [product]: result }))
      },
      () => {
        if (!signal.aborted) setCache((prev) => ({ ...prev, [product]: null }))
      },
    )
    return () => controller.abort()
  }, [enabled, product, records])
  useEffect(() => {
    if (map && enabled && archive) return mount(map, product, archive.data, beforeId)
  }, [map, enabled, product, archive, beforeId])
  const state = !enabled ? 'idle' : records === undefined ? 'loading' : archive ? 'ready' : 'error'
  const status = {
    state,
    url,
    label,
    message: !enabled
      ? ''
      : records === undefined
        ? 'Loading ' + label + '…'
        : (archive?.message ?? label + ' unavailable.'),
    credit: enabled && archive ? label + ' · AQMap · ' + archive.message : '',
  } as const
  const fit =
    map && enabled && archive
      ? () => map.fitBounds(archive.bounds, { padding: 30, duration: 500, pitch: 0, bearing: 0 })
      : undefined
  const retry = () => setCache((prev) => ({ ...prev, [product]: undefined }))
  return { enabled, source, product, status, fit, retry, bands: archive?.bands } as const
}

export function ModelledSmokePanel({
  smoke,
  onChange,
  onSourceChange,
}: {
  smoke: ReturnType<typeof useModelledSmoke>
  onChange: (enabled: boolean) => void
  onSourceChange: (source: SmokeSource) => void
}) {
  const { enabled, source, product, status, fit, retry, bands } = smoke
  const { file, agency, legend, note } = products[product]
  return (
    <div className="space-y-2 text-xs">
      <ToggleRow
        label="Smoke and PM2.5 archives"
        icon={CloudFog}
        tone="amber"
        description="AQMap · Fixed during playback"
        active={enabled}
        onClick={() => onChange(!enabled)}
      />
      {enabled && (
        <SelectField
          className="ws-select"
          label="Smoke or PM2.5 archive"
          hideLabel
          value={source}
          onChange={(event) => {
            if (isSmokeSource(event.target.value)) onSourceChange(event.target.value)
          }}
        >
          <option value="modelled">ECCC · Smoke contours</option>
          <option value="native">RAQDPS · Native PM2.5</option>
          <optgroup label="NOAA HMS · 17 Jun 2026 UTC">
            {VISIBLE_WINDOWS.map(({ source, start, end }) => (
              <option key={source} value={source}>
                Visible smoke · {start}–{end}
              </option>
            ))}
          </optgroup>
        </SelectField>
      )}
      {status.state === 'loading' && <InlineAlert loading>{status.message}</InlineAlert>}
      {status.state === 'error' && (
        <InlineAlert tone="warning">
          {status.message} <TextButton onClick={retry}>Retry</TextButton>
        </InlineAlert>
      )}
      {status.state === 'ready' && bands && (
        <>
          <p className="text-[11px] text-amber-300">{status.message}</p>
          <div className="space-y-1">
            <p>{legend}</p>
            <MapSteppedLegend bands={bands} />
          </div>
          <p className="text-[11px] text-muted-foreground">{note}</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TextButton disabled={!fit} onClick={fit}>
              <LocateFixed size={13} /> {product === 'native' ? 'Fit PM2.5' : 'Fit smoke'}
            </TextButton>
            <ExternalLink href={status.url}>{agency}</ExternalLink>
            <ExternalLink href={withBase(file)}>Snapshot</ExternalLink>
          </div>
        </>
      )}
    </div>
  )
}
