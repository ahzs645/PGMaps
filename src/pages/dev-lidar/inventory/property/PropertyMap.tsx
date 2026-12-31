import { MapPaneLegend, type MapKeyData } from '@/components/ui/map-key'
import { SurfaceStack } from './SurfaceStack'
import { useMemo, useState } from 'react'
import type { Feature } from 'geojson'
import { CarriedWithMap } from '@/components/ui/map-carried'
import { propertyGrids } from '../../carried'
import { MapSketchDraft, type MapSketchController } from '@/components/ui/map-sketch'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { CheckboxField } from '@/components/ui/form-field'
import { drainageNetwork, flowClasses, pathSample } from './drainage'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { fmt } from './Results'
import type { Basemap } from '../../basemaps'
import type { LidarPane } from '../../LidarMap'
import { ComparisonMap, createComparisonLink } from '../../comparisons/ComparisonMap'
import { bounds, lonLat, type Surface, type Shape, type XY } from './grid'
import type { Inventory } from './inventory'
import { collection, geo } from './reports'
import type { Search } from './recovery'
import { panels, themes, pixelsFor, reviewColour, surfaceClasses } from './themes'
import { pixel, type Terrain } from './terrain'
import { ReviewPopup, type ReviewPoint } from './ReviewPopup'

