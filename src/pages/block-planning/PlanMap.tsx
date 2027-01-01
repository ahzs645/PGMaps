import { LegendList } from '@/components/ui/legend-list'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { openingView } from '@/lib/forestry/myDefaults/web'
import type { PlanRoad } from '@/lib/forestry/planRoad'
import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon, Position } from 'geojson'
import type { StyleSpecification } from 'maplibre-gl'
import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { Layers3 } from 'lucide-react'
import { MapLocate } from '@/components/ui/map-locate'
import { MapSwipe } from '@/components/ui/map-swipe'
import { ImpactLayers } from './patchMethods/ImpactLayers'
import { Map, MapControls, useMap, type MapRef } from '@/components/ui/map'
import { escapeHtml } from '@/lib/escapeHtml'
import { keepsView } from '@/components/ui/map-carrier'
import { MapControlButton } from '@/components/ui/map-control-button'
import type { MapLayerSwitch } from '@/components/map-layers/LayerTree'
import { SatelliteImagery, type ImageryBasemap } from '@/components/ui/map-satellite-imagery'
import { GalleryIdentifyClicks } from '@/components/layer-gallery/GalleryIdentifyClicks'
import { GalleryMapLayers } from '@/components/layer-gallery/GalleryMapLayers'
import type { GalleryEntry } from '@/components/layer-gallery/useLayerGallery'
import type { GalleryIdentify } from '@/components/layer-gallery/useGalleryIdentify'
import { firstSymbolLayerId } from '@/lib/layerGallery/order'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { HANDOFF_NOTE_DELAY_MS } from '@/components/ui/map-raster-handoff'
import { LegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import { MapSketch, type MapSketchController } from '@/components/ui/map-sketch'
import { WORKSPACE_MAP_CONTROLS } from '@pgmaps/geo-toolkit/map/map-controls'
import { bins, table } from '../forest-patches/project'
import { useTheme } from '@/lib/theme/ThemeProvider'
import {
  blockColour,
  CLASS_COLOURS,
  CLASS_NAMES,
  CLASS_OUTLINES,
  CROSSING_COLOURS,
  MAP_COLOURS,
  OLD_FOREST_COLOURS,
  sizeLabel,
  UNCLASSIFIED_COLOUR,
} from './colors'
import { PatchNumbers } from './PatchNumbers'
import type { CrossingMapProperties } from './crossings/mapFeatures'
import { CROSSING_STANDING_WORDS } from './crossings/standing'
import { DRAWN_KINDS, DRAWN_LABELS, MAP_SIMPLIFY_METRES, type DrawnKind } from './oldForest/drawing'
import { baselineFootprintId, blockFootprintId, entryOf, shapeOf, type Plan } from './plan'
import { memberNames } from './targetReading'
import type { MethodMap } from './patchMethods/usePatchMethods'
import type { OldForestMap } from './useOldForestMap'
import { MapVolumeTool } from '@/components/forestry-volume/MapVolumeTool'

const offline = (background: string): StyleSpecification => ({
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': background } }],
})
const OFFLINE_STYLES = { light: offline('#dce5df'), dark: offline('#1b211e') }
const PRINCE_GEORGE: [number, number] = [-122.75, 53.92]
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }
/** The openings in a patch, whichever calculation drew it. */
const ownIds = (p: Record<string, unknown> | null): string[] => (p?.ids ?? p?.footprintIds ?? []) as string[]
const hectares = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })
/** Openings a patch's card names before it counts the rest. */
const CARD_OPENINGS = 6
const NO_PATCHES: Feature<MultiPolygon>[] = []
const haFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })

/** How each old forest kind is drawn: a fill, an outline only (D.1), or a line (corridors). */
const OLD_FOREST_LOOK: Record<DrawnKind, { fill: number; line: number; width: number }> = {
  excluded: { fill: 0.3, line: 0.8, width: 1 },
  'edge-band': { fill: 0.22, line: 0, width: 0 },
  'old-edge': { fill: 0.55, line: 0, width: 0 },
  'old-narrow': { fill: 0.6, line: 0, width: 0 },
  interior: { fill: 0.62, line: 0, width: 0 },
  younger: { fill: 0.45, line: 0.9, width: 1 },
  counted: { fill: 0, line: 1, width: 2 },
  corridor: { fill: 0, line: 1, width: 2 },
}

/**
 * The old forest layer: every kind on one source, so a new year or schedule replaces them all in
 * one `setData`, never one kind before another. Mounted first, under the plan's own layers.
 */
