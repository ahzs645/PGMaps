import { memo, useEffect, useMemo, useState } from 'react'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { Route, Scan } from 'lucide-react'
import * as maplibregl from 'maplibre-gl'
import { pointBounds } from '@pgmaps/geo-toolkit/map/map-fit'
import { Map, MapControls, MapMarker, MapRoute, MapScaleBar, MarkerContent, useMap } from '@/components/ui/map'
import { MapFloatingButton, MapOverlay, MapPanelTitle } from '@/components/ui/map-panels'
import { MapLineLayer } from '@/components/ui/map-layers'
import { BASEMAP, route, type Frame } from './voyage'

// Convert the recording's north-up map units to the Web Mercator grid used
// to draw the local shoreline. The footage supplies no independent GPS fixes.
const origin = maplibregl.MercatorCoordinate.fromLngLat([4.275, 51.32])
const unit = 29 * origin.meterInMercatorCoordinateUnits()
function coordinates(x: number, y: number): [number, number] {
  return new maplibregl.MercatorCoordinate(origin.x + (x - 560) * unit, origin.y + (y - 310) * unit)
    .toLngLat()
    .toArray()
}
const points = route.map((p) => p.x + ',' + p.y)
const path = route.map((p) => coordinates(p.x, p.y))
// Keep the route in one source throughout playback. Each seek updates
// the travelled segment filter and the marker without retiling the line.
const segments: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
  type: 'FeatureCollection',
  features: path.slice(1).map((end, i) => ({
    type: 'Feature',
    properties: { index: i + 1 },
    geometry: { type: 'LineString', coordinates: [path[i], end] },
  })),
}
const bounds = pointBounds(path, { minSpan: 0, pad: 0 })!
const imageBounds: [[number, number], [number, number]] = [coordinates(0, 640), coordinates(1120, 0)]
const padding = { top: 23, bottom: 39, left: 30, right: 30 }

// A single georeferenced image keeps the route available offline. Reverse
// its brightness range in light mode while preserving transparent waterways.
function mapStyle(dark: boolean): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {
      scheldt: {
        type: 'image',
        url: BASEMAP,
        coordinates: [coordinates(0, 0), coordinates(1120, 0), coordinates(1120, 640), coordinates(0, 640)],
      },
    },
    layers: [
      { id: 'water', type: 'background', paint: { 'background-color': dark ? '#0b2438' : '#a7d6ed' } },
      {
        id: 'banks',
        source: 'scheldt',
        type: 'raster',
        paint: dark ? {} : { 'raster-brightness-min': 1, 'raster-brightness-max': 0.42, 'raster-hue-rotate': 180 },
      },
    ],
  }
}
const styles = { light: mapStyle(false), dark: mapStyle(true) }
const places = [
  ['Kieldrecht', 315, 425],
  ['Doel', 450, 318],
  ['Stabroek', 786, 267],
  ['Scheldt', 325, 235],
  ['Netherlands', 672, 95],
  ['Belgium', 676, 153],
  ['Kallo Lock', 427, 506],
] as const

interface RouteProps {
  frame: Frame
  seek: (time: number) => void
}

function nearest(x: number, y: number) {
  return route.reduce((best, p) => (Math.hypot(p.x - x, p.y - y) < Math.hypot(best.x - x, best.y - y) ? p : best))
}

function Arrow() {
  return (
    <>
      <circle r="20" className="fill-orange-500/30" />
      <path
        d="M0 -15 L10 11 L0 7 L-10 11Z"
        className="fill-orange-500 stroke-white"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </>
  )
}

const RouteDetails = memo(function RouteDetails({ seek }: Pick<RouteProps, 'seek'>) {
  const { map } = useMap()
  useEffect(() => {
    if (!map) return
    function jump(event: maplibregl.MapMouseEvent) {
      const mercator = maplibregl.MercatorCoordinate.fromLngLat(event.lngLat)
      const closest = nearest(560 + (mercator.x - origin.x) / unit, 310 + (mercator.y - origin.y) / unit)
      if (event.point.dist(event.target.project(coordinates(closest.x, closest.y))) < 20) seek(closest.time)
    }
    const fit = () => map.fitBounds(bounds, { padding, duration: 0 })
    map.on('click', jump)
    map.on('resize', fit)
    return () => {
      map.off('click', jump)
      map.off('resize', fit)
    }
  }, [map, seek])

  return (
    <>
      <MapRoute coordinates={path} color="#0f172a" opacity={0.95} width={5} />
      <MapRoute coordinates={path} color="#ffffff" width={2.5} dashArray={[2, 3]} opacity={1} interactive={false} />
      {places.map(([name, x, y]) => {
        const [longitude, latitude] = coordinates(x, y)
        return (
          <MapMarker className="pointer-events-none" key={name} longitude={longitude} latitude={latitude}>
            <MarkerContent className="voyage-label pointer-events-none whitespace-nowrap text-xs text-foreground">
              {name}
            </MarkerContent>
          </MapMarker>
        )
      })}
      {[path[0], path[path.length - 1]].map(([longitude, latitude]) => (
        <MapMarker className="pointer-events-none" key={latitude} longitude={longitude} latitude={latitude}>
          <MarkerContent className="pointer-events-none">
            <span className="block size-3 rounded-full border-2 border-white bg-slate-900 shadow" />
          </MarkerContent>
        </MapMarker>
      ))}
      <MapScaleBar maxWidth={74} />
      <MapFloatingButton
        position="top-left"
        className="left-2 top-12 size-8 rounded-md border bg-background shadow-sm touch:size-10"
        title="Fit full route"
        aria-label="Fit full route"
        onClick={() => map?.fitBounds(bounds, { padding, duration: 0 })}
      >
        <Scan className="size-4" />
      </MapFloatingButton>
    </>
  )
})

