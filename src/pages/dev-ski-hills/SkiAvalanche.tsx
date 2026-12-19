import { useCallback, useEffect, useRef, useState } from 'react'
import type * as maplibregl from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { dispatchMobileMapFeatureClick } from '@/components/ui/map-context'
import { Button } from '@/components/ui/button'
import { LegendItem, MapLegendNote, MapLegendSection } from '@/components/ui/map-panels'
import {
  fetchForecastAreas,
  fetchForecastProduct,
  fetchForecastRegions,
  fetchPointForecast,
} from '@/lib/avalancheCanada/api'
import {
  DANGER_LEGEND,
  formatForecastTime,
  joinForecastAreas,
  type DangerRating,
  type ForecastAreaProperties,
  type ForecastProduct,
  type ForecastRegion,
} from '@/lib/avalancheCanada/forecast'
import { SKI_LAYER_ANCHOR, SKI_FEATURE_LAYERS } from './SkiMapLayers'

/** MapLibre ids of the forecast layers, for the mounting setup and the measurement. */
export const SKI_AVALANCHE_SOURCE = 'ski-avalanche-regions'
export const SKI_AVALANCHE_FILL = 'ski-avalanche-fill'
export const SKI_AVALANCHE_LINE = 'ski-avalanche-line'
export const SKI_AVALANCHE_SELECTED = 'ski-avalanche-selected'

const FILL_OPACITY = 0.28
const SELECTED_LAYER_FILTER: maplibregl.FilterSpecification = ['==', ['get', 'id'], '']

interface Loaded<T> {
  data: T | null
  loading: boolean
  error: string | null
  retry: () => void
}

/**
 * Runs `load` for a token; the same token is never fetched twice (a retry changes it). With `keep`,
 * what was loaded stays available when the token is cleared, so a layer can hide without unmounting.
 */
function useLoadable<T>(token: string | null, load: (signal: AbortSignal) => Promise<T>, keep = false): Loaded<T> {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ token: string; data: T | null; error: string | null }>({
    token: '',
    data: null,
    error: null,
  })
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })
  const key = token === null ? null : `${token}#${attempt}`
  useEffect(() => {
    if (key === null || state.token === key) return
    const stop = new AbortController()
    loadRef.current(stop.signal).then(
      (data) => {
        if (!stop.signal.aborted) setState({ token: key, data, error: null })
      },
      (error: unknown) => {
        if (!stop.signal.aborted)
          setState({ token: key, data: null, error: error instanceof Error ? error.message : String(error) })
      },
    )
    return () => stop.abort()
  }, [key, state.token])
  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const settled = key !== null && state.token === key
  return {
    data: settled ? state.data : keep ? state.data : null,
    loading: key !== null && !settled,
    error: settled ? state.error : null,
    retry,
  }
}

/** Forecast areas, their danger colours and metadata, fetched when the overlay is first switched on. */
export function useAvalancheRegions(enabled: boolean) {
  return useLoadable(
    enabled ? 'regions' : null,
    async (signal) => {
      const [areas, regions] = await Promise.all([fetchForecastAreas(signal), fetchForecastRegions(signal)])
      return { areas: joinForecastAreas(areas, regions), regions }
    },
    true,
  )
}

function usePointForecast(lng: number, lat: number) {
  return useLoadable(`point:${lng.toFixed(4)},${lat.toFixed(4)}`, (signal) => fetchPointForecast(lng, lat, signal))
}

function useForecastProduct(productId: string | null) {
  return useLoadable(productId ? `product:${productId}` : null, (signal) =>
    fetchForecastProduct(productId ?? '', signal),
  )
}

/**
 * The forecast areas on the map, coloured by the day's highest danger. The source and layers stay
 * mounted once loaded and the overlay's switch and the selection change visibility and filter in place
 * (`docs/map-layer-loading.md`, Terrain analysis; `docs/ski-hills.md`, Avalanche forecast).
 */
