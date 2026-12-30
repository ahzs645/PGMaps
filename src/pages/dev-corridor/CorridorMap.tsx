import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAtom } from '@effect/atom-react'
import type { StyleSpecification } from 'maplibre-gl'
import { cssPictureColour } from '@/lib/theme/picture'
import { MapMenu } from '@/components/ui/map-essentials'
import { Map, MapMarker, MarkerContent, useMap, type MapRef } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { TERRAIN_ATTRIBUTION, TERRARIUM_TILE_URL } from '@/lib/forestry/terrain/terrain'
import { SATELLITE_TILES } from '@/components/ui/map-satellite-imagery'
import { locationAt, footprints, reading, type Condition } from './scenario'
import { ConditionCard, type Scene } from './ConditionUI'

import { PowerLine, type LineSelection } from './PowerLine'
import { spanView } from '@pgmaps/geo-toolkit/calculations/power-lines'
import { useLine } from './transmission'
import { linePinsAtom } from './state/visit'
import { runFlight, type Flight } from './camera'
import { lineSource } from './mcbride'

const relief = { source: 'relief', exaggeration: 1.15 }
const style: StyleSpecification = {
  version: 8,
  terrain: relief,
  sources: {
    // Limit DEM detail to avoid reloading terrain on every close-up.
    relief: {
      type: 'raster-dem',
      tiles: [TERRARIUM_TILE_URL],
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 11,
      attribution: TERRAIN_ATTRIBUTION,
    },
    imagery: {
      type: 'raster',
      tiles: SATELLITE_TILES,
      tileSize: 256,
      maxzoom: 18,
      attribution: `<a href="${lineSource}" target="_blank" rel="noreferrer">Province of BC · Transmission Lines</a> | Tiles © Esri — Esri, Vantor, Earthstar Geographics, and the GIS User Community`,
    },
  },
  layers: [
    { id: 'ground', type: 'background', paint: { 'background-color': '#252e2e' } },
    {
      id: 'imagery',
      source: 'imagery',
      type: 'raster',
      paint: {
        'raster-saturation': -0.34,
        'raster-contrast': 0.1,
        'raster-brightness-max': 0.83,
      },
    },
  ],
}
const styles = { light: style, dark: style }
const pgStyle: StyleSpecification = {
  ...style,
  sources: {
    ...style.sources,
    imagery: {
      ...(style.sources.imagery as import('maplibre-gl').RasterSourceSpecification),
      attribution:
        '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · LidarBC | Tiles © Esri — Esri, Vantor, Earthstar Geographics, and the GIS User Community',
    },
  },
}
const pgStyles = { light: pgStyle, dark: pgStyle }
export const layerNames = {
  line: 'Transmission line',
  vegetation: 'LiDAR canopy · 3D',
  zones: 'Alert areas',
  places: 'Place labels',
}
export type Layers = Record<keyof typeof layerNames, boolean>
interface MapProps extends LineSelection {
  flight: Flight | null
  onTower: (index: number) => void
  across: boolean
  scene: Scene
  highlight: Condition | null
  layers: Layers
  tilted: boolean
  sidebar: number
  compact: boolean
  frame: number
  openPanel: () => void
  onGesture: () => void
}

