import { memo, useEffect, useMemo, useState } from 'react'
import { LegendList } from '@/components/ui/legend-list'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { useMap } from '@/components/ui/map'
import { LegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import { buildingRows, type PlanMap } from './planMaps'
import {
  arrowsOf,
  drawnRow,
  labelsOf,
  rowShape,
  screenLook,
  type BuildingShapes,
  type PlanRow,
  type RowShape,
} from './planOnMap'

/** Areas lie under the buildings, everything else over them. */
const ORDER = { areas: 12, buildings: 14, lines: 16, points: 18 }
const still = { interactive: false } as const
const proposed = ['==', ['get', 'status'], 'proposed']
const existing = ['==', ['get', 'status'], 'existing']
/** Of a proposed area against one that is there. */
const PALER = 0.55

export function PlanBuildings({ shapes, dark, strength }: { shapes: BuildingShapes; dark: boolean; strength: number }) {
  return (
    <MapFillLayer
      {...still}
      data={shapes}
      layerOrder={ORDER.buildings}
      fillColor={['get', 'colour']}
      fillOpacity={0.92 * strength}
      lineColor={dark ? '#d5dcda' : '#3c3c3c'}
      lineWidth={1}
      lineOpacity={0.9}
    />
  )
}

/** One row of a map: what is there as it is printed, and what is only proposed paler, dashed or hollow. */
export const PlanRowLayers = memo(function PlanRowLayers({
  row,
  index,
  dark,
  strength,
}: {
  row: PlanRow
  index: number
  dark: boolean
  /** Of what covers the ground, from 0 to 1. */ strength: number
}) {
  const { look, kinds } = row.layer
  const { areas, lines, points } = useMemo(() => drawnRow(row), [row])
  const arrows = useMemo(() => arrowsOf(row), [row])
  const { width, dash, round, offset } = screenLook(look)
  const above = kinds.some((kind) => kind === 'building' || kind === 'building-expansion')
  const at = (order: number) => order + index / 100
  const flat = at(above ? ORDER.buildings + 1 : ORDER.areas)
  const { opacity: full = 1, colour, edge = colour } = look
  const opacity = full * strength
  /** Beside a line, and in the middle of one that is only proposed. */
  const ground = dark ? '#12181a' : '#ffffff'
  const line = { ...still, data: lines, sourceKey: 'plan-' + row.id, sourceTolerance: 0, offset }
  const outline = { ...still, data: areas, sourceKey: 'plan-edge-' + row.id, sourceTolerance: 0, color: edge }
  return (
    <>
      {areas.features.length > 0 && (
        <>
          <MapFillLayer
            {...still}
            data={areas}
            layerOrder={flat}
            fillColor={colour}
            fillOpacity={['case', proposed, opacity * PALER, opacity * 0.85]}
            lineWidth={0}
          />
          <MapLineLayer {...outline} layerOrder={flat + 0.002} filter={existing} width={1.2} opacity={0.9} />
          <MapLineLayer
            {...outline}
            layerOrder={flat + 0.002}
            filter={proposed}
            width={2}
            opacity={1}
            dashArray={[2.4, 1.4]}
            lineCap="butt"
          />
        </>
      )}
      {lines.features.length > 0 && (
        <>
          <MapLineLayer {...line} layerOrder={at(ORDER.lines)} color={ground} width={width + 2} opacity={0.75} />
          <MapLineLayer
            {...line}
            layerOrder={at(ORDER.lines) + 0.002}
            color={colour}
            width={width}
            opacity={1}
            dashArray={dash}
            lineCap={round ? 'round' : 'butt'}
          />
          <MapLineLayer
            {...line}
            layerOrder={at(ORDER.lines) + 0.004}
            filter={proposed}
            color={ground}
            width={Math.max(1, width * 0.4)}
            opacity={0.95}
          />
        </>
      )}
      {points.features.length > 0 && !look.arrow && !row.layer.numbered && (
        <MapCircleLayer
          data={points}
          layerOrder={at(ORDER.points)}
          color={['case', proposed, '#ffffff', colour]}
          strokeColor={['case', proposed, colour, '#ffffff']}
          strokeWidth={['case', proposed, 2.5, 1.5]}
          radius={Math.min(8, 3 + (look.size ?? 6) / 2)}
          opacity={1}
        />
      )}
      {arrows.map(({ key, at: [longitude, latitude], bearing, proposed }) => (
        <MapMarker
          key={key}
          longitude={longitude}
          latitude={latitude}
          rotation={bearing}
          rotationAlignment="map"
          className="pointer-events-none"
        >
          <MarkerContent>
            <svg viewBox="-6 -6 12 12" className="size-3.5" aria-hidden="true">
              <path
                d="M0-5 4.4 4 0 1.8-4.4 4Z"
                fill={proposed ? '#ffffff' : colour}
                stroke={proposed ? colour : '#ffffff'}
              />
            </svg>
          </MarkerContent>
        </MapMarker>
      ))}
    </>
  )
})

/** About how much room a name takes on the screen, in pixels. */
const nameBox = (text: string) => ({ width: text.length * 6.6 + 10, height: 18 })

/** Numbers, and names where the map writes them. A name with no room beside those before it waits for a closer look. */
export const PlanLabels = memo(function PlanLabels({ rows }: { rows: readonly PlanRow[] }) {
  const { map, isLoaded } = useMap()
  const [view, setView] = useState(0)
  useEffect(() => {
    if (!map || !isLoaded) return
    const read = () => setView((now) => now + 1)
    map.on('moveend', read)
    return () => void map.off('moveend', read)
  }, [map, isLoaded])
  const labels = useMemo(() => {
    const all = rows.flatMap(labelsOf)
    if (!map || view < 0) return all
    const taken: { x: number; y: number; width: number; height: number }[] = []
    return all.filter(({ at, text, number }) => {
      if (number) return true
      const { x, y } = map.project(at)
      const own = { x, y, ...nameBox(text) }
      const free = taken.every(
        (other) =>
          Math.abs(x - other.x) > (own.width + other.width) / 2 ||
          Math.abs(y - other.y) > (own.height + other.height) / 2,
      )
      if (free) taken.push(own)
      return free
    })
  }, [map, rows, view])
  return labels.map(({ key, at: [longitude, latitude], text, number, colour }) => (
    <MapMarker key={key} longitude={longitude} latitude={latitude} className="pointer-events-none">
      <MarkerContent>
        {number ? (
          <span
            className="grid size-5 place-items-center rounded-full border border-white text-xs font-semibold leading-none text-white shadow"
            style={{ backgroundColor: colour }}
          >
            {text}
          </span>
        ) : (
          <span className="block translate-y-3.5 whitespace-nowrap rounded bg-background/85 px-1 text-xs font-semibold text-foreground">
            {text}
          </span>
        )}
      </MarkerContent>
    </MapMarker>
  ))
})

function Swatch({ shape, row }: { shape: RowShape; row: PlanRow }) {
  const { colour, edge = colour, opacity = 1, dash } = row.layer.look
  if (shape === 'line')
    return (
      <span
        className="h-1 w-5 rounded-sm"
        style={
          dash
            ? { backgroundImage: `repeating-linear-gradient(to right, ${colour} 0 4px, transparent 4px 7px)` }
            : { backgroundColor: colour }
        }
      />
    )
  return (
    <span
      className={shape === 'area' ? 'size-3 rounded-sm border' : 'size-3 rounded-full border'}
      style={{ borderColor: edge, backgroundColor: opacity ? colour : undefined }}
    />
  )
}
const swatchShapes = { point: 'circle', circle: 'circle', line: 'line', area: 'square' } as const

/** The legend of the map that is open. Each row is a layer to switch off and on. */
export function PlanLegend({
  map,
  rows,
  hidden,
  onToggle,
}: {
  map: PlanMap
  rows: readonly PlanRow[]
  hidden: readonly string[]
  onToggle: (id: string) => void
}) {
  const some = (status: string) => rows.some(({ features }) => features.some((feature) => feature.status === status))
  return (
    <MapLegendPanel
      title={map.title}
      collapsible
      defaultCollapsed="mobile"
      width="sm"
      contentClassName="max-h-[min(45vh,20rem)] overflow-y-auto"
      data-testid="plan-legend"
    >
      {map.buildings && (
        <LegendList>
          {Object.values(buildingRows[map.buildings]).map(({ label, colour }) => (
            <LegendItem key={label} color={colour} label={label} swatchShape="square" />
          ))}
        </LegendList>
      )}
      <LegendList>
        {rows.map((row) => {
          const shape = rowShape(row)
          return (
            <LegendItem
              key={row.id}
              color={row.layer.look.colour}
              label={row.layer.label}
              value={row.features.length}
              swatchShape={swatchShapes[shape]}
              swatch={<Swatch shape={shape} row={row} />}
              active={!hidden.includes(row.id)}
              title={(hidden.includes(row.id) ? 'Show ' : 'Hide ') + row.layer.label}
              onClick={() => onToggle(row.id)}
            />
          )
        })}
      </LegendList>
      {some('proposed') && (
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 border-t px-1 pt-1.5 text-xs text-muted-foreground">
          {some('existing') && (
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded-sm border border-foreground/70 bg-foreground/50" /> Existing
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm border border-dashed border-foreground/70 bg-foreground/15" /> Proposed
          </span>
        </div>
      )}
    </MapLegendPanel>
  )
}