export function SkiAvalancheLayer({
  data,
  visible,
  selectedId,
  onSelect,
  picking,
}: {
  data: GeoJSON.FeatureCollection<GeoJSON.Geometry, ForecastAreaProperties> | null
  visible: boolean
  selectedId: string | null
  onSelect: (id: string) => void
  picking: boolean
}) {
  const { map, isLoaded } = useMap()
  const latest = useRef({ onSelect, picking })
  useEffect(() => {
    latest.current = { onSelect, picking }
  })

  useEffect(() => {
    if (!map || !isLoaded || !data) return
    const before = map.getLayer(SKI_LAYER_ANCHOR) ? SKI_LAYER_ANCHOR : undefined
    map.addSource(SKI_AVALANCHE_SOURCE, { type: 'geojson', data, tolerance: 0.3 })
    map.addLayer(
      {
        id: SKI_AVALANCHE_FILL,
        type: 'fill',
        source: SKI_AVALANCHE_SOURCE,
        paint: { 'fill-color': ['get', 'dangerColor'], 'fill-opacity': FILL_OPACITY },
      },
      before,
    )
    map.addLayer(
      {
        id: SKI_AVALANCHE_LINE,
        type: 'line',
        source: SKI_AVALANCHE_SOURCE,
        paint: { 'line-color': ['get', 'dangerColor'], 'line-width': 1.6, 'line-opacity': 0.9 },
      },
      before,
    )
    map.addLayer(
      {
        id: SKI_AVALANCHE_SELECTED,
        type: 'line',
        source: SKI_AVALANCHE_SOURCE,
        filter: SELECTED_LAYER_FILTER,
        paint: { 'line-color': '#111827', 'line-width': 3.4, 'line-opacity': 0.95 },
      },
      before,
    )
    return () => {
      if (!map.getStyle()) return
      for (const id of [SKI_AVALANCHE_SELECTED, SKI_AVALANCHE_LINE, SKI_AVALANCHE_FILL])
        if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(SKI_AVALANCHE_SOURCE)) map.removeSource(SKI_AVALANCHE_SOURCE)
    }
  }, [map, isLoaded, data])

  useEffect(() => {
    if (!map || !isLoaded) return
    for (const id of [SKI_AVALANCHE_FILL, SKI_AVALANCHE_LINE, SKI_AVALANCHE_SELECTED])
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
  }, [map, isLoaded, visible, data])

  useEffect(() => {
    if (!map || !isLoaded || !map.getLayer(SKI_AVALANCHE_SELECTED)) return
    map.setFilter(SKI_AVALANCHE_SELECTED, selectedId ? ['==', ['get', 'id'], selectedId] : SELECTED_LAYER_FILTER)
  }, [map, isLoaded, selectedId, data])

  useEffect(() => {
    if (!map || !isLoaded || !data) return
    const hitLayers = [SKI_AVALANCHE_FILL, SKI_AVALANCHE_LINE]
    const onClick = (event: maplibregl.MapLayerMouseEvent) => {
      if (latest.current.picking || event.defaultPrevented) return
      // A run, lift, area or boundary sign in front of the forecast keeps the click.
      if (map.queryRenderedFeatures(event.point, { layers: [...SKI_FEATURE_LAYERS] }).length) return
      const id = event.features?.[0]?.properties?.id
      if (typeof id !== 'string' || !id) return
      // Tells the phone's feature card this click opened something, so it does not close as a blank click.
      dispatchMobileMapFeatureClick(map)
      latest.current.onSelect(id)
    }
    const onEnter = () => {
      if (!latest.current.picking) map.getCanvas().style.cursor = 'pointer'
    }
    const onLeave = () => {
      map.getCanvas().style.cursor = ''
    }
    for (const layer of hitLayers) {
      map.on('click', layer, onClick)
      map.on('mouseenter', layer, onEnter)
      map.on('mouseleave', layer, onLeave)
    }
    return () => {
      for (const layer of hitLayers) {
        map.off('click', layer, onClick)
        map.off('mouseenter', layer, onEnter)
        map.off('mouseleave', layer, onLeave)
      }
    }
  }, [map, isLoaded, data])

  return null
}

