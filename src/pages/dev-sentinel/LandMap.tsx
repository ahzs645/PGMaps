import { useEffect, useMemo, useState } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { Crosshair, Flame, Layers, LocateFixed, MapPin, Trees } from 'lucide-react'
import {
  MapFillLayer,
  MapCanvasLayer,
  MapImageLayer,
  type MapQuadCoordinates,
} from '@pgmaps/geo-toolkit/map/map-layers'
import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { Map, MapControls, MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { MapLegend, MapSwatch, MapOverlay } from '@/components/ui/map-panels'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { SatelliteImagery } from '@/components/ui/map-satellite-imagery'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import type { StyleSpecification } from 'maplibre-gl'
import type { Point, Examples } from './examples'
import { summarize } from './analysis'
import { bareScale, greenScale, greenLegend, observation } from './display'
import { CoverKey } from './Evidence'
import { decodeCanlad, extent, paintCanlad, sampleCanlad, typeColors, yearScale } from './canlad'
import canladUrl from './canlad.png'
import forestBase from './forest-20210627.webp'
import trueColour from './delta-20240718.webp'

export type Mode = 'fields' | 'forest' | 'point'
interface Props {
  examples: Examples
  mode: Mode
  point: Point
  select: (id: string) => void
  selected: string
  pick: (p: Point) => void
  probe?: Point
  setProbe: (value: Point | undefined) => void
  period: number[]
  month: string | null
}

const aerial: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'land-background', type: 'background', paint: { 'background-color': '#e8eeeb' } }],
}
const styles = { light: aerial, dark: aerial }
export const deltaQuad: MapQuadCoordinates = [
  [-123.1079512, 49.1000179],
  [-122.9676694, 49.1000638],
  [-122.9677291, 49.0079496],
  [-123.1077519, 49.0079038],
]
export const forestQuad: MapQuadCoordinates = [
  [-122.3800818, 53.6863123],
  [-122.2250405, 53.6854095],
  [-122.2284015, 53.5013412],
  [-122.3827704, 53.5022379],
]

const range = (colors: readonly string[]) => (
  <div className="my-1.5 flex h-2.5 overflow-hidden rounded-sm">
    {colors.map((c) => (
      <div className="flex-1" key={c} style={{ background: c }} />
    ))}
  </div>
)

function FieldOverlay({
  examples: { fields },
  month,
  period,
  selected,
  select,
  visible,
}: Props & { visible: boolean }) {
  const [bare, setBare] = useState(false)
  const data = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: fields.map((field) => {
        const summary = summarize(field.samples, period)
        const enough = summary.usable >= 6 * period.length
        const value = !enough ? null : bare ? Math.round(summary.days.bare / period.length) : summary.greenShare
        const obs = observation(
          field.samples.find((s) => s.date.startsWith(month ?? '!')),
          false,
        )
        const color = month ? obs.color : (bare ? bareScale : greenScale).colorForValue(value)
        const score =
          value === null
            ? 'Too few observations'
            : bare
              ? '≈ ' + value + ' d possibly bare'
              : Math.round(value) + '% green'
        const detail = month ? obs.label : score + ' · ' + summary.usable + '/' + 12 * period.length + ' months'
        return {
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [field.ring] },
          properties: { id: field.id, detail, color },
        }
      }),
    }),
    [fields, period, month, bare],
  )
  return (
    <>
      <MapFillLayer
        data={data}
        fillColor={['get', 'color']}
        fillOpacity={0.73}
        lineColor="#142b28"
        lineOpacity={0.9}
        lineWidth={1}
        layerOrder={2}
        visible={visible}
        selectedId={selected}
        selectionColor="#ffffff"
        selectionWidth={3}
        hoverFillOpacity={0.92}
        onFeatureClick={select}
        hoverHtml={(p) => mapTooltipHtml({ title: 'Sample ' + p.id + ' · ' + p.detail })}
      />
      <MapLegend
        position="bottom-left"
        collapsible
        defaultCollapsed={window.innerWidth < 768}
        className="w-64 rounded-xl bg-background/95 p-2.5 shadow-md"
        title={
          visible
            ? month
              ? 'Grid signal · ' + month
              : 'Grid cover · ' + (period.length === 1 ? period[0] : '2021–2025')
            : 'Reference image'
        }
      >
        {visible &&
          (month ? (
            <CoverKey />
          ) : (
            <>
              <StyledSelect
                aria-label="Grid colours"
                className="w-full rounded border bg-background px-1 py-1 text-xs"
                value={bare ? 'bare' : 'green'}
                onChange={(e) => setBare(e.target.value === 'bare')}
              >
                <option value="green">{greenLegend.title}</option>
                <option value="bare">Possibly bare days per year</option>
              </StyledSelect>
              {range(bare ? bareScale.colors : greenLegend.colors)}
              {bare ? (
                <div className="grid grid-cols-6 text-center text-[10px]">
                  {[0, ...bareScale.breaks].map((d) => (
                    <span key={d}>{d}+</span>
                  ))}
                </div>
              ) : (
                <div className="flex justify-between text-[11px]">
                  <span>0%</span>
                  <span>50%</span>
                  <span>100%</span>
                </div>
              )}
              <div className="flex items-center gap-1.5 text-[11px]">
                <MapSwatch color={greenLegend.missing.color} />
                {greenLegend.missing.label} · under 6 per year on average
              </div>
              {bare && <p className="text-[11px]">Gaps can hide bare days.</p>}
            </>
          ))}
        <p className="pt-1 text-[10px] text-muted-foreground">Base · Copernicus Sentinel-2, 18 Jul 2024</p>
      </MapLegend>
    </>
  )
}

