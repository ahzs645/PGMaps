import { useEffect, useMemo, useRef, useState } from 'react'
import { Marker } from 'maplibre-gl'
import { Map as PgMap, MapControls, MapLayersControl, useMap } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import type { BuilderLocation } from '../builder'
import { consultationCellAt, type ConsultationAreas } from '../consultationAreas'
import { loadLocalAreas } from '../spatial'
import { LocalMapBoundary } from './LocalMapBoundary'

export type Coordinate = { latitude: number; longitude: number }

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
// One hue per layer on the light and the dark basemap alike.
const LAYER_COLORS = { municipality: '#0d9488', regionalDistrict: '#6366f1', consultation: '#d97706' }

function MapInteraction({
  active,
  armed,
  onPick,
}: {
  active?: Coordinate
  armed: boolean
  onPick: (point: Coordinate) => void
}) {
  const { map } = useMap()
  useEffect(() => {
    if (!map || !active) return
    map.flyTo({ center: [active.longitude, active.latitude], zoom: Math.max(map.getZoom(), 9), duration: 0 })
  }, [map, active?.latitude, active?.longitude]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!map || !armed) return
    const handle = (event: { lngLat: { lat: number; lng: number }; originalEvent: MouseEvent }) => {
      if ((event.originalEvent.target as Element)?.closest('button, .maplibregl-marker')) return
      onPick({ latitude: event.lngLat.lat, longitude: event.lngLat.lng })
    }
    map.on('click', handle)
    const canvas = map.getCanvas()
    canvas.style.cursor = 'crosshair'
    return () => {
      map.off('click', handle)
      canvas.style.cursor = ''
    }
  }, [map, armed, onPick])
  return null
}

