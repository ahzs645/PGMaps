import { useEffect, useMemo, useState } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { Crosshair, Search } from 'lucide-react'
import { Map, MapMarker, MarkerContent, MapScaleBar, MapControls, MapRoute, useMap } from '@/components/ui/map'
import { basemapStyles } from '@/components/ui/map-satellite-imagery'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { StyledSelect } from '@/components/ui/styled-select'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { Hint } from './Fields'
import { boundary, geographic, inCity, siteFor } from './site'
import { distanceText, RADIUS_LIMIT, type Site } from './model'
import type { Diagram } from './useDiagram'

type Point = Pick<Site, 'lat' | 'lng'>
const fallback = basemapStyles('none')
function Pin({ site, place }: { site: Site; place: (at: Point) => void }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    const canvas = map.getCanvas()
    const previous = canvas.style.cursor
    canvas.style.cursor = 'crosshair'
    function pick(event: MapMouseEvent) {
      if (event.defaultPrevented || (event.originalEvent.target as Element)?.closest('.maplibregl-marker')) return
      place(event.lngLat)
    }
    map.on('click', pick)
    return () => {
      map.off('click', pick)
      canvas.style.cursor = previous
    }
  }, [map, isLoaded, place])
  return (
    <MapMarker longitude={site.lng} latitude={site.lat} draggable onDragEnd={place}>
      <MarkerContent>
        <Button
          aria-label="Move site centre"
          title="Drag, or use the arrow keys to move 25 metres"
          size="icon-sm"
          className="rounded-full border-2 border-background shadow-md"
          onKeyDown={(e) => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
            e.preventDefault()
            e.stopPropagation()
            const step = e.shiftKey ? 100 : 25
            const [lng, lat] = geographic(site, [
              e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
              e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0,
            ])
            place({ lng, lat })
          }}
        >
          <Crosshair />
        </Button>
      </MarkerContent>
    </MapMarker>
  )
}
export default function ChooseMap({ d }: { d: Diagram }) {
  const { p } = d
  const [point, choose] = useState<Point>(() => ({ lng: p.site.lng, lat: Math.min(84.9, Math.max(-84.9, p.site.lat)) }))
  const [source, change] = useState<'auto' | 'world' | 'blank'>(p.site.source === 'world' ? 'world' : 'auto')
  const [name, rename] = useState(p.site.name)
  const [radius, setRadius] = useState(p.radius)
  const [warning, warn] = useState('')
  const [centre, setCentre] = useState(point)
  const [initial] = useState(() => ({
    center: [point.lng, point.lat] as [number, number],
    zoom: Math.log2((40075016.7 * Math.cos((point.lat * Math.PI) / 180) * 125) / (512 * Math.max(radius, 100))),
  }))
  const site = useMemo(
    () => siteFor(name, point.lng, point.lat, source === 'auto' ? undefined : source),
    [point, name, source],
  )
  const route = useMemo(
    () => boundary(radius, p.style.footprint).map((at) => geographic(site, at)),
    [radius, site, p.style.footprint],
  )
  function place({ lng, lat }: Point) {
    if (name === p.site.name) rename('Custom site')
    choose({ lng: ((((lng + 180) % 360) + 360) % 360) - 180, lat: Math.max(-84.99, Math.min(lat, 84.99)) })
  }
  const disabled = site.source !== 'blank' && route.some(([lng, lat]) => Math.abs(lng) > 180 || Math.abs(lat) > 85)
  return (
    <DialogShell
      title="Choose on map"
      size="lg"
      subtitle="Click the map or drag the pin. The outline shows the area that will be loaded."
      onClose={() => d.dialog(null)}
      footer={
        <div className="sd-buttons">
          <Button size="sm" variant="ghost" onClick={() => d.dialog('location')}>
            <Search /> Search
          </Button>
          <Button size="sm" variant="outline" onClick={() => place(centre)}>
            Use map centre
          </Button>
          <Button size="sm" disabled={disabled} onClick={() => d.site(site, radius)}>
            Use this site
          </Button>
        </div>
      }
    >
      <div className="sd-dialog">
        <div className="sd-picker-map">
          <Map
            {...initial}
            maxPitch={0}
            renderWorldCopies={false}
            controls={
              <MapControls
                showCompass
                showLocate={!!navigator.geolocation}
                onLocate={({ longitude: lng, latitude: lat }) => {
                  if (Math.abs(lat) > 84.99) {
                    warn('This position is outside the map. Enter its coordinates in Search for a blank study.')
                    return
                  }
                  place({ lng, lat })
                }}
              />
            }
            fallbackStyles={fallback}
            onStyleFallback={() => warn('Street tiles are unavailable. You can still enter coordinates in Search.')}
            onCreateError={() => warn('The map requires WebGL. Search accepts latitude and longitude.')}
            onMoveEnd={({ center }) => setCentre({ lng: center[0], lat: center[1] })}
          >
            <MapRoute coordinates={route} interactive={false} />
            <Pin site={site} place={place} />
            <MapScaleBar position="bottom-left" />
          </Map>
        </div>
        {warning && <Hint>{warning}</Hint>}
        <div className="sd-pair">
          <input
            className={FORM_INPUT_CLASS}
            value={name}
            maxLength={100}
            placeholder="Site name"
            aria-label="Site name"
            onChange={(e) => rename(e.target.value)}
          />
          <StyledSelect aria-label="Surroundings" value={source} onValueChange={(v) => change(v as typeof source)}>
            <option value="auto">{inCity(point) ? 'Prince George inventory' : 'OpenStreetMap'}</option>
            {(inCity(point) || source === 'world') && <option value="world">Always use OpenStreetMap</option>}
            <option value="blank">Blank study</option>
          </StyledSelect>
        </div>
        <NumericRangeField
          label="Study radius"
          min={25}
          max={RADIUS_LIMIT}
          step={25}
          value={radius}
          display={distanceText(radius, p.units)}
          onChange={setRadius}
        />
        <Hint>
          {site.lat.toFixed(5)}°, {site.lng.toFixed(5)}° · {site.zone}. A new location keeps objects at their local
          positions and resets site edits, views and weather.
        </Hint>
        {disabled && (
          <span role="alert">This site crosses a map limit. Choose a blank study or reduce the radius.</span>
        )}
      </div>
    </DialogShell>
  )
}