function ShipTrack({ frame }: Pick<RouteProps, 'frame'>) {
  const { resolvedTheme, forcedTheme } = useTheme()
  const dark = (forcedTheme ?? resolvedTheme) === 'dark'
  const index = Math.floor(frame.time * 10)
  const filter = useMemo(() => ['<=', ['get', 'index'], index], [index])
  const [longitude, latitude] = coordinates(frame.x, frame.y)
  return (
    <>
      <MapLineLayer
        data={segments}
        sourceKey="voyage-progress"
        filter={filter}
        color={dark ? '#2dd4bf' : '#0d9488'}
        opacity={1}
        width={4}
        interactive={false}
      />
      <MapMarker
        className="pointer-events-none"
        longitude={longitude}
        latitude={latitude}
        rotation={frame.heading}
        rotationAlignment="map"
        subpixelPositioning
      >
        <MarkerContent className="pointer-events-none">
          <svg className="size-10 drop-shadow" viewBox="-20 -20 40 40" role="img" aria-label="Vessel position">
            <Arrow />
          </svg>
        </MarkerContent>
      </MapMarker>
    </>
  )
}

// Keep the replay and click-to-seek usable in browsers without WebGL.
function StaticRoute({ frame, seek }: RouteProps) {
  return (
    <svg
      className="size-full bg-sky-200 dark:bg-sky-950"
      viewBox="200 36 720 560"
      role="img"
      aria-label="Scheldt River to Kallo Lock"
    >
      <image
        width="1120"
        height="640"
        href={BASEMAP}
        className="hue-rotate-180 invert dark:hue-rotate-0 dark:invert-0"
      />
      {places.map(([name, x, y]) => (
        <text key={name} x={x} y={y} textAnchor="middle" fontSize="24" className="fill-foreground">
          {name}
        </text>
      ))}
      <polyline
        points={points.join(' ')}
        className="stroke-foreground"
        strokeWidth="6"
        strokeDasharray="10 13"
        fill="none"
      />
      <polyline
        points={points.slice(0, Math.floor(frame.time * 10) + 1).join(' ')}
        className="stroke-teal-600 dark:stroke-teal-400"
        strokeWidth="9"
        fill="none"
      />
      <g transform={`translate(${frame.x} ${frame.y}) rotate(${frame.heading}) scale(2)`}>
        <Arrow />
      </g>
      <polyline
        points={points.join(' ')}
        className="cursor-pointer"
        stroke="transparent"
        strokeWidth="54"
        fill="none"
        onClick={(event) => {
          const matrix = event.currentTarget.getScreenCTM()
          if (!matrix) return
          const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
          seek(nearest(point.x, point.y).time)
        }}
      >
        <title>Jump to this part of the voyage</title>
      </polyline>
    </svg>
  )
}

export default function RouteMap({ frame, seek }: RouteProps) {
  const [webGL] = useState(() => !!document.createElement('canvas').getContext('webgl2'))
  return (
    <section className="voyage-map relative isolate overflow-hidden rounded-xl border bg-muted" aria-label="Route map">
      {webGL ? (
        <Map
          styles={styles}
          bounds={bounds}
          maxBounds={imageBounds}
          fitBoundsOptions={{ padding }}
          maxZoom={13}
          scrollZoom={false}
          attributionControl={false}
          essentials={{ statusBar: false }}
          showLoadingOverlay={false}
          controls={<MapControls position="top-right" showCompass />}
        >
          <RouteDetails seek={seek} />
          <ShipTrack frame={frame} />
        </Map>
      ) : (
        <StaticRoute frame={frame} seek={seek} />
      )}
      <MapOverlay className="pointer-events-none left-2 top-2 px-2.5 py-1.5">
        <MapPanelTitle className="flex items-center gap-1.5 text-xs">
          <Route aria-hidden="true" className="size-4 text-muted-foreground" />
          Route
        </MapPanelTitle>
      </MapOverlay>
      <div className="absolute bottom-0 right-0 rounded-tl bg-background/90 px-1.5 py-0.5 text-3xs text-foreground [&_a:hover]:underline">
        <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
          OpenFreeMap
        </a>
        {' · '}
        <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
          OpenMapTiles
        </a>
        {' · '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          © OpenStreetMap
        </a>
      </div>
    </section>
  )
}
