import { useEffect, useMemo, useState } from 'react'
import { useMap } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer } from '@/components/ui/map-layers'
import { LegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import { useObserveMapViewport } from '@/components/ui/map-viewport'
import { useIsMobile } from '@/hooks/useIsMobile'
import { escapeHtml } from '@/lib/escapeHtml'
import { authorityColor, extent, quarterColors, saleDate, type Authority, type Block, type Sale } from './data'

type Props = {
  sales: Sale[]
  selected?: Sale
  block?: Block
  authorities: Authority[]
  onSelect: (id: string, block?: string) => void
}

function tooltip(p: Record<string, unknown>) {
  return `<div class="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow">
    <strong>${escapeHtml(p.licence)}${p.block ? ' · Block ' + escapeHtml(p.block) : ''}</strong>
    <div>${escapeHtml(p.location)}</div><div>Scheduled ${escapeHtml(p.date)}</div></div>`
}

export function SaleLayers({ sales, selected, block, authorities, onSelect }: Props) {
  const { map, isLoaded } = useMap()
  const mobile = useIsMobile()
  const [overview, setOverview] = useState(true)
  useObserveMapViewport(map, ({ zoom }) => setOverview(zoom < 10), { events: ['zoomend'] })

  // Each marker represents one licence. At close range keep the original polygon rings and block IDs.
  const { points, polygons, periods } = useMemo(() => {
    const points: GeoJSON.FeatureCollection<GeoJSON.Point> = { type: 'FeatureCollection', features: [] }
    const polygons: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon> = {
      type: 'FeatureCollection',
      features: [],
    }
    const periods = new Map<string, string>()
    for (const sale of sales) {
      const color = quarterColors[sale.quarter] ?? '#64748b'
      periods.set(sale.period, color)
      const properties = { licence: sale.id, color, location: sale.location, date: saleDate(sale.date) }
      const [west, south, east, north] = sale.bounds
      points.features.push({
        type: 'Feature',
        properties,
        geometry: { type: 'Point', coordinates: [(west + east) / 2, (south + north) / 2] },
      })
      for (const b of sale.blocks)
        polygons.features.push({
          type: 'Feature',
          geometry: b.geometry,
          properties: { ...properties, id: sale.id + '/' + b.id, block: b.id },
        })
    }
    return { points, polygons, periods }
  }, [sales])

  const authorityData = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: authorities.map((a) => ({ type: 'Feature', properties: { id: a.key }, geometry: a.geometry })),
    }),
    [authorities],
  )
  const focus = useMemo(
    () =>
      block?.bounds ??
      (authorities.length
        ? extent(selected ? [selected, ...authorities] : authorities)
        : (selected?.bounds ?? extent(sales))),
    [sales, selected, block, authorities],
  )
  useEffect(() => {
    if (!isLoaded || !map || !focus) return
    const height = map.getContainer().clientHeight
    const padding = mobile ? { top: 72, left: 26, right: 26, bottom: Math.round(height * 0.6) } : 68
    map.fitBounds(focus, { padding, maxZoom: 15, duration: 450 })
  }, [focus, map, isLoaded, mobile])

  return (
    <>
      <MapFillLayer
        data={polygons}
        sourceKey="bcts-blocks"
        layerOrder={0}
        fillColor={['get', 'color']}
        fillOpacity={0.48}
        lineColor={['get', 'color']}
        lineOpacity={1}
        lineWidth={1.6}
        selectedIds={selected?.blocks.filter((b) => !block || b === block).map((b) => selected.id + '/' + b.id)}
        selectionColor="#f59e0b"
        selectionWidth={3}
        hoverFillOpacity={0.75}
        hoverHtml={overview ? undefined : tooltip}
        onFeatureClick={overview ? undefined : (_, __, p) => onSelect(String(p.licence), String(p.block))}
      />
      {authorities.length > 0 && (
        <MapFillLayer
          data={authorityData}
          layerOrder={1}
          fillColor={authorityColor}
          fillOpacity={0.06}
          lineColor={authorityColor}
          lineOpacity={1}
          lineWidth={2.5}
        />
      )}
      <MapCircleLayer
        data={points}
        layerOrder={2}
        color={['get', 'color']}
        radius={6}
        strokeWidth={1.5}
        visible={overview}
        idProperty="licence"
        selectedId={selected?.id}
        hoverHtml={tooltip}
        onFeatureClick={(id) => onSelect(id)}
      />
      {(periods.size > 0 || authorities.length > 0) && (
        <MapLegendPanel
          title={overview ? 'Scheduled licences' : 'Scheduled blocks'}
          collapsible
          defaultCollapsed="mobile"
          width="fit"
        >
          {[...periods].map(([period, color]) => (
            <LegendItem key={period} color={color} label={period} />
          ))}
          {authorities.length > 0 && <LegendItem color={authorityColor} label="Harvesting authority" />}
        </MapLegendPanel>
      )}
    </>
  )
}