function Camera({
  scene: { active, hour },
  tower,
  across,
  tilted,
  sidebar,
  compact,
  frame,
  onGesture,
  flight,
  onTower,
}: MapProps) {
  const { map, isLoaded } = useMap()
  const { pg, center, supports, path } = useLine()
  const moving = useRef(false)
  const previousFrame = useRef<number | null>(null)
  const front = active?.decreasing ? locationAt(active, hour)[1] : null
  const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
  useEffect(() => {
    if (!map) return
    const interrupt = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) onGesture()
    }
    map.on('movestart', interrupt)
    return () => {
      map.off('movestart', interrupt)
    }
  }, [map, onGesture])

  useEffect(() => {
    if (!map || !isLoaded) return
    if (tilted !== Boolean(map.getTerrain())) map.setTerrain(tilted ? relief : null)
  }, [map, isLoaded, tilted])

  useEffect(() => {
    if (!map || !isLoaded) return
    if (flight) {
      moving.current = true
      previousFrame.current = frame
      return
    }
    // Preserve the exact camera when interrupted mid-span, including by a drag.
    const interrupted = moving.current && previousFrame.current === frame
    moving.current = false
    function fly(m: MapRef, resize = false) {
      const { clientWidth: w, clientHeight: h } = m.getContainer()
      const width = w - sidebar
      const scale = Math.min(width / 960, h / 740)
      const inspecting = tower !== null
      const span = inspecting && tower < path.length - 1 ? spanView(path, tower, across ? 0.5 : 0.13, across) : null
      const length = inspecting ? (path[tower].span ?? path[tower - 1].span ?? 400) : 400
      const zoom = pg
        ? inspecting
          ? Math.min(17.4, (across ? 15.8 : 16.8) + Math.log2((Math.max(0.42, scale) * 400) / length))
          : (active ? 14.05 : 12.36) + Math.log2(Math.max(0.32, scale))
        : inspecting
          ? Math.min(16.5, (across ? 15.35 : 16.45) + Math.log2(Math.max(0.74, scale)))
          : Math.log2(Math.max(scale, 0.32)) + (active ? 12.65 : 11.02)
      const top = inspecting
        ? Math.round(h * (across || pg ? 0.24 : compact ? 0.32 : 0.43))
        : active
          ? Math.min(236, h * 0.36)
          : Math.min(compact ? 95 : 100, h * 0.2)
      const tracking = front !== null && previousFrame.current === frame && !resize
      previousFrame.current = frame
      m.stop().flyTo({
        center: inspecting
          ? pg && span
            ? span.center
            : supports[tower]
          : active
            ? front != null
              ? [active.point[0], front]
              : active.point
            : center,
        zoom,
        pitch: tilted ? (inspecting ? (across ? 56 : 60) : active ? 48 : 46) : 0,
        bearing: tilted
          ? inspecting
            ? pg && span
              ? span.bearing + (across ? 0 : 22)
              : path[tower].bearing + (across ? 88 : 24)
            : (active?.bearing ?? (pg ? -18 : 57))
          : 0,
        padding: { top, right: sidebar, bottom: Math.min(124, h * 0.25), left: compact ? 14 : 36 },
        duration:
          reduce || resize ? 0 : tracking ? 350 : inspecting ? (m.getZoom() > 14 ? 1400 : 2800) : active ? 2100 : 1800,
        curve: 1.32,
      })
    }
    if (!interrupted) fly(map)
    const resize = () => fly(map, true)
    map.on('resize', resize)
    return () => {
      map.off('resize', resize)
    }
  }, [
    map,
    isLoaded,
    active,
    tilted,
    sidebar,
    compact,
    frame,
    reduce,
    tower,
    across,
    pg,
    center,
    supports,
    path,
    front,
    flight,
  ])
  useEffect(() => {
    if (!map || !isLoaded || !flight) return
    return runFlight(map, flight, sidebar, compact, reduce, onTower, onGesture)
  }, [map, isLoaded, flight, sidebar, compact, reduce, onTower, onGesture])
  return null
}

// MapLibre defaults every marker to a button. Only the actual controls
// inside a condition marker are interactive.
function labelMarker(node: Element | null) {
  const marker = node?.closest('.maplibregl-marker')
  if (!marker) return
  if (node?.classList.contains('cw-hit')) marker.setAttribute('role', 'group')
  else marker.setAttribute('aria-hidden', 'true')
}

// Leave the marker under the pointer while previewing. A pinned preview
// stays attached to that same marker as the camera moves.
function Preview({ sidebar, children }: { sidebar: number; children: ReactNode }) {
  const { map } = useMap()
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const card = ref.current
    const hit = card?.parentElement
    if (!map || !card || !hit) return
    const view = map.getContainer()
    const place = () => {
      const bounds = view.getBoundingClientRect()
      const marker = hit.getBoundingClientRect()
      const center = marker.x + marker.width / 2
      if (center < bounds.left || center > bounds.right - sidebar) {
        card.style.left = '50%'
        return
      }
      const half = card.offsetWidth / 2
      const right = bounds.right - sidebar
      const x = Math.max(bounds.left + half + 8, Math.min(center, right - half - 8))
      // Near the top edge, open beside the label to keep the target visible.
      let side = 'above'
      if (marker.top - bounds.top < card.offsetHeight + 10) {
        const need = card.offsetWidth + 14
        if (right - marker.right > need) side = 'right'
        else if (marker.left - bounds.left > need) side = 'left'
        else side = 'below'
      }
      card.style.left = side === 'right' ? '100%' : side === 'left' ? '0' : `calc(50% + ${x - center}px)`
      card.dataset.side = side
    }
    place()
    map.on('moveend', place)
    return () => {
      map.off('moveend', place)
    }
  }, [map, sidebar])
  return (
    <div className="cw-preview" ref={ref}>
      {children}
    </div>
  )
}