function OldForestLayers({ oldForest }: { oldForest: OldForestMap | null }) {
  const data = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (oldForest?.drawing?.features ?? []).map((f, i) => ({
        type: 'Feature',
        id: i,
        geometry: f.geometry,
        properties: { kind: f.kind, unit: f.unit },
      })),
    }),
    [oldForest?.drawing],
  )
  return (
    <>
      {DRAWN_KINDS.map((kind) => (
        <MapFillLayer
          key={kind}
          data={data}
          sourceKey="planning-old-forest"
          filter={['==', ['get', 'kind'], kind] as never}
          fillColor={OLD_FOREST_COLOURS[kind]}
          fillOpacity={OLD_FOREST_LOOK[kind].fill}
          lineColor={OLD_FOREST_COLOURS[kind]}
          lineWidth={OLD_FOREST_LOOK[kind].width}
          lineOpacity={OLD_FOREST_LOOK[kind].line}
          interactive={false}
          visible={!!oldForest?.drawing}
        />
      ))}
    </>
  )
}

/** The old forest rows of the legend: what is drawn, its hectares, and whether the map has caught up. */
function OldForestLegend({ oldForest, schedules }: { oldForest: OldForestMap; schedules: Record<string, string> }) {
  const { drawing, pending, note, disagrees } = oldForest
  // As the hand-off's note: a quick redraw says nothing; one that keeps the old year up says so.
  const [late, setLate] = useState(false)
  if (!pending && late) setLate(false)
  const waitingFor = pending ? `${pending.schedule}|${pending.year}` : null
  useEffect(() => {
    if (!waitingFor) return
    const timer = setTimeout(() => setLate(true), HANDOFF_NOTE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [waitingFor])
  const drawnHa = (kind: DrawnKind) => drawing?.units.reduce((s, u) => s + (u.drawnHa[kind] ?? 0), 0) ?? 0
  const kinds = DRAWN_KINDS.filter((k) => drawing?.features.some((f) => f.kind === k))
  return (
    <div className="mt-2 space-y-1" data-testid="block-planning-old-forest-legend">
      <p className="text-2xs text-muted-foreground">
        Old forest
        {drawing
          ? ` · ${schedules[drawing.schedule] ?? drawing.schedule} · ${drawing.year} · ${drawing.units.map((u) => u.unit).join(' + ')}`
          : ''}
      </p>
      {kinds.map((kind) => (
        <LegendItem
          key={kind}
          color={OLD_FOREST_COLOURS[kind]}
          swatchShape={kind === 'corridor' || kind === 'counted' ? 'line' : 'square'}
          label={DRAWN_LABELS[kind]}
          value={
            kind === 'corridor' ? undefined : drawnHa(kind) < 0.5 ? '< 1 ha' : `${haFormat.format(drawnHa(kind))} ha`
          }
        />
      ))}
      {pending && (late || !drawing) && (
        <p className="text-2xs text-warning" role="status" data-testid="block-planning-old-forest-pending">
          {drawing
            ? `The map still shows ${schedules[drawing.schedule] ?? drawing.schedule}, ${drawing.year}. ${pending.progress}`
            : pending.progress}
        </p>
      )}
      {note && <p className="text-2xs text-muted-foreground">{note}</p>}
      {disagrees && <p className="text-2xs text-warning">{disagrees}</p>}
      {drawing && (
        <p className="text-2xs text-muted-foreground">
          An edge is a young stand, a reset or a corridor as the{' '}
          {drawing.method === '2004' ? '2004 method (anything younger than old)' : '2005 method'} draws it; too narrow
          is old forest away from edges but 200 m wide or less. Hectares of ground drawn, measured before the shapes
          were simplified by {MAP_SIMPLIFY_METRES} m for display
          {drawing.units.length > 1 ? '; each unit is drawn as it is calculated alone' : ''}. The figures are the
          panel’s.
        </p>
      )}
    </div>
  )
}

type BlockState = 'cut' | 'later' | 'uncut'

/** Every corner of every shape in the plan, for framing it. */
function planPoints(plan: Plan, roads: PlanRoad[]): [number, number][] {
  const shapes = [
    ...(plan.area.unit ? [plan.area.unit.geometry] : []),
    ...plan.baseline.map((d) => d.geometry),
    ...plan.blocks.flatMap((b) => b.shapes.map((s) => s.geometry)),
  ]
  const points = roads.flatMap((r) => r.geometry.coordinates.map(([x, y]): [number, number] => [x, y]))
  for (const g of shapes) {
    const polygons: Position[][][] = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
    for (const poly of polygons) for (const [x, y] of poly[0]) points.push([x, y])
  }
  return points
}

/** Frames the plan when `fitKey` changes (opening a plan, Fit to plan); never on an edit. */
function FitToPlan({
  plan,
  roads,
  fitKey,
  selected,
}: {
  plan: Plan
  roads: PlanRoad[]
  fitKey: number
  selected: string | null
}) {
  const { map, isLoaded } = useMap()
  const fitted = useRef<number | null>(null)
  useEffect(() => {
    if (!map || !isLoaded || fitted.current === fitKey) return
    const working = plan.blocks.find((b) => b.id === selected)
    if (fitted.current === null && working && keepsView(map, [working.shapes[0].geometry])) {
      fitted.current = fitKey
      return
    }
    if (fitMapToPoints(map, planPoints(plan, roads), { padding: 48, maxZoom: 15, duration: 0, minSpan: 0.005 }))
      fitted.current = fitKey
  }, [map, isLoaded, fitKey, plan, roads, selected])
  return null
}

/** The plan's own layers, each switched from the Layers pane (`planLayerSwitches`). */
export type PlanLayerKey =
  | 'patches'
  | 'baseline'
  | 'blocks-cut'
  | 'blocks-later'
  | 'blocks-uncut'
  | 'zones'
  | 'unit'
  | 'roads'
  | 'crossings'

/** Gallery layers on the planner's map carry this prefix (`planning-gallery-vri`). */
export const PLANNING_GALLERY_PREFIX = 'planning-gallery-'

/** What the planner's Layers pane sets on the map: which plan layers are hidden, the basemap and the gallery. */
export interface PlanMapLayers {
  hidden: ReadonlySet<PlanLayerKey>
  basemap: ImageryBasemap
  gallery: readonly GalleryEntry[]
  identify: GalleryIdentify
  /** The Layers pane is open, for the map's Layers button. */
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** A row's swatch in the Layers pane: the colour and shape the legend gives the layer. */
function Swatch({ color, shape }: { color: string; shape: 'area' | 'line' | 'dashed' | 'dot' | 'ramp' }) {
  if (shape === 'ramp')
    return (
      <span
        className="block h-2.5 w-4 rounded-sm"
        style={{
          background: `linear-gradient(90deg, ${bins.map((bin, i) => `${CLASS_COLOURS[bin]} ${i * 25}% ${(i + 1) * 25}%`).join(', ')})`,
        }}
        aria-hidden="true"
      />
    )
  if (shape === 'dot')
    return <span className="block size-2.5 rounded-full" style={{ background: color }} aria-hidden="true" />
  if (shape === 'area')
    return (
      <span
        className="block h-2.5 w-4 rounded-sm border-2"
        style={{ borderColor: color, background: `color-mix(in srgb, ${color} 25%, transparent)` }}
        aria-hidden="true"
      />
    )
  return (
    <span
      className="block w-4 border-t-2"
      style={{ borderColor: color, borderTopStyle: shape === 'dashed' ? 'dashed' : 'solid' }}
      aria-hidden="true"
    />
  )
}

/**
 * The plan's layers as the Layers pane's switches, in the legend's order; a layer the plan does not hold (no zones, no
 * reporting unit, no crossings) is not listed. Display only: hiding a layer changes no figure.
 */
export function planLayerSwitches(
  plan: Plan,
  roads: PlanRoad[],
  crossings: FeatureCollection | undefined,
  hidden: ReadonlySet<PlanLayerKey>,
  setShown: (key: PlanLayerKey, visible: boolean) => void,
  methodTitle?: string,
): MapLayerSwitch[] {
  const rows: { key: PlanLayerKey; name: string; description: string; swatch: ReactNode; held: boolean }[] = [
    {
      key: 'blocks-cut',
      name: 'Blocks cut by this year',
      description: 'Blocks the schedule shown cuts in or before the year shown',
      swatch: <Swatch color="hsl(var(--foreground))" shape="area" />,
      held: plan.blocks.length > 0,
    },
    {
      key: 'blocks-later',
      name: 'Blocks cut later',
      description: 'Blocks the schedule shown cuts after the year shown',
      swatch: <Swatch color="hsl(var(--foreground))" shape="dashed" />,
      held: plan.blocks.length > 0,
    },
    {
      key: 'blocks-uncut',
      name: 'Not cut in this schedule',
      description: 'Blocks the schedule shown does not cut',
      swatch: <Swatch color={MAP_COLOURS.blockUncut} shape="dashed" />,
      held: plan.blocks.length > 0,
    },
    {
      key: 'patches',
      name: methodTitle ? 'Young patches by size · ' + methodTitle : 'Young patches by size',
      description: methodTitle
        ? 'Preview for the current schedule and year, coloured by size class'
        : 'The young-forest patches of the year shown, coloured by size class',
      swatch: <Swatch color="" shape="ramp" />,
      held: true,
    },
    {
      key: 'baseline',
      name: 'Past disturbance',
      description: 'Past harvests, fires and other stand-replacing disturbances in the baseline',
      swatch: <Swatch color={MAP_COLOURS.disturbance} shape="area" />,
      held: plan.baseline.length > 0,
    },
    {
      key: 'zones',
      name: 'Mapped riparian zones',
      description: 'The riparian zones loaded to measure each block’s overlap',
      swatch: <Swatch color={MAP_COLOURS.zone} shape="area" />,
      held: !!plan.zones,
    },
    {
      key: 'unit',
      name: 'Reporting unit',
      description: 'The order’s unit the plan reports on',
      swatch: <Swatch color={MAP_COLOURS.unit} shape="dashed" />,
      held: !!plan.area.unit,
    },
    {
      key: 'roads',
      name: 'Designed roads',
      description: 'Road design routes kept with this project',
      swatch: <Swatch color={MAP_COLOURS.road} shape="line" />,
      held: roads.length > 0,
    },
    {
      key: 'crossings',
      name: 'Stream crossings',
      description: 'Crossings of the schedule shown, by standing, and those read but not added',
      swatch: <Swatch color={CROSSING_COLOURS.unreviewed} shape="dot" />,
      held: !!crossings?.features.length,
    },
  ]
  return rows
    .filter((row) => row.held)
    .map(({ key, name, description, swatch }) => ({
      key,
      name,
      description,
      swatch,
      visible: !hidden.has(key),
      onVisibleChange: (visible: boolean) => setShown(key, visible),
    }))
}

export interface PlanMapProps {
  plan: Plan
  roads: PlanRoad[]
  /** The schedule and year drawn. */
  schedule: string
  year: number
  patches: Feature<MultiPolygon>[] | undefined
  /** The year `patches` are of: the year before while the next is calculated. */
  patchesYear?: number
  methodMap?: MethodMap
  /** Writes each patch's number and size on it. */
  numbered?: boolean
  /** Blocks are being edited: a press on one selects it without opening its patch's card. */
  editing?: boolean
  /** Lights this size class and greys the others, smallest first from 0. */
  sizeClass?: number | null
  selectedBlock: string | null
  onSelectBlock: (id: string) => void
  sketch: MapSketchController
  /** What the sketch is drawing, for its colour. */
  drawing: 'block' | 'shape' | 'disturbance' | null
  fitKey: number
  /** The old forest layer (`useOldForestMap`); null while it is off. */
  oldForest?: OldForestMap | null
  /** Stream crossings for the schedule shown, by standing, and those read but not added (`crossings/mapFeatures.ts`). */
  crossings?: FeatureCollection<Point, CrossingMapProperties>
  /** The Layers pane's choices; without them every plan layer is drawn on the app's map, with no Layers button. */
  layers?: PlanMapLayers
}

/**
 * The plan on the map for one schedule and year: past disturbances, the blocks (cut by then,
 * cut later, or not cut in this schedule), the young-forest patches of that year coloured by size
 * class, and riparian zones. A patch is one shape with one outline: the openings that joined to make it
 * lose their own while patches are drawn. Clicking a block selects it.
 */
export function PlanMap(props: PlanMapProps) {
  const master = useRef<MapRef | null>(null)
  const split = props.methodMap?.graphic?.split && !props.drawing && !props.layers?.identify.active
  return (
    <div className="relative size-full isolate overflow-hidden" data-testid="block-planning-map">
      <PlanSurface
        {...props}
        without={!!split || props.methodMap?.graphic?.side === 'reference'}
        onCreate={(map) => {
          master.current = map
        }}
        split={!!split}
      />
      {split && (
        <>
          <div className="pointer-events-none absolute inset-0 [&_[role=slider]]:pointer-events-auto">
            <MapSwipe
              left={null}
              right={
                <div inert className="size-full" aria-hidden>
                  <PlanSurface
                    {...props}
                    without={false}
                    split
                    follower
                    onCreate={(map) => {
                      const source = master.current
                      if (!source) return
                      const sync = () =>
                        map.jumpTo({
                          center: source.getCenter(),
                          zoom: source.getZoom(),
                          pitch: source.getPitch(),
                          bearing: source.getBearing(),
                          roll: source.getRoll(),
                        })
                      sync()
                      source.on('move', sync)
                      return () => {
                        source.off('move', sync)
                      }
                    }}
                  />
                </div>
              }
              leftLabel="Without block"
              rightLabel="With block"
              testId="block-impact-swipe"
            />
          </div>
          {['Without block', 'With block'].map((name, i) => (
            <span
              key={name}
              className={`pointer-events-none absolute top-2 z-[2] rounded-md bg-background/95 px-2 py-1 text-xs font-semibold shadow ${i ? 'right-2' : 'left-2'}`}
            >
              {name}
            </span>
          ))}
        </>
      )}
    </div>
  )
}

function PlanSurface({
  without,
  split,
  follower,
  onCreate,
  plan,
  roads,
  schedule,
  year,
  patches,
  patchesYear,
  methodMap,
  numbered,
  editing = false,
  sizeClass = null,
  selectedBlock,
  onSelectBlock,
  sketch,
  drawing,
  fitKey,
  oldForest = null,
  crossings,
  layers,
}: PlanMapProps & {
  without: boolean
  split: boolean
  follower?: boolean
  onCreate: (map: MapRef) => void | (() => void)
}) {
  const shows = (key: PlanLayerKey) => !layers?.hidden.has(key)
  // While *What's here?* holds the map's clicks, the blocks and crossings take none.
  const picking = split || !!layers?.identify.active
  const graphic = methodMap?.graphic
  const omit = without ? graphic?.blockId : undefined
  const selectBlock = picking ? undefined : (id: string | number) => onSelectBlock(String(id))
  const selectCrossing = picking
    ? undefined
    : (_: string | number, __: unknown, p: Record<string, unknown>) => onSelectBlock(String(p.block))
  const blocks = useMemo<FeatureCollection<Polygon | MultiPolygon>>(
    () => ({
      type: 'FeatureCollection',
      features: plan.blocks
        .filter((b) => b.id !== omit)
        .map((block) => {
          const entry = entryOf(plan, schedule, block.id)
          const state: BlockState = entry.year === null ? 'uncut' : entry.year <= year ? 'cut' : 'later'
          return {
            type: 'Feature',
            geometry: shapeOf(block, entry).geometry,
            properties: { id: block.id, name: block.name, state, year: entry.year },
          }
        }),
    }),
    [plan, schedule, year, omit],
  )
  // Keep the source and the layer switch. While a trial is pending never label
  // the planner polygons as trial output, even for a single render.
  const patchFeatures =
    graphic && graphic.illustration !== 'final' && graphic.side !== 'changes'
      ? undefined
      : without
        ? graphic?.before
        : methodMap
          ? methodMap.features
          : patches
  const drawsPatches = shows('patches')
  const baseline = useMemo<FeatureCollection>(() => {
    const joined = new Set(drawsPatches ? patchFeatures?.flatMap(({ properties: p }) => ownIds(p)) : [])
    return {
      type: 'FeatureCollection',
      features: plan.baseline.map((d) => ({
        type: 'Feature',
        geometry: d.geometry,
        properties: { id: d.id, name: d.name, year: d.year, joined: joined.has(baselineFootprintId(d.id)) },
      })),
    }
  }, [plan.baseline, patchFeatures, drawsPatches])
  const patchLayer = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (patchFeatures ?? []).map((f) => {
        const p = f.properties
        if (p && 'band' in p) {
          return { ...f, properties: { id: p.id, bin: bins[p.band] ?? 'none', method: true } }
        }
        return { ...f, properties: { ...p, bin: p?.bin ?? 'none' } }
      }),
    }),
    [patchFeatures],
  )
  const inspect = methodMap && !picking && !drawing ? methodMap : undefined
  /** Whether the planner's own patches answer the pointer. */
  const answers = !methodMap && !picking && !drawing
  const patchTitle = (p: Record<string, unknown>) =>
    `Patch ${p.id} · ${sizeLabel(bins.indexOf(p.bin as never), table.labels[bins.indexOf(p.bin as never)] ?? 'Unclassified')}`
  const patchCard = (id: unknown) => {
    const p = patches?.[Number(id) - 1]?.properties
    if (!p) return null
    const names = memberNames(plan, ownIds(p))
    const more = names.length - CARD_OPENINGS
    return `<div data-planning-patch class="space-y-1"><p class="font-semibold">${escapeHtml(patchTitle(p))}</p><p>${hectares.format(p.youngHa)} ha of young forest in ${patchesYear ?? year}</p><p class="text-muted-foreground">${names.length > 1 ? `${names.length} openings, one patch:` : 'One opening:'}</p><ul class="text-muted-foreground">${names
      .slice(0, CARD_OPENINGS)
      .map((name) => `<li>${escapeHtml(name)}</li>`)
      .join('')}${more > 0 ? `<li>and ${more} more</li>` : ''}</ul></div>`
  }
  /** The patch a block is in, for the block's own card. */
  const patchOfBlock = (id: unknown) =>
    answers && drawsPatches
      ? patches?.find((f) => ownIds(f.properties).includes(blockFootprintId(String(id))))?.properties
      : undefined
  // The block is on top of its patch, which is on top of the openings that joined it.
  const blockPriority = inspect ? 0 : 2
  // A card left open would go on describing the year or schedule it was opened in.
  const surface = useRef<HTMLDivElement>(null)
  useEffect(
    () => () => {
      surface.current
        ?.querySelector('[data-planning-patch]')
        ?.closest('.maplibregl-popup')
        ?.querySelector<HTMLElement>('[data-map-popup-close]')
        ?.click()
    },
    [schedule, year, patchesYear, answers],
  )
  const patchLabels = methodMap?.labels ?? table.labels
  const unitOutline = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: plan.area.unit ? [{ type: 'Feature', geometry: plan.area.unit.geometry, properties: {} }] : [],
    }),
    [plan.area.unit],
  )
  const roadLines = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: roads.map((r) => ({
        type: 'Feature',
        geometry: r.geometry,
        properties: { name: r.name, project: r.project },
      })),
    }),
    [roads],
  )
  const zones = (plan.zones?.layer as FeatureCollection | undefined) ?? EMPTY
  const dark = useTheme().resolvedTheme === 'dark'
  const ink = blockColour(dark)
  const lit = (index: number) => sizeClass === null || !!methodMap || index === sizeClass
  const byBin = (colours: typeof CLASS_COLOURS) => [
    'match',
    ['get', 'bin'],
    ...bins.flatMap((bin, i) => [bin, lit(i) ? colours[bin] : UNCLASSIFIED_COLOUR]),
    UNCLASSIFIED_COLOUR,
  ]
  const litPatches = (patchFeatures ?? NO_PATCHES).filter(
    ({ properties: p }) => sizeClass === null || !!methodMap || lit(bins.indexOf(p?.bin)),
  )
  const patchPaint = {
    fillColor: byBin(CLASS_COLOURS) as never,
    fillOpacity: ['match', ['get', 'bin'], ...bins.flatMap((bin, i) => [bin, lit(i) ? 0.5 : 0.15]), 0.5] as never,
    lineColor: byBin(dark ? CLASS_COLOURS : CLASS_OUTLINES) as never,
    lineWidth: 2,
    lineOpacity: 1,
  }
  const crossingColour = [
    'match',
    ['get', 'state'],
    ...(Object.keys(CROSSING_STANDING_WORDS) as (keyof typeof CROSSING_STANDING_WORDS)[]).flatMap((k) => [
      k,
      CROSSING_COLOURS[k],
    ]),
    CROSSING_COLOURS.candidate,
  ]
  const crossingStates = new Set((crossings?.features ?? []).map((f) => f.properties.state))
  const sketchColour = drawing === 'disturbance' ? MAP_COLOURS.disturbance : ink
  const later = (state: BlockState) => ['==', ['get', 'state'], state]
  const [view] = useState(() => openingView({ center: PRINCE_GEORGE, zoom: 9 }))
  return (
    <div
      ref={surface}
      className="relative h-full min-h-0 w-full"
      data-testid={follower ? 'impact-follower' : 'planning-surface'}
    >
      <Map
        onMapCreate={onCreate}
        {...view}
        shared={follower ? undefined : { drawsPlan: true }}
        fallbackStyles={OFFLINE_STYLES}
        styleTimeoutMs={4000}
        controls={
          split ? null : layers ? (
            <MapControls position="top-right" showZoom showCompass showFullscreen>
              <MapLocate />
              <MapControlButton
                label="Layers"
                pressed={layers.open}
                testId="block-planning-layers-button"
                onClick={() => layers.onOpenChange(!layers.open)}
              >
                <Layers3 className="size-4" aria-hidden="true" />
              </MapControlButton>
            </MapControls>
          ) : (
            WORKSPACE_MAP_CONTROLS
          )
        }
      >
        <SatelliteImagery visible={layers?.basemap === 'satellite'} />
        {layers && (
          <GalleryMapLayers
            entries={layers.gallery}
            prefix={PLANNING_GALLERY_PREFIX}
            anchor={firstSymbolLayerId}
            onPick={layers.identify.takePick}
          />
        )}
        {layers?.identify.active && (
          <GalleryIdentifyClicks prefix={PLANNING_GALLERY_PREFIX} identify={layers.identify} />
        )}
        <OldForestLayers oldForest={oldForest} />
        <MapFillLayer
          data={patchLayer}
          sourceKey="planning-patches"
          {...patchPaint}
          interactive={false}
          visible={shows('patches') && !inspect && !answers}
        />
        {/* Interaction is fixed at mount. This paint shares the one patch source and
            only takes the pointer when a patch can be read, never during sketch or identify. */}
        <MapFillLayer
          data={patchLayer}
          sourceKey="planning-patches"
          {...patchPaint}
          selectedId={inspect?.selected?.properties.id}
          hoverHtml={
            inspect
              ? (p) => {
                  const f = inspect.features?.[Number(p.id) - 1]?.properties
                  if (!f) return null
                  const size = (band: number) => sizeLabel(band, patchLabels[band])
                  return mapTooltipHtml({
                    title:
                      f.from === undefined ? `Patch ${f.id} · ${size(f.band)}` : `${size(f.from)} → ${size(f.band)}`,
                    lines: [f.ha.toFixed(2) + ' ha counted', 'Select to see its openings'],
                  })
                }
              : answers
                ? (p) => mapTooltipHtml({ title: patchTitle(p), lines: ['Press to see its openings'] })
                : undefined
          }
          clickHtml={answers ? (p) => patchCard(p.id) : undefined}
          onFeatureClick={inspect ? (id) => inspect.select(Number(id)) : undefined}
          pickPriority={1}
          visible={shows('patches') && (!!inspect || answers)}
        />
        <MapFillLayer
          data={baseline}
          sourceKey="planning-baseline"
          fillColor={MAP_COLOURS.disturbance}
          fillOpacity={['case', ['get', 'joined'], 0, 0.12] as never}
          lineColor={['case', ['get', 'joined'], 'rgba(0,0,0,0)', MAP_COLOURS.disturbance] as never}
          lineWidth={1}
          hoverHtml={(p) => mapTooltipHtml({ title: String(p.name), lines: [String(p.year)] })}
          visible={shows('baseline')}
        />
        <MapFillLayer
          data={blocks}
          sourceKey="planning-blocks"
          filter={later('cut') as never}
          visible={shows('blocks-cut')}
          fillColor={ink}
          fillOpacity={0.08}
          lineColor={ink}
          lineWidth={2}
          lineOpacity={0.9}
          selectedId={selectedBlock}
          onFeatureClick={selectBlock}
          pickPriority={blockPriority}
          hoverHtml={(p) => {
            const patch = patchOfBlock(p.id)
            return mapTooltipHtml({
              title: String(p.name),
              lines: [`Cut ${String(p.year)}`, ...(patch ? [patchTitle(patch)] : [])],
            })
          }}
          clickHtml={editing || !answers ? undefined : (p) => patchCard(patchOfBlock(p.id)?.id)}
        />
        <MapLineLayer
          data={blocks}
          sourceKey="planning-blocks-later"
          filter={later('later') as never}
          visible={shows('blocks-later')}
          color={ink}
          width={2}
          dashArray={[2, 1.5]}
          selectedId={selectedBlock}
          onFeatureClick={selectBlock}
          pickPriority={blockPriority}
          hoverHtml={(p) => mapTooltipHtml({ title: String(p.name), lines: [`Cut ${String(p.year)}`] })}
        />
        <MapLineLayer
          data={blocks}
          sourceKey="planning-blocks-uncut"
          filter={later('uncut') as never}
          visible={shows('blocks-uncut')}
          color={MAP_COLOURS.blockUncut}
          width={1.2}
          dashArray={[1, 2]}
          selectedId={selectedBlock}
          onFeatureClick={selectBlock}
          pickPriority={blockPriority}
          hoverHtml={(p) => mapTooltipHtml({ title: String(p.name), lines: ['Not cut in this schedule'] })}
        />
        <MapFillLayer
          data={zones}
          sourceKey="planning-zones"
          fillColor={MAP_COLOURS.zone}
          fillOpacity={0.25}
          lineColor={MAP_COLOURS.zone}
          interactive={false}
          visible={!!plan.zones && shows('zones')}
        />
        <MapLineLayer
          data={unitOutline}
          sourceKey="planning-unit"
          color={MAP_COLOURS.unit}
          width={2}
          dashArray={[4, 2]}
          interactive={false}
          visible={!!plan.area.unit && shows('unit')}
        />
        <MapLineLayer
          data={roadLines}
          sourceKey="planning-roads"
          color={MAP_COLOURS.road}
          width={3}
          hoverHtml={(p) => mapTooltipHtml({ title: String(p.name), lines: ['Road design · ' + String(p.project)] })}
          visible={roads.length > 0 && shows('roads')}
        />
        <MapCircleLayer
          data={crossings ?? EMPTY}
          sourceKey="planning-crossing-candidates"
          filter={['==', ['get', 'state'], 'candidate'] as never}
          color={CROSSING_COLOURS.candidate}
          radius={3.5}
          opacity={0.5}
          strokeColor={CROSSING_COLOURS.candidate}
          strokeWidth={0.5}
          visible={!!crossings?.features.length && shows('crossings')}
          hoverHtml={(p) => mapTooltipHtml({ title: String(p.label), lines: [String(p.detail)] })}
          onFeatureClick={selectCrossing}
          pickPriority={3}
        />
        <MapCircleLayer
          data={crossings ?? EMPTY}
          sourceKey="planning-crossings"
          filter={['!=', ['get', 'state'], 'candidate'] as never}
          color={crossingColour as never}
          radius={5.5}
          visible={!!crossings?.features.length && shows('crossings')}
          hoverHtml={(p) => mapTooltipHtml({ title: String(p.label), lines: [String(p.detail)] })}
          onFeatureClick={selectCrossing}
          pickPriority={3}
        />
        {drawsPatches && (numbered || inspect) && !methodMap?.changedOnly && <PatchNumbers patches={litPatches} />}
        {graphic && <ImpactLayers graphic={graphic} without={without} />}
        {!follower && (
          <>
            <MapSketch sketch={sketch} color={sketchColour} testId="block-planning-sketch" />
            <FitToPlan plan={plan} roads={roads} fitKey={fitKey} selected={selectedBlock} />
            {!split && <MapVolumeTool />}
          </>
        )}
      </Map>
      {!split && (
        <MapLegendPanel title={`Map · ${year}`} collapsible defaultCollapsed="mobile" width="md">
          <LegendList>
            {/* The legend lists what is drawn: a layer hidden from Layers leaves it. */}
            {shows('blocks-cut') && <LegendItem color={ink} swatchShape="square" label="Block cut by this year" />}
            {shows('blocks-later') && <LegendItem color={ink} swatchShape="dashed-line" label="Block cut later" />}
            {shows('blocks-uncut') && (
              <LegendItem color={MAP_COLOURS.blockUncut} swatchShape="dashed-line" label="Not cut in this schedule" />
            )}
            {shows('baseline') && (
              <LegendItem color={MAP_COLOURS.disturbance} swatchShape="square" label="Past disturbance" />
            )}
            {plan.zones && shows('zones') && (
              <LegendItem color={MAP_COLOURS.zone} swatchShape="square" label="Mapped riparian zone" />
            )}
            {plan.area.unit && shows('unit') && (
              <LegendItem color={MAP_COLOURS.unit} swatchShape="dashed-line" label="Reporting unit" />
            )}
            {roads.length > 0 && shows('roads') && (
              <LegendItem color={MAP_COLOURS.road} swatchShape="line" label="Designed road" />
            )}
            {(Object.keys(CROSSING_STANDING_WORDS) as (keyof typeof CROSSING_STANDING_WORDS)[])
              .filter((k) => shows('crossings') && crossingStates.has(k))
              .map((k) => (
                <LegendItem
                  key={k}
                  color={CROSSING_COLOURS[k]}
                  swatchShape="circle"
                  label={`Crossing: ${CROSSING_STANDING_WORDS[k].toLowerCase()}`}
                />
              ))}
            {shows('crossings') && crossingStates.has('candidate') && (
              <LegendItem color={CROSSING_COLOURS.candidate} swatchShape="circle" label="Crossing read, not added" />
            )}
            {graphic && graphic.illustration === 'ground' && graphic.ground && (
              <>
                <LegendItem key="beyond" color="#15835e" swatchShape="square" label="Beyond the edge distance" />
                {graphic.ground.after.fringe && (
                  <LegendItem key="within" color="#df8926" swatchShape="square" label="Within the edge distance" />
                )}
                {graphic.ground.study && (
                  <LegendItem key="habitat" color="#7544a1" swatchShape="line" label="Habitat study areas" />
                )}
              </>
            )}
            {graphic && graphic.side === 'trial' && graphic.illustration !== 'ground' && graphic.detail && (
              <>
                {graphic.illustration === 'buffers' && graphic.link && (
                  <LegendItem
                    key="buffers"
                    color="#2486C1"
                    swatchShape="square"
                    label={graphic.link.radius + ' m buffers'}
                  />
                )}
                {(graphic.link || graphic.detail.nearest) && (
                  <LegendItem
                    key="links"
                    color="#9c370c"
                    swatchShape="line"
                    label={graphic.link ? 'Merge links' : 'Nearest gap'}
                  />
                )}
              </>
            )}
          </LegendList>
          {shows('patches') && (!graphic || graphic.illustration === 'final' || graphic.side === 'changes') && (
            <>
              <p className="mt-2 text-2xs text-muted-foreground" data-testid="planning-patch-legend">
                {methodMap
                  ? methodMap.title + (methodMap.changedOnly ? ' · size after (ha)' : ' · patch size (ha)')
                  : 'Young patches by size (ha)'}
              </p>
              <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1">
                {bins.map((bin, i) => (
                  <LegendItem
                    key={bin}
                    color={CLASS_COLOURS[bin]}
                    swatchShape="square"
                    label={`${CLASS_NAMES[i]} ${patchLabels[i].replace(' ha', '')}`}
                  />
                ))}
              </div>
              {methodMap?.features?.some((f) => f.properties.band === 4) && (
                <LegendItem color={UNCLASSIFIED_COLOUR} swatchShape="square" label="Unclassified" />
              )}
            </>
          )}
          {oldForest && (
            <OldForestLegend
              oldForest={oldForest}
              schedules={Object.fromEntries(plan.schedules.map((s) => [s.id, s.name]))}
            />
          )}
        </MapLegendPanel>
      )}
    </div>
  )
}