function ForestOverlay({
  examples: { forests, outlines },
  point,
  select,
  selected,
  visible,
  probe,
  setProbe,
}: Props & { visible: boolean }) {
  const { map } = useMap()
  const [byYear, setByYear] = useState(false)
  const [grid, setGrid] = useState<ReturnType<typeof decodeCanlad>>()
  const [error, setError] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetch(canladUrl, { signal: controller.signal })
      .then((r) => r.arrayBuffer())
      .then((bytes) => setGrid(decodeCanlad(bytes)))
      .catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (!map) return
    function click({ lngLat }: MapMouseEvent) {
      setProbe([+lngLat.lng.toFixed(6), +lngLat.lat.toFixed(6)])
    }
    map.on('click', click)
    return () => {
      map.off('click', click)
    }
  }, [map, setProbe])

  const canvas = useMemo(() => (grid ? paintCanlad(grid, byYear) : null), [grid, byYear])
  const value = grid && sampleCanlad(grid, probe ?? point)
  const age = value && new Date().getUTCFullYear() - value.year
  const border = ['case', ['==', ['get', 'id'], 'fire'], '#ff6648', '#ffe9a7']
  return (
    <>
      <MapCanvasLayer
        coordinates={extent}
        canvas={canvas}
        visible={visible}
        opacity={0.8}
        resampling="nearest"
        layerOrder={1}
      />
      <MapFillLayer
        data={outlines}
        layerOrder={2}
        fillOpacity={0.08}
        fillColor={border}
        lineWidth={2}
        lineColor={border}
        lineOpacity={1}
        visible={visible}
      />
      {forests.map((site) => {
        const Icon = site.id === 'harvest' ? Trees : site.id === 'fire' ? Flame : Layers
        return (
          <MapMarker
            key={site.id}
            longitude={site.point[0]}
            latitude={site.point[1]}
            onClick={() => {
              setProbe(undefined)
              select(site.id)
            }}
          >
            <MarkerContent>
              <button
                aria-label={site.name}
                title={site.name}
                aria-pressed={site.id === selected}
                className="rounded-full border-2 border-white bg-slate-800 p-1.5 text-white shadow-lg aria-pressed:bg-emerald-700 aria-pressed:ring-2 aria-pressed:ring-slate-900"
              >
                <Icon className="size-4" />
              </button>
            </MarkerContent>
          </MapMarker>
        )
      })}
      {probe && (
        <MapMarker longitude={probe[0]} latitude={probe[1]}>
          <MarkerContent>
            <Crosshair className="size-6 text-white drop-shadow-md" />
          </MarkerContent>
        </MapMarker>
      )}
      <MapOverlay position="bottom-right" className="bottom-16 max-w-[13rem] rounded-lg p-2 text-xs shadow md:bottom-5">
        <div role="status" className="font-medium">
          {error
            ? 'Raster unavailable'
            : !grid
              ? 'Reading cells…'
              : value === undefined
                ? 'Outside local coverage'
                : value === null
                  ? 'No CanLaD event at this cell'
                  : value.combined
                    ? 'Defoliation ' + value.year + ' · cut ' + (value.harvestYear ?? 'year unknown')
                    : value.label + ' · ' + value.year}
        </div>
        {value && (
          <div className="text-[11px]">
            Start · {age} calendar {age === 1 ? 'year' : 'years'} ago
          </div>
        )}
        <div className="text-[11px] text-muted-foreground">{probe ? 'Selected cell · ' : 'Click a cell · '}30 m</div>
      </MapOverlay>
      <MapLegend
        position="bottom-left"
        className="w-60 rounded-xl bg-background/95 p-2.5 text-xs"
        collapsible
        defaultCollapsed={window.innerWidth < 768}
        title="CanLaD · 1985–2025"
      >
        {visible && (
          <>
            <StyledSelect
              aria-label="CanLaD colour"
              className="w-full rounded border bg-background px-1 py-1 text-xs"
              value={byYear ? 'year' : 'type'}
              onChange={(e) => setByYear(e.target.value === 'year')}
            >
              <option value="type">Latest disturbance</option>
              <option value="year">Start year of latest disturbance</option>
            </StyledSelect>
            {byYear ? (
              <>
                {range(yearScale.colors)}
                <div className="flex justify-between text-[11px]">
                  <span>1985</span>
                  <span>2005</span>
                  <span>2025</span>
                </div>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-1 py-1 text-[11px]">
                {['Wildfire', 'Harvest¹', 'Other', 'Water', 'Defoliation'].map((name, i) => (
                  <span key={name} className="flex items-center gap-1">
                    <MapSwatch color={typeColors[i === 4 ? 6 : i + 1]} />
                    {name}
                  </span>
                ))}
                <span>¹ incl. clearing</span>
              </div>
            )}
            <p className="text-[11px]">
              Outlines · <span className="font-medium text-orange-700 dark:text-orange-300">fire</span> / managed
              opening
            </p>
          </>
        )}
        <p className="pt-1 text-[10px] text-muted-foreground">False colour · Sentinel-2, 27 Jun 2021</p>
      </MapLegend>
    </>
  )
}

