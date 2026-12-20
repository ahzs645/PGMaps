import { useEffect, useMemo } from 'react'
import { Map, MapScaleBar, useMap, WORKSPACE_MAP_CONTROLS } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import { LegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { useViewWindowRead } from '@/components/ui/map-view-read'
import type { LonLatBounds } from '@/components/ui/map-view-window'
import {
  fbpFuelType,
  FBP_FUEL_TYPES,
  FUEL_TYPE_ERROR_COLOR,
  fuelTypeFillExpression,
} from '@/lib/forestry/fuelTyping/fbpFuelTypes'
import type { FuelTypingOptions } from '@/lib/forestry/fuelTyping/fuelType'
import { typeStands, type TypedStand } from '@/lib/forestry/fuelTyping/summary'
import { readFuelTypingVri } from '@/lib/forestry/fuelTyping/vri'

/** Stands are read for the view from this zoom: wider, a view is megabytes of polygons (as the timber volume heat map). */
export const FUEL_TYPE_MIN_ZOOM = 12
const PRINCE_GEORGE: [number, number] = [-122.81, 53.894]

export interface FuelTypeRead {
  stands: TypedStand[]
  bounds: LonLatBounds | null
  loading: boolean
  belowMinZoom: boolean
  error: string | null
  truncated: boolean
}

const tip = (p: Record<string, unknown>) => {
  const type = fbpFuelType(typeof p.fuelType === 'string' ? p.fuelType : null)
  const modifier = typeof p.modifier === 'number' ? ` (${Math.round(p.modifier)}%)` : ''
  return mapTooltipHtml({
    title: type ? `${type.code}${modifier} · ${type.name}` : `Not typed: ${String(p.error ?? '')}`,
    rows: [
      ['Leading species', String(p.species || '—')],
      ['BEC', String(p.bec || '—')],
      ['Rule', `bcwft2018.py line ${String(p.rowRef ?? '—')}`],
      ...(p.missing ? [['Decided without', String(p.missing)] as [string, string]] : []),
    ],
  })
}

function FuelTypeLayer({ options, onRead }: { options: FuelTypingOptions; onRead: (read: FuelTypeRead) => void }) {
  const { map } = useMap()
  const view = useViewWindowRead(map, {
    enabled: true,
    minZoom: FUEL_TYPE_MIN_ZOOM,
    read: (window, signal) => readFuelTypingVri(window.bounds, (url, init) => fetch(url, init), { signal }),
  })
  const stands = useMemo(() => (view.data ? typeStands(view.data.features, options) : []), [view.data, options])
  const data = useMemo<GeoJSON.FeatureCollection>(() => {
    const species: Record<string, Record<string, unknown>> = Object.fromEntries(
      (view.data?.features ?? []).map((f) => [String(f.properties?.FEATURE_ID), f.properties ?? {}]),
    )
    return {
      type: 'FeatureCollection',
      features: stands.map((s) => {
        const p = species[s.featureId] ?? {}
        return {
          type: 'Feature' as const,
          geometry: s.geometry,
          properties: {
            id: s.featureId,
            fuelType: s.result.fuelType,
            modifier: s.result.modifier,
            rowRef: s.result.rowRef,
            error: s.result.error,
            missing: s.result.missing.join(', '),
            species: [p.SPECIES_CD_1, p.SPECIES_PCT_1 != null ? `${String(p.SPECIES_PCT_1)}%` : null]
              .filter(Boolean)
              .join(' '),
            bec: [p.BEC_ZONE_CODE, p.BEC_SUBZONE].filter(Boolean).join(' '),
          },
        }
      }),
    }
  }, [stands, view.data])
  useEffect(() => {
    onRead({
      stands,
      bounds: view.window?.bounds ?? null,
      loading: view.loading,
      belowMinZoom: view.belowMinZoom,
      error: view.error,
      truncated: !!view.data?.truncated,
    })
  }, [stands, view.window, view.loading, view.belowMinZoom, view.error, view.data, onRead])
  if (view.belowMinZoom) return null
  return (
    <MapFillLayer
      data={data}
      sourceKey="fuel-types"
      fillColor={fuelTypeFillExpression() as never}
      fillOpacity={0.65}
      lineColor="#1f2937"
      lineWidth={0.3}
      lineOpacity={0.4}
      hoverHtml={tip}
    />
  )
}

export function FuelTypeMap({
  options,
  onRead,
  shown,
}: {
  options: FuelTypingOptions
  onRead: (read: FuelTypeRead) => void
  /** Fuel types the current read holds, for the legend. */
  shown: ReadonlySet<string>
}) {
  return (
    <Map center={PRINCE_GEORGE} zoom={13} controls={WORKSPACE_MAP_CONTROLS}>
      <FuelTypeLayer options={options} onRead={onRead} />
      <MapScaleBar />
      <MapLegendPanel title="FBP fuel type" collapsible defaultCollapsed="mobile" width="fit">
        {FBP_FUEL_TYPES.filter((t) => shown.has(t.code)).map((t) => (
          <LegendItem key={t.code} color={t.color} swatchShape="square" label={`${t.code} ${t.name}`} />
        ))}
        {shown.has('error') && <LegendItem color={FUEL_TYPE_ERROR_COLOR} swatchShape="square" label="Not typed" />}
        {shown.size === 0 && <LegendItem color="#9ca3af" swatchShape="square" label="Zoom in to read stands" />}
      </MapLegendPanel>
    </Map>
  )
}
