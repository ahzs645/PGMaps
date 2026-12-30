import { useEffect, useState } from 'react'
import type { Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl'
import { Focus } from 'lucide-react'
import { LegendItem } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { CELL_COLORS, type CellPhase, type StormCell } from './cells'
import { imageryLayerIds } from './render'

const layers = imageryLayerIds('convective-cells')

function temperature(value: number | null) {
  return value === null ? '—' : value.toFixed(1) + ' °C'
}

/** The provider's stage is independent of temperature. A cold, decaying
 * anvil must not be relabelled as vigorous growth. */
export function CellReadout({ map, cells }: { map: MapLibreMap; cells: readonly StormCell[] }) {
  const [selected, select] = useState<string | null>(null)
  const growing = cells.find((cell) => cell.phase === 'Growing' && cell.minimum !== null)
  const cell = cells.find((item) => item.id === selected) ?? growing ?? cells[0]
  useEffect(() => {
    const click = (event: MapMouseEvent) => {
      const layer = layers.find((id) => map.getLayer(id) && Number(map.getPaintProperty(id, 'fill-opacity')) > 0)
      if (!layer) return
      const hit = map.queryRenderedFeatures(event.point, { layers: [layer, layer + '-labels'] })[0]
      if (!hit) return
      event.preventDefault()
      select(hit.properties.id)
    }
    map.on('click', click)
    return () => {
      map.off('click', click)
    }
  }, [map])

  function focus(item: StormCell) {
    select(item.id)
    map.flyTo({ center: [item.lon, item.lat], zoom: 6, duration: 850, pitch: 0 })
  }

  if (!cell) return null
  return (
    <div className="space-y-2 rounded-md bg-muted/60 p-2 text-[11px]">
      <p className="font-semibold">{cells.length.toLocaleString()} satellite detections</p>
      <div className="grid grid-cols-2 gap-1">
        {(Object.keys(CELL_COLORS) as CellPhase[]).map((phase) => {
          const count = cells.filter((item) => item.phase === phase).length
          return count ? (
            <LegendItem key={phase} color={CELL_COLORS[phase]} label={phase + ' · ' + count} swatchShape="square" />
          ) : null
        })}
      </div>
      {growing && (
        <TextButton tone="accent" onClick={() => focus(growing)}>
          <Focus size={12} aria-hidden />
          Coldest growing cell
        </TextButton>
      )}
      <div className="space-y-1 border-t border-border pt-1 tabular-nums">
        <p className="font-semibold" style={{ color: CELL_COLORS[cell.phase] }}>
          {cell.stage}
        </p>
        <TextButton tone="muted" onClick={() => focus(cell)} aria-label="Centre on selected storm cell">
          {Math.abs(cell.lat).toFixed(2)}°{cell.lat < 0 ? 'S' : 'N'} · {Math.abs(cell.lon).toFixed(2)}°
          {cell.lon < 0 ? 'W' : 'E'}
          <Focus size={11} aria-hidden />
        </TextButton>
        <dl className="grid grid-cols-[1fr_auto] gap-x-2">
          <dt>Minimum IR</dt>
          <dd className="text-right">{temperature(cell.minimum)}</dd>
          <dt>Mean IR</dt>
          <dd className="text-right">{temperature(cell.mean)}</dd>
          <dt>Top pressure</dt>
          <dd className="text-right">{cell.pressure === null ? '—' : cell.pressure + ' hPa'}</dd>
        </dl>
      </div>
      <p className="text-[var(--ws-dim)]">
        Select an outline or temperature on the map to inspect a cell. Stage comes from NWC SAF.
      </p>
    </div>
  )
}