function Alerts({ scene, highlight, openPanel, layers, compact, sidebar, frame }: MapProps) {
  const { id: lineId, sites: conditions } = useLine()
  const [preview, setPreview] = useState<Condition | null>(null)
  const [pins, setPins] = useAtom(linePinsAtom(lineId))
  const [dismissed, setDismissed] = useState<{ condition: Condition; frame: number } | null>(null)
  const areas = useMemo(() => footprints(scene.hour, conditions), [scene.hour, conditions])
  const hovered = compact ? null : (preview ?? highlight)
  return (
    <>
      {layers.zones && (
        <MapFillLayer
          data={areas}
          fillColor={['get', 'color']}
          lineColor={['get', 'color']}
          lineOpacity={0.95}
          lineWidth={1.6}
          fillOpacity={0.23}
          onFeatureClick={(id) => scene.onSelect(conditions.find((c) => c.id === id) ?? null)}
        />
      )}
      {conditions.map((condition) => {
        const { id, icon: Icon, name } = condition
        const point = locationAt(condition, scene.hour)
        const { color, risk } = reading(condition, scene.hour)
        const selected = scene.active === condition
        const pinned = !compact && pins.includes(id)
        const closed = dismissed?.condition === condition && dismissed.frame === frame
        const expanded = pinned || ((selected || hovered === condition) && !closed)
        const removePin = () => setPins((old) => old.filter((key) => key !== id))
        const enter = () => {
          if (!selected) {
            setDismissed(null)
            setPreview(condition)
          }
        }
        const leave = () => setPreview(null)
        const card = (
          <ConditionCard
            scene={scene}
            condition={condition}
            pinned={pinned}
            onPin={compact ? undefined : () => (pinned ? removePin() : setPins((old) => [...old, id]))}
            openPanel={!sidebar ? openPanel : undefined}
            onClose={() => {
              removePin()
              setDismissed({ condition, frame })
              setPreview(null)
            }}
          />
        )
        return (
          <MapMarker key={id} longitude={point[0]} latitude={point[1]} anchor="bottom">
            <MarkerContent
              className={`cw-anchor ${expanded ? 'cw-expanded' : ''} ${selected ? 'cw-selected' : ''}`}
              style={{ color: cssPictureColour(color) }}
            >
              <div ref={labelMarker} className="cw-hit" onMouseEnter={enter} onMouseLeave={leave}>
                {(!selected || !expanded) && (
                  <button
                    className="cw-marker"
                    onClick={() => {
                      setDismissed(null)
                      setPreview(null)
                      scene.onSelect(condition)
                    }}
                    aria-label={`${name}, ${risk} risk, ${condition.site}`}
                  >
                    <span>
                      <Icon size={16} strokeWidth={2.3} />
                    </span>
                    <b>{name}</b>
                  </button>
                )}
                {expanded && (selected ? card : <Preview sidebar={sidebar}>{card}</Preview>)}
              </div>
              <div className="cw-leader" />
              <div className="cw-target" />
            </MarkerContent>
          </MapMarker>
        )
      })}
    </>
  )
}

export function CorridorBasemap({
  onMap,
  compact,
  children,
  maxZoom = 17,
}: {
  onMap: (map: MapRef | null) => void
  compact: boolean
  children: ReactNode
  maxZoom?: number
}) {
  const { pg, center } = useLine()
  return (
    <Map
      ref={onMap}
      center={center}
      zoom={pg ? (compact ? 11 : 12.5) : compact ? 9 : 10.8}
      pitch={33}
      bearing={41}
      canvasContextAttributes={{ antialias: true }}
      controls={null}
      showLoadingOverlay={false}
      minZoom={8}
      maxZoom={maxZoom}
      maxPitch={72}
      styles={pg ? pgStyles : styles}
    >
      <MapMenu />
      {children}
    </Map>
  )
}

export function CorridorMap({ onMap, ...props }: MapProps & { onMap: (map: MapRef | null) => void }) {
  const { places } = useLine()
  return (
    <CorridorBasemap compact={props.compact} onMap={onMap} maxZoom={18}>
      <Camera {...props} />
      {(props.layers.line || props.layers.vegetation) && (
        <PowerLine
          moving={!!props.flight}
          showLine={props.layers.line}
          vegetation={props.layers.vegetation}
          clearance={props.clearance}
          hour={props.scene.hour}
          inspect={props.inspect}
          tower={props.tower}
          tilted={props.tilted}
        />
      )}
      {props.layers.places &&
        places.map(([place, [longitude, latitude]]) => (
          <MapMarker key={place} longitude={longitude} latitude={latitude}>
            <MarkerContent className="cw-place">
              <span ref={labelMarker}>{place}</span>
            </MarkerContent>
          </MapMarker>
        ))}
      {props.tower === null && <Alerts {...props} />}
    </CorridorBasemap>
  )
}