/** A native button avoids nested interactive controls inside MapLibre's marker wrapper. */
function LocationMarker({
  coordinate,
  label,
  text,
  selected,
  onSelect,
}: {
  coordinate: Coordinate
  label: string
  text: string
  selected?: boolean
  onSelect?: () => void
}) {
  const { map } = useMap()
  const action = useRef(onSelect)
  action.current = onSelect
  const markerRef = useRef<Marker | null>(null)
  const interactive = Boolean(onSelect)
  useEffect(() => {
    if (!map) return
    const element = document.createElement(interactive ? 'button' : 'span')
    if (element instanceof HTMLButtonElement) element.type = 'button'
    else element.setAttribute('role', 'img')
    element.setAttribute('aria-label', label)
    element.textContent = text
    element.className =
      'fixed-palette flex size-9 items-center justify-center rounded-full border-2 border-white text-sm font-semibold text-white shadow'
    const click = (event: Event) => {
      event.stopPropagation()
      action.current?.()
    }
    element.addEventListener('click', click)
    const marker = new Marker({ element, anchor: 'center' })
      .setLngLat([coordinate.longitude, coordinate.latitude])
      .addTo(map)
    markerRef.current = marker
    return () => {
      element.removeEventListener('click', click)
      marker.remove()
      markerRef.current = null
    }
    // Coordinate and color changes update the existing native marker below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, interactive, label, text])
  useEffect(() => {
    const marker = markerRef.current
    if (!marker) return
    marker.setLngLat([coordinate.longitude, coordinate.latitude])
    if (interactive) marker.getElement().setAttribute('aria-pressed', String(Boolean(selected)))
    marker.getElement().style.backgroundColor = !interactive ? '#b45309' : selected ? '#be123c' : '#0f766e'
  }, [map, coordinate.latitude, coordinate.longitude, selected, interactive, label, text])
  return null
}

/** The active location's legal areas, once its lookup has read them. No boundary is fetched before that. */
function useActiveAreas(active: BuilderLocation | undefined) {
  const [shapes, setShapes] = useState({ key: '', municipality: EMPTY, regionalDistrict: EMPTY })
  const areas = active?.areas
  const key = JSON.stringify(areas ?? null)
  useEffect(() => {
    if (!areas) return
    let current = true
    loadLocalAreas()
      .then(({ municipalities, regionalDistricts }) => {
        if (!current) return
        const named = (all: GeoJSON.FeatureCollection, name: string | null) => ({
          ...EMPTY,
          features: all.features.filter((feature) => name && feature.properties?.ADMIN_AREA_NAME === name),
        })
        setShapes({
          key,
          municipality: named(municipalities, areas.municipality),
          regionalDistrict: named(regionalDistricts, areas.regionalDistrict),
        })
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  // While a new location is checked the last outline stays; it goes only when there is no location.
  return active ? shapes : { key: '', municipality: EMPTY, regionalDistrict: EMPTY }
}

export function LocationMap({
  locations,
  activeId,
  onSelect,
  armed,
  pending,
  onPick,
  consultation,
}: {
  locations: BuilderLocation[]
  activeId: string | null
  onSelect: (id: string) => void
  armed: boolean
  pending: Coordinate | null
  onPick: (point: Coordinate) => void
  consultation: ConsultationAreas | null
}) {
  const active = locations.find((item) => item.id === activeId)
  const shapes = useActiveAreas(active)
  const cell = useMemo((): GeoJSON.FeatureCollection => {
    const found =
      consultation && active && consultationCellAt(consultation, active.result.latitude, active.result.longitude)
    return found
      ? { ...EMPTY, features: [{ type: 'Feature', properties: { id: 'cell' }, geometry: found.geometry }] }
      : EMPTY
  }, [consultation, active])
  const [shown, setShown] = useState({ municipality: true, regionalDistrict: true, consultation: false })
  const overlay = (id: keyof typeof shown, label: string, description: string, disabled = false) => ({
    id,
    label,
    description,
    disabled,
    checked: shown[id] && !disabled,
    onCheckedChange: (checked: boolean) => setShown((value) => ({ ...value, [id]: checked })),
  })
  return (
    <LocalMapBoundary>
      <PgMap
        className="h-full"
        center={[-124.5, 54.5]}
        zoom={4}
        showStyleLoadingOverlay={false}
        controls={
          <MapControls position="top-right" showZoom showFullscreen>
            <MapLayersControl
              overlaysTitle="At the selected location"
              overlays={[
                overlay('municipality', 'Municipal limits', active?.areas?.municipality ?? 'None here'),
                overlay('regionalDistrict', 'Regional district limits', active?.areas?.regionalDistrict ?? 'None here'),
                overlay(
                  'consultation',
                  'Consultation square',
                  consultation ? 'From your file' : 'Add a file under How this was checked',
                  !consultation,
                ),
              ]}
            />
          </MapControls>
        }
      >
        {/* Outlines only: a filled city beside a Nation's name reads as that Nation's territory. */}
        <MapFillLayer
          data={shapes.regionalDistrict}
          idProperty="ADMIN_AREA_NAME"
          fillColor={LAYER_COLORS.regionalDistrict}
          fillOpacity={0}
          lineColor={LAYER_COLORS.regionalDistrict}
          lineWidth={1.5}
          lineOpacity={0.7}
          visible={shown.regionalDistrict}
        />
        <MapFillLayer
          data={shapes.municipality}
          idProperty="ADMIN_AREA_NAME"
          fillColor={LAYER_COLORS.municipality}
          fillOpacity={0}
          lineColor={LAYER_COLORS.municipality}
          lineWidth={2}
          lineOpacity={0.9}
          visible={shown.municipality}
        />
        <MapFillLayer
          data={cell}
          fillColor={LAYER_COLORS.consultation}
          fillOpacity={0.08}
          lineColor={LAYER_COLORS.consultation}
          lineWidth={2}
          lineOpacity={0.9}
          visible={shown.consultation}
        />
        <MapInteraction active={active?.result} armed={armed} onPick={onPick} />
        {locations.map((location, index) => (
          <LocationMarker
            key={location.id}
            coordinate={location.result}
            label={`Focus point ${index + 1}`}
            text={String(index + 1)}
            selected={activeId === location.id}
            onSelect={() => onSelect(location.id)}
          />
        ))}
        {pending && <LocationMarker coordinate={pending} label="Proposed location" text="?" />}
      </PgMap>
    </LocalMapBoundary>
  )
}