function LayersAndControls(props: Props) {
  const { map } = useMap()
  const {
    point,
    mode,
    pick,
    examples: { fieldBounds },
  } = props
  const [visible, setVisible] = useState(true)
  const [tileWarning, setTileWarning] = useState(false)
  function reset() {
    if (!map) return
    if (mode === 'point') map.jumpTo({ center: point, zoom: 14 })
    else if (mode === 'forest') map.jumpTo({ center: point, zoom: 12.8 })
    else fitMapToPoints(map, fieldBounds, { minSpan: 0, pad: 0.01, duration: 0, maxZoom: 15, padding: 42 })
  }
  const focus = mode === 'fields' ? null : point
  useEffect(() => {
    if (!map) return
    if (!focus) fitMapToPoints(map, fieldBounds, { minSpan: 0, pad: 0.01, duration: 0, maxZoom: 15, padding: 42 })
    else if (mode === 'forest') map.jumpTo({ center: focus, zoom: 12.8 })
    else map.jumpTo({ center: focus, zoom: Math.max(map.getZoom(), 13) })
  }, [map, mode, focus, fieldBounds])
  useEffect(() => {
    if (!map || mode !== 'point') return
    const act = ({ lngLat }: MapMouseEvent) => pick([+lngLat.wrap().lng.toFixed(6), +lngLat.lat.toFixed(6)])
    const onError = () => setTileWarning(true)
    map.on('click', act)
    map.on('error', onError)
    return () => {
      map.off('click', act)
      map.off('error', onError)
    }
  }, [map, mode, pick])
  const place =
    mode === 'fields' ? 'Delta, B.C.' : mode === 'forest' ? 'Prince George area, B.C.' : 'Click to move the pin'
  return (
    <>
      {mode === 'fields' ? (
        <FieldOverlay {...props} visible={visible} />
      ) : mode === 'forest' ? (
        <ForestOverlay {...props} visible={visible} />
      ) : (
        <MapMarker longitude={point[0]} latitude={point[1]} anchor="bottom">
          <MarkerContent>
            <MapPin className="size-9 fill-emerald-700 text-white drop-shadow-lg" />
          </MarkerContent>
        </MapMarker>
      )}
      {tileWarning && (
        <MapOverlay position="bottom-left" className="bottom-5 max-w-64 rounded-lg p-2 text-xs">
          Some basemap tiles failed to load. Saved Sentinel-2 imagery covers only the two example areas.
        </MapOverlay>
      )}
      <MapOverlay className="flex items-center gap-1 rounded-xl bg-background/95 px-2 py-1 shadow-md">
        <MapPin className="ml-1 size-4" />
        <span className="mr-1 text-xs font-semibold">{place}</span>
        <Button aria-label="Reset map view" title="Reset map view" size="icon" variant="ghost" onClick={reset}>
          <LocateFixed />
        </Button>
        {mode !== 'point' && (
          <Button
            aria-label="Show map overlay"
            title="Show map overlay"
            aria-pressed={visible}
            size="icon"
            variant={visible ? 'secondary' : 'ghost'}
            onClick={() => setVisible((v) => !v)}
          >
            <Layers />
          </Button>
        )}
      </MapOverlay>
    </>
  )
}

export function LandMap(props: Props) {
  return (
    <Map
      styles={styles}
      center={props.point}
      zoom={13}
      renderWorldCopies={false}
      controls={<MapControls position="top-right" className="!top-3" />}
    >
      {props.mode === 'point' && <SatelliteImagery visible />}
      <MapImageLayer url={trueColour} coordinates={deltaQuad} opacity={1} layerOrder={-2} />
      <MapImageLayer url={forestBase} coordinates={forestQuad} opacity={1} layerOrder={-1} />
      <LayersAndControls key={props.mode} {...props} />
    </Map>
  )
}
