import { useEffect, useMemo, useState } from 'react'
import { MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import { escapeHtml } from '@/lib/escapeHtml'
import { ImagerySource } from './overview/location/ImagerySource'
import { SurveyMap } from './overview/location/SurveyMap'
import { geographicTiles } from './tileMapData'
import type { OnlineTileProps } from './TileMap'

type Geometry = ReturnType<typeof geographicTiles>

/** MapLibre otherwise wraps the real control in a second, generic button. */
function configureMarker(button: HTMLButtonElement | null) {
  const marker = button?.closest<HTMLElement>('.maplibregl-marker')
  if (!marker) return
  marker.setAttribute('role', 'presentation')
  marker.setAttribute('aria-label', '')
  marker.style.pointerEvents = 'none'
}

function GeographicOverlay(props: OnlineTileProps & { geometry: Geometry }) {
  const { geometry, cells, selected, onSelect } = props
  const { map, isLoaded } = useMap()
  const [showLabels, setShowLabels] = useState(true)
  useEffect(() => {
    if (!map) return
    const update = () => {
      const [a, b] = geometry.centres
      if (a && b) setShowLabels(map.project(a).dist(map.project(b)) > 50)
    }
    if (isLoaded) update()
    map.on('zoom', update)
    return () => {
      map.off('zoom', update)
    }
  }, [map, isLoaded, geometry])
  const state = useMemo(() => Object.fromEntries(cells.map((c) => [c.id, { color: c.color }])), [cells])
  return (
    <>
      <MapFillLayer
        data={geometry.collection}
        featureState={state}
        fillColor={['coalesce', ['feature-state', 'color'], '#94a3b8']}
        fillOpacity={0.78}
        lineColor="#0b1821"
        lineOpacity={0.85}
        lineWidth={1}
        selectedId={selected}
        selectionWidth={3}
        selectionColor="#fff"
        hoverFillOpacity={1}
        hoverHtml={({ id }) => {
          const cell = cells.find((c) => c.id === id)
          return cell
            ? `<div class="rounded bg-[#0b1821] px-2 py-1 text-xs text-white">${escapeHtml(cell.title)}</div>`
            : null
        }}
        onFeatureClick={(id) => onSelect(Number(id))}
      />
      {cells.map((cell) => {
        const [lon, lat] = geometry.centres[cell.index]
        return (
          <MapMarker key={cell.id} longitude={lon} latitude={lat}>
            <MarkerContent className="pointer-events-none">
              <button
                ref={configureMarker}
                type="button"
                title={cell.title}
                {...props.controls(props, cell)}
                className={`rounded !bg-[#0b1821]/80 px-1 text-2xs font-semibold tabular-nums !text-white focus-visible:outline-2 focus-visible:outline-white ${!showLabels && selected !== cell.id ? 'opacity-0 focus:opacity-100' : 'pointer-events-auto'}`}
              >
                {cell.number}
              </button>
            </MarkerContent>
          </MapMarker>
        )
      })}
    </>
  )
}

export default function OnlineTileMap(props: OnlineTileProps) {
  const { pairs, basemap, crs, ready, onStatus } = props
  const geometry = useMemo(
    () =>
      geographicTiles(
        pairs.map((p) => p.fm),
        crs,
      ),
    [pairs, crs],
  )
  const [level, setLevel] = useState<number | null>(null)
  useEffect(() => {
    if (!geometry.bounds) onStatus('failed')
  }, [geometry, onStatus])
  if (!geometry.bounds) return null
  return (
    <>
      <div className="relative min-h-0 flex-1">
        <SurveyMap
          label="Structural tiles"
          basemap={basemap}
          bounds={geometry.bounds}
          padding={40}
          onStatus={onStatus}
          onLevel={setLevel}
        >
          <GeographicOverlay {...props} geometry={geometry} />
        </SurveyMap>
      </div>
      {basemap === 'satellite' && ready && (
        <div className="max-h-[36%] shrink-0 overflow-y-auto px-3 py-1 text-center text-slate-200">
          <ImagerySource bounds={geometry.bounds} level={level} cloud={props.cloud} />
        </div>
      )}
    </>
  )
}