function DangerSwatch({ colour }: { colour: string }) {
  return (
    <span
      className="inline-block size-2.5 shrink-0 rounded-sm border border-black/10"
      style={{ backgroundColor: colour }}
      aria-hidden="true"
    />
  )
}

function DangerRow({ label, rating }: { label: string; rating: DangerRating }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1.5 text-foreground">
        <DangerSwatch colour={rating.colour} />
        {rating.display}
      </span>
    </div>
  )
}

/** The three elevation bands of the first forecast day (today). */
function DangerByBand({ product }: { product: ForecastProduct }) {
  const day = product.days[0]
  if (!day) return null
  return (
    <div className="space-y-1">
      {day.day && <p className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">{day.day}</p>}
      <DangerRow label="Alpine" rating={day.alpine} />
      <DangerRow label="Treeline" rating={day.treeline} />
      <DangerRow label="Below treeline" rating={day.belowTreeline} />
    </div>
  )
}

/** The forecast card's body, used in the sidebar (desktop) and the feature card (phone). */
function ForecastDetails({ product }: { product: ForecastProduct }) {
  const issued = formatForecastTime(product.issued, product.timezone)
  const valid = formatForecastTime(product.validUntil, product.timezone)
  return (
    <div className="space-y-3 text-xs">
      <DangerByBand product={product} />
      {(issued || valid) && (
        <p className="text-2xs text-muted-foreground">
          {issued && <>Issued {issued}</>}
          {issued && valid && ' · '}
          {valid && <>Valid until {valid}</>}
        </p>
      )}
      {product.highlights && <p className="whitespace-pre-line break-words leading-relaxed">{product.highlights}</p>}
      {product.notifications.map((line) => (
        <p key={line} className="break-words rounded border border-border bg-muted/40 p-2">
          {line}
        </p>
      ))}
      {product.problems.length > 0 && (
        <div className="space-y-2">
          <p className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">Avalanche problems</p>
          {product.problems.map((problem) => (
            <div key={problem.title} className="space-y-1">
              <p className="font-medium">{problem.title}</p>
              {problem.comment && (
                <p className="break-words leading-relaxed text-muted-foreground">{problem.comment}</p>
              )}
              {problem.factors.length > 0 && (
                <p className="break-words text-2xs text-muted-foreground">
                  {problem.factors.map((factor) => `${factor.label}: ${factor.value}`).join(' · ')}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
      {product.advice.length > 0 && (
        <div className="space-y-1">
          <p className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">Travel advice</p>
          <ul className="list-disc space-y-1 pl-4">
            {product.advice.map((line) => (
              <li key={line} className="break-words leading-relaxed">
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}
      {product.confidence && <p className="break-words text-muted-foreground">Confidence: {product.confidence}</p>}
      {product.summaries.map((summary) => (
        <details key={summary.title} className="rounded border border-border/80 px-2 py-1.5">
          <summary className="cursor-pointer font-medium">{summary.title}</summary>
          <p className="mt-1.5 whitespace-pre-line break-words leading-relaxed text-muted-foreground">{summary.text}</p>
        </details>
      ))}
      {product.url && (
        <a href={product.url} target="_blank" rel="noreferrer" className="inline-block underline">
          Full forecast on Avalanche Canada
        </a>
      )}
    </div>
  )
}

function LoadNote({ error, onRetry, what }: { error: string | null; onRetry: () => void; what: string }) {
  if (!error) return <p className="text-xs text-muted-foreground">Loading {what}…</p>
  return (
    <div className="space-y-1.5 text-xs">
      <p className="text-muted-foreground">Could not load {what} from Avalanche Canada.</p>
      <Button size="sm" variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </div>
  )
}

/** One region's forecast, in the sidebar over the list (desktop) or the feature card (phone). */
export function AvalancheRegionDetail({ region }: { region: ForecastRegion | null }) {
  const forecast = useForecastProduct(region?.productId ?? null)
  const name = region?.name || forecast.data?.title || 'Forecast area'
  return (
    <div className="space-y-3 text-xs">
      <div className="space-y-0.5">
        <p className="break-words text-sm font-medium leading-snug">{name}</p>
        <p className="text-muted-foreground">
          {region?.owner ?? 'Avalanche Canada'}
          {region ? ` · ${region.highest.display}` : ''}
        </p>
      </div>
      {!region?.productId ? (
        <p className="text-muted-foreground">No Avalanche Canada forecast is published for this area right now.</p>
      ) : forecast.loading ? (
        <LoadNote error={null} onRetry={forecast.retry} what="the forecast" />
      ) : forecast.error || !forecast.data ? (
        <LoadNote error={forecast.error ?? 'No forecast'} onRetry={forecast.retry} what="the forecast" />
      ) : (
        <ForecastDetails product={forecast.data} />
      )}
    </div>
  )
}

/**
 * The forecast covering the hill in view, for the sidebar while the overlay is on. Avalanche Canada's
 * point lookup answers with the region's product; where no forecast area covers the hill it is empty.
 */
export function AvalancheHillSummary({
  lng,
  lat,
  regions,
}: {
  lng: number
  lat: number
  regions: ReadonlyMap<string, ForecastRegion> | null
}) {
  const forecast = usePointForecast(lng, lat)
  if (forecast.loading) return <p className="text-xs text-muted-foreground">Loading the Avalanche Canada forecast…</p>
  if (forecast.error)
    return (
      <div className="space-y-1.5 text-xs">
        <p className="text-muted-foreground">Could not load the Avalanche Canada forecast.</p>
        <Button size="sm" variant="outline" onClick={forecast.retry}>
          Try again
        </Button>
      </div>
    )
  const product = forecast.data
  if (!product)
    return (
      <p className="text-xs text-muted-foreground">No Avalanche Canada forecast area covers this hill right now.</p>
    )
  const name = regions?.get(product.areaId)?.name ?? product.title
  const region = regions?.get(product.areaId) ?? null
  return (
    <div className="space-y-2 rounded-md border border-border p-2.5">
      <div className="space-y-0.5">
        <p className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
          {region?.owner ?? product.owner ?? 'Avalanche Canada'}
        </p>
        <p className="line-clamp-2 break-words text-xs font-medium leading-snug" title={name}>
          {name || 'Forecast area'}
        </p>
      </div>
      <DangerByBand product={product} />
      {product.highlights && (
        <p className="line-clamp-3 whitespace-pre-line break-words text-xs text-muted-foreground">
          {product.highlights}
        </p>
      )}
      {product.url && (
        <a href={product.url} target="_blank" rel="noreferrer" className="inline-block text-xs underline">
          Full forecast on Avalanche Canada
        </a>
      )}
    </div>
  )
}

/** The danger scale in the map's legend, with Avalanche Canada's credit beside the layer. */
export function SkiAvalancheLegend() {
  return (
    <>
      <MapLegendSection
        className="mt-1.5 border-t border-border pt-1.5"
        title="Avalanche forecast"
        description="Highest danger today, by Avalanche Canada"
      >
        {DANGER_LEGEND.map((level) => (
          <LegendItem key={level.value} swatchShape="square" color={level.colour} label={level.label} />
        ))}
      </MapLegendSection>
      <MapLegendNote className="max-w-64 px-0">
        Avalanche Canada’s public forecast (avalanche.ca), issued for today. Check their bulletin before you go; this
        map is no substitute for avalanche training.
      </MapLegendNote>
    </>
  )
}