function image(s: Surface, t: Terrain, mode: string, basin?: Uint8Array) {
  const canvas = document.createElement('canvas')
  canvas.width = s.width
  canvas.height = s.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.putImageData(new ImageData(pixelsFor(s, t, mode, basin), s.width, s.height), 0, 0)
  const { x, y, width: w, height: h } = s
  return {
    url: canvas.toDataURL(),
    coordinates: [
      albersToLngLat(x, y),
      albersToLngLat(x + w, y),
      albersToLngLat(x + w, y - h),
      albersToLngLat(x, y - h),
    ],
  }
}
interface Props {
  onMapLegends: boolean
  smallerPaths: boolean
  setSmallerPaths: (show: boolean) => void
  method: Search
  basemap: Basemap
  shape: Shape
  data: Inventory | null
  mode: string
  group: string
  terrain: Terrain
  selected: string
  pick: (id: string) => void
  outlines: boolean
  tilt: boolean
  fit: number
  sketch: MapSketchController
  finish: () => void
  click?: (p: XY) => void
  basin?: Uint8Array
  path: XY[]
  locator: boolean
  openSurface: (mode: string) => void
}
function Pane({
  onMapLegends,
  pane,
  smallerPaths,
  basemap,
  data,
  mode,
  method,
  group,
  terrain,
  selected,
  pick,
  outlines,
  tilt,
  fit,
  sketch,
  finish,
  click,
  basin,
  path,
  shape,
  locator,
  frame,
  liveCamera,
  popup,
  probe,
}: Props & {
  pane: LidarPane
  frame: ReturnType<typeof bounds>
  liveCamera: ReturnType<typeof createComparisonLink>
  popup?: ReviewPoint
  probe?: XY
}) {
  const theme = themes[mode]
  const raster = theme.raster
  const minimum = flowClasses[smallerPaths ? 0 : 1].min
  const network = useMemo(
    () => (data && terrain && raster === 'flow' ? drainageNetwork(data.s, terrain, minimum) : null),
    [data, terrain, raster, minimum],
  )
  const mask = raster === 'flow' ? basin : undefined
  const layer = useMemo(
    () => (data && raster ? image(data.s, terrain, raster, mask) : undefined),
    [data, raster, terrain, mask],
  )
  const drawing = sketch.state.mode === 'drawing'
  const features = useMemo(() => {
    const list: Feature[] = []
    if (!data) return collection(list)
    if (theme.tree)
      for (const cell of data.cells)
        for (const tree of cell.trees) {
          list.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: albersToLngLat(...tree.xy) },
            properties: {
              id: tree.key,
              colour: theme.tree(tree),
              selected: selected === tree.key,
              ...(theme.radius ? { massRadius: theme.radius(tree) } : {}),
            },
          })
          if (mode === 'crowns' || selected === tree.key)
            list.push({
              type: 'Feature',
              geometry: { type: 'MultiLineString', coordinates: lonLat([tree.outline])[0] },
              properties: { id: tree.key, colour: selected === tree.key ? '#f43f5e' : '#27372d' },
            })
        }
    if (theme.review)
      for (const p of data.review[method] ?? [])
        list.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: albersToLngLat(...p.xy) },
          properties: {
            id: p.key,
            selected: selected === p.key,
            colour: reviewColour(p.evidence === 'Lower layer'),
            massRadius: 5.8,
          },
        })
    if (theme.cell)
      for (const c of data.cells)
        list.push(
          geo(c.shape, {
            id: c.id,
            colour: theme.cell(c),
            selected:
              selected === c.id || (!!selected && selected === c.stand) || c.trees.some((t) => t.key === selected),
          }),
        )
    else if (mode === 'stands')
      for (const g of data.stands) list.push(geo(g.shape, { id: g.id, colour: '#0d9488', selected: selected === g.id }))
    return collection(list)
  }, [data, method, mode, selected, theme])
  const references = useMemo(() => {
    const list: Feature[] = [geo(shape, { id: 'Property', colour: '#ed4264' })]
    if (data && mode === 'vri')
      for (const v of data.s.stands) list.push(geo(v.polygons, { id: v.id, colour: '#823dab' }))
    else if (data && (mode === 'stands' || (outlines && theme.cell)))
      for (const g of data.stands) list.push(geo(g.shape, { id: g.id }))
    if (path.length)
      list.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: path },
        properties: { colour: '#e11d48' },
      })
    return collection(list)
  }, [data, mode, outlines, path, shape, theme])
  const centre = useMemo((): XY => [(frame[0] + frame[2]) / 2, (frame[1] + frame[3]) / 2], [frame])
  return (
    <div className="relative min-h-0 min-w-0">
      <ComparisonMap
        pane={pane}
        label={data ? theme.title : 'Property boundary'}
        centre={centre}
        bounds={frame}
        focusKey={String(fit)}
        view={tilt ? '3d' : 'top'}
        basemap={data && (mode === 'imagery' || mode === 'photos') ? 'satellite' : basemap}
        liveCamera={group === 'single' ? undefined : liveCamera}
        features={features}
        references={references}
        image={layer}
        overlayOpacity={mode === 'stands' ? 0 : mode === 'carbonOverlay' ? 0.58 : 0.78}
        onMapClick={
          drawing
            ? undefined
            : network && data && terrain && !locator && click
              ? (point, map) => click(pathSample(data.s, terrain, minimum, point, (p) => map.project(p)))
              : click
        }
        drawing={drawing || locator}
        onFeaturePick={pick}
      >
        <CarriedWithMap
          give={() => ({
            names: { 'comparison-image': theme.title },
            grids: data ? propertyGrids(data.s, terrain, raster, 'comparison-image', surfaceClasses()) : [],
          })}
        />
        {data && onMapLegends && !drawing && theme.legend.length > 0 && (
          <MapPaneLegend key={mode} legend={propertyLegend(mode, smallerPaths)} />
        )}
        {network && (
          <>
            <MapLineLayer
              sourceKey="forsite-drainage"
              data={network.lines}
              sourceTolerance={0}
              interactive={false}
              color="#ffffff"
              width={['+', ['get', 'width'], 1.6]}
              opacity={0.9}
            />
            <MapLineLayer
              sourceKey="forsite-drainage"
              data={network.lines}
              sourceTolerance={0}
              interactive={false}
              color={['get', 'colour']}
              width={['get', 'width']}
              opacity={1}
            />
            <MapCircleLayer
              sourceKey="forsite-drainage"
              data={network.points}
              color={['get', 'colour']}
              radius={['*', ['get', 'width'], 0.6]}
              strokeWidth={0.8}
              opacity={1}
            />
          </>
        )}
        {popup && !drawing && !locator && <ReviewPopup key={popup.point.key} {...popup} clear={() => pick('')} />}
        {probe && (
          <MapMarker className="pointer-events-none" longitude={probe[0]} latitude={probe[1]}>
            <MarkerContent>
              <span
                aria-hidden
                className="pointer-events-none block size-3 rounded-full border-2 border-white bg-rose-600 ring-1 ring-black"
              />
            </MarkerContent>
          </MapMarker>
        )}
        {drawing && (
          <MapSketchDraft
            shape={sketch.state.shape}
            points={sketch.state.points}
            onAdd={sketch.add}
            onFinish={finish}
            onRemoveLast={sketch.undo}
            color="#e11d48"
          />
        )}
      </ComparisonMap>
      {data && (
        <span
          data-pane-title
          className="pointer-events-none absolute top-2 left-2 max-w-[calc(100%-4.25rem)] rounded bg-background/95 px-2 py-1 text-xs font-medium leading-tight text-balance shadow"
        >
          {network ? `D8 drainage · ≥ ${minimum} m²` : theme.title}
        </span>
      )}
    </div>
  )
}
export function PropertyMap(props: Props) {
  const [liveCamera] = useState(createComparisonLink)
  const [pickedPane, setPickedPane] = useState('review')
  const [sample, inspect] = useState<XY>()
  const frame = useMemo(() => bounds(lonLat(props.shape)), [props.shape])
  const { data, selected, method, mode, group } = props
  const comparing = group === 'beforeAfter'
  const popup = useMemo(() => {
    if (!data || !selected || !(comparing || (group === 'single' && (themes[mode].review || mode === 'original'))))
      return
    const dots = data.review[method] ?? []
    const candidate = dots.find((p) => p.key === selected)
    const cell = candidate
      ? data.cells.find((c) => c.id === candidate.cell)
      : data.cells.find((c) => c.trees.some((t) => t.key === selected))
    const point = candidate ?? cell?.trees.find((t) => t.key === selected)
    if (!cell || !point || (!comparing && !(candidate ? themes[mode].review : themes[mode].tree))) return
    return { cell, point, count: dots.filter((p) => p.cell === cell.id).length }
  }, [data, selected, method, mode, group, comparing])
  if (props.group === 'exploded' && props.data && props.terrain && props.sketch.state.mode !== 'drawing')
    return <SurfaceStack s={props.data.s} shape={props.data.shape} t={props.terrain} open={props.openSurface} />
  const keys =
    props.data && props.group !== 'single' && props.sketch.state.mode !== 'drawing'
      ? panels[props.group].maps
      : [props.mode]
  const measuring =
    data &&
    !props.locator &&
    props.sketch.state.mode !== 'drawing' &&
    keys.some((key) => ['chm', 'dsm', 'dem', 'coarse', 'slope', 'flow', 'imagery', 'vri'].includes(key))
  const i = measuring && sample ? pixel(data.s, lngLatToAlbers(...sample)) : -1
  const ground = data?.s.ground?.[i]
  const height = data?.s.canopy[i]
  const measure = (point: XY) => {
    inspect(point)
    props.click?.(point)
  }
  return (
    <>
      <div
        className={
          'grid min-h-0 flex-1 gap-px bg-border ' +
          // The desktop sidebar's 2rem edge tab straddles the two left panes.
          (keys.length > 2
            ? 'grid-cols-2 grid-rows-2 md:[&>:first-child_.maplibregl-ctrl-bottom-left]:translate-x-8 md:[&_[data-pane-scale=primary]]:translate-x-8 md:[&>:nth-child(3)>[data-pane-title]]:ml-8 md:[&>:nth-child(3)>[data-pane-title]]:max-w-[calc(100%-6.25rem)]'
            : comparing && keys.length === 2
              ? 'grid-cols-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1'
              : keys.length > 1
                ? 'grid-cols-2 grid-rows-1'
                : 'grid-cols-1 grid-rows-1')
        }
      >
        {keys.map((mode, paneIndex) => (
          <Pane
            key={paneIndex}
            pane={keys.length === 1 ? 'single' : paneIndex === 0 ? 'primary' : 'secondary'}
            {...props}
            mode={mode}
            popup={
              !comparing || (popup && mode === ('evidence' in popup.point ? 'review' : pickedPane)) ? popup : undefined
            }
            pick={(id) => {
              if (comparing && id) setPickedPane(mode)
              props.pick(id)
            }}
            click={popup ? () => props.pick('') : measuring ? measure : props.click}
            probe={measuring && i >= 0 ? sample : undefined}
            frame={frame}
            liveCamera={liveCamera}
          />
        ))}
      </div>
      {measuring && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t bg-background px-3 py-1.5 text-xs">
          {keys.includes('flow') && (
            <CheckboxField
              label="Smaller paths · 50 m²"
              checked={props.smallerPaths}
              onCheckedChange={props.setSmallerPaths}
            />
          )}
          <output className="min-w-0 flex-1 basis-48 tabular-nums" aria-label="Surface sample">
            {i < 0 ? (
              keys.includes('flow') ? (
                'Select a blue path to trace its catchment.'
              ) : (
                'Select a point inside the survey to compare heights.'
              )
            ) : (
              <>
                Canopy {fmt(height, 1)} m
                {ground != null && props.terrain && (
                  <>
                    {' · '}Ground {fmt(ground, 1)} m · Surface {fmt(ground + (height ?? NaN), 1)} m · Slope{' '}
                    {fmt(props.terrain.slope[i], 1)}%
                    {keys.includes('flow') && <> · Drainage {fmt(props.terrain.flow[i], 0)} m²</>}
                  </>
                )}
              </>
            )}
          </output>
        </div>
      )}
    </>
  )
}
export function propertyLegend(mode: string, smallerPaths: boolean): MapKeyData {
  const theme = themes[mode]
  const entries = mode === 'flow' && !smallerPaths ? theme.legend.slice(1) : theme.legend
  const dot = (theme.tree || theme.review) && !theme.cell
  const items: MapKeyData['items'] = entries.map(([label, color]) => ({
    label,
    color,
    shape: mode === 'flow' && label.startsWith('≥') ? 'line' : dot ? 'dot' : 'square',
  }))
  if (theme.tree && theme.cell) {
    items.push({
      label: mode === 'carbonOverlay' ? 'kg C per crown' : 'Dry kg per crown',
      color: '#122024',
      shape: 'dot',
    })
  }
  if (
    items.length &&
    !theme.review &&
    !mode.startsWith('stem') &&
    mode !== 'original' &&
    mode !== 'flow' &&
    !entries.some(([label]) => label === 'Unknown')
  ) {
    items.push({ label: 'Unknown', color: '#94a3b8', shape: dot ? 'dot' : 'square' })
  }
  return { title: theme.title, items }
}
