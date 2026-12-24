/** The map's layers, bottom to top. Every source stays mounted; the switches filter, repaint or hide it in place. */
import { useMemo } from 'react'
import type { ExpressionSpecification } from 'maplibre-gl'
import { MapCircleLayer, MapFillLayer, MapLineLayer, type MapFeatureClickEvent } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { useLanguage } from '../dev-trace/language'
import { lineFeatures, outlineFeatures, pointFeatures, type Fuel, type Position, type Sector } from './data'
import {
  AssetDiamonds,
  BasemapWay,
  Daylight,
  FireMarks,
  FlowDashes,
  FlowState,
  OutGauges,
  SymbolLayer,
} from './GridEffects'
import { fireZooms, OUT_SHARE, outShare, stretchesOf } from './conditions'
import {
  assetFilter,
  EXPOSED_PAINT,
  FIRE_COLOR,
  fireFilter,
  shortName,
  flowState,
  FUEL_COLOR,
  GLOW_PAINT,
  LINE_OPACITY,
  LINE_PAINT,
  NAMED_PLANTS,
  plantLabel,
  substationFilter,
  litOpacity,
  PLANT_RADIUS,
  STORY_PLANT_RADIUS,
  plantFilter,
  SECTORS,
  type LineMode,
} from './model'
import { assetZooms, plantZooms } from './detail'
import { cardFor, type Selection } from './selection'
import { STORY_MIN_MW, type Scene } from './story'
import type { useSnapshot } from './useSnapshot'

const LINES = 'brazil-lines'
const ASSETS = 'brazil-assets'
const PLANTS = 'brazil-plants'
const FIRES = 'brazil-fires'
const SUBSTATIONS = 'brazil-substations'
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

export interface LayerState {
  transmission: boolean
  plants: boolean
  substations: boolean
  distribution: boolean
  dataCentres: boolean
  motorways: boolean
  railways: boolean
  daylight: boolean
  fires: boolean
}

export function BrazilMap({
  data,
  layers,
  substationsAsked,
  firesAsked,
  sectors,
  fuels,
  planned,
  mode,
  slot,
  selected,
  scene,
  onSelect,
}: {
  data: ReturnType<typeof useSnapshot>
  layers: LayerState
  /** Turned on by hand, so the main ones show from afar too. */
  substationsAsked: boolean
  firesAsked: boolean
  sectors: readonly Sector[]
  fuels: readonly Fuel[]
  planned: boolean
  mode: LineMode
  slot: number
  selected: Selection | null
  /** The story's scene, which lights its own lines and plants. */
  scene: Scene | null
  onSelect: (selection: Selection) => void
}) {
  const words = useLanguage()
  const { flow, conditions } = data
  const lines = useMemo(
    () => (data.lines ? lineFeatures(data.lines, ({ kv, name }) => ({ kv, name })) : EMPTY),
    [data.lines],
  )
  const plantsFrom = useMemo(() => (data.plants ? plantZooms(data.plants) : []), [data.plants])
  const plants = useMemo(() => {
    if (!data.plants) return EMPTY
    return pointFeatures(data.plants, ({ id: number, fuel, phase, mw, name }, id) => ({
      fuel,
      phase,
      mw,
      name: shortName(name),
      from: plantsFrom[id],
      out: outShare(conditions?.plants.get(number)),
    }))
  }, [data.plants, plantsFrom, conditions])
  const fires = useMemo(() => {
    if (!data.fires) return EMPTY
    const from = fireZooms(data.fires)
    return pointFeatures(data.fires, ({ line, count }, id) => ({ near: line === null ? 0 : 1, count, from: from[id] }))
  }, [data.fires])
  const exposed = useMemo(() => {
    const all = data.lines
    if (!all || !conditions) return EMPTY
    return lineFeatures(
      [...conditions.lines].flatMap(([id, fire]) => stretchesOf(all[id], fire).stretches),
      () => ({}),
    )
  }, [data.lines, conditions])
  const substations = useMemo(
    () => (data.substations ? pointFeatures(data.substations, ({ name, kv }) => ({ name, kv: kv ?? 0 })) : EMPTY),
    [data.substations],
  )
  const distribution = useMemo(
    () => (data.distribution ? lineFeatures(data.distribution, () => ({})) : EMPTY),
    [data.distribution],
  )
  const assets = useMemo(() => {
    if (!data.assets) return EMPTY
    const from = assetZooms(data.assets)
    return pointFeatures(data.assets, ({ sector, name }, id) => ({ sector, name, from: from[id] }))
  }, [data.assets])
  const dataCentres = useMemo(
    () => (data.dataCentres ? pointFeatures(data.dataCentres, () => ({})) : EMPTY),
    [data.dataCentres],
  )
  const fields = useMemo(() => (data.fields ? outlineFeatures(data.fields) : EMPTY), [data.fields])
  const states = useMemo(() => (data.states ? outlineFeatures(data.states) : EMPTY), [data.states])
  const flows = useMemo(() => (data.lines && flow ? flowState(data.lines, flow, slot) : null), [data.lines, flow, slot])

  const lists = {
    line: data.lines,
    plant: data.plants,
    substation: data.substations,
    distribution: data.distribution,
    asset: data.assets,
    dataCentre: data.dataCentres,
    field: data.fields,
    fire: data.fires,
  }
  const find = (type: Selection['type'], id: unknown, at: Position) => {
    const item = lists[type]?.[Number(id)]
    return item ? ({ type, id: Number(id), item, at } as Selection) : null
  }
  /** A layer's hover card and click, both reading the record behind the feature. */
  const answers = (type: Selection['type']) => ({
    selectedId: selected?.type === type ? selected.id : null,
    hoverHtml: ({ id }: Record<string, unknown>) => {
      const found = find(type, id, [0, 0])
      if (!found) return null
      const card = cardFor(found, words, { flow: mode === 'flow' ? flow : null, slot, conditions, lines: data.lines })
      return mapTooltipHtml({ title: card.title, subtitle: card.subtitle, lines: card.figure ? [card.figure] : [] })
    },
    onFeatureClick: (id: string, { lngLat }: MapFeatureClickEvent) => {
      const found = find(type, id, lngLat ?? [0, 0])
      if (!found) return
      onSelect('at' in found.item ? ({ ...found, at: found.item.at } as Selection) : found)
    },
  })
  const paint = LINE_PAINT[mode]
  const plantsShown = scene
    ? plantFilter(scene.fuel ? [scene.fuel] : [], false, STORY_MIN_MW)
    : plantFilter(fuels, planned)
  const lit = scene?.lines.length ? scene.lines : null
  // One brightness for all of a scene's plants: the snapshot has the day's output by source only.
  const output =
    !lit && (scene?.fuel === 'solar' || scene?.fuel === 'hydro') ? data.day?.generation[scene.fuel] : undefined
  const bright = output ? 0.12 + 0.83 * (output[slot] / Math.max(...output)) : 0.85
  const oil = sectors.includes('oil')
  return (
    <>
      <Daylight day={data.day?.date ?? '2026-01-01'} slot={slot} visible={layers.daylight && !!data.day} order={-1} />
      <MapLineLayer data={states} interactive={false} color="#ffffff" width={0.8} opacity={0.35} layerOrder={0} />
      <MapFillLayer
        data={fields}
        fillColor={SECTORS.oil.color}
        fillOpacity={0.35}
        lineColor="#ff8d9d"
        lineWidth={1}
        visible={oil}
        pickPriority={-1}
        layerOrder={1}
        {...answers('field')}
      />
      <BasemapWay way="motorways" visible={layers.motorways} order={2} />
      <BasemapWay way="railways" visible={layers.railways} order={3} />
      <MapLineLayer
        data={distribution}
        color="#9fb4c8"
        width={['interpolate', ['linear'], ['zoom'], 3, 0.4, 8, 1.1, 14, 2.4]}
        opacity={0.75}
        visible={layers.distribution}
        layerOrder={4}
        {...answers('distribution')}
      />
      <MapLineLayer
        data={lines}
        sourceKey={LINES}
        interactive={false}
        color={GLOW_PAINT.color}
        width={GLOW_PAINT.width}
        blur={GLOW_PAINT.blur}
        opacity={litOpacity(GLOW_PAINT.opacity, lit, 0)}
        visible={!!scene && layers.transmission}
        layerOrder={4.5}
      />
      {/* Under the lines, so their own colours stay as they are. */}
      <MapLineLayer
        data={exposed}
        interactive={false}
        color={FIRE_COLOR}
        width={EXPOSED_PAINT.width}
        blur={EXPOSED_PAINT.blur}
        opacity={EXPOSED_PAINT.opacity}
        visible={layers.fires && layers.transmission}
        layerOrder={4.7}
      />
      <MapLineLayer
        data={lines}
        sourceKey={LINES}
        interactive={false}
        color={paint.color}
        width={paint.width}
        opacity={scene ? litOpacity(paint.opacity, lit, 0.22) : LINE_OPACITY[mode]}
        visible={layers.transmission}
        layerOrder={5}
      />
      <FlowState source={`line-shared-${LINES}`} state={flows} />
      <FlowDashes
        source={`line-shared-${LINES}`}
        visible={layers.transmission && mode === 'flow' && !!flows}
        order={6}
      />
      {/* A wide, unseen line to point at. */}
      <MapLineLayer
        data={lines}
        sourceKey={LINES}
        color="#000000"
        width={12}
        opacity={0}
        selectionWidth={3}
        visible={layers.transmission}
        layerOrder={7}
        {...answers('line')}
      />
      <MapCircleLayer
        data={plants}
        sourceKey={PLANTS}
        color={FUEL_COLOR}
        radius={scene?.fuel === 'solar' ? STORY_PLANT_RADIUS : PLANT_RADIUS}
        opacity={['case', ['==', ['get', 'phase'], 0], bright, 0.12]}
        strokeColor={['case', ['==', ['get', 'phase'], 0], '#0b0b0b', FUEL_COLOR]}
        strokeWidth={scene ? 0 : ['case', ['==', ['get', 'phase'], 0], 0.5, 1]}
        filter={plantsShown}
        visible={layers.plants}
        pickPriority={1}
        layerOrder={8}
        {...answers('plant')}
      />
      <OutGauges
        source={`circle-shared-${PLANTS}`}
        visible={layers.plants && !scene}
        order={8.2}
        filter={['all', plantsShown, ['>=', ['get', 'out'], OUT_SHARE]] as unknown as ExpressionSpecification}
      />
      <SymbolLayer
        // The label is written for the language and leaves out what is off in the story; a layer reads its layout once.
        key={`${words.lang}-${Boolean(scene)}`}
        id={`brazil-plant-names-${words.lang}${scene ? '-story' : ''}`}
        source={`circle-shared-${PLANTS}`}
        visible={layers.plants}
        order={8.5}
        filter={['all', plantsShown, NAMED_PLANTS] as unknown as ExpressionSpecification}
        layout={{
          'text-field': plantLabel(
            words.lang === 'pt' ? 'pt-BR' : 'en-CA',
            scene ? null : words.t('out', 'fora'),
          ) as unknown as ExpressionSpecification,
          'text-font': ['Open Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 3, 10.5, 9, 12],
          'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
          'text-radial-offset': 0.9,
          'text-justify': 'auto',
          'text-max-width': 9,
          'symbol-sort-key': ['-', ['get', 'mw']],
        }}
        paint={{ 'text-color': '#ffffff', 'text-halo-color': '#0b0b0b', 'text-halo-width': 1.3 }}
      />
      <SymbolLayer
        id="brazil-line-names"
        source={`line-shared-${LINES}`}
        visible={layers.transmission && !scene}
        order={7.5}
        minZoom={7}
        layout={{
          'symbol-placement': 'line',
          'text-field': ['step', ['zoom'], ['concat', ['get', 'kv'], ' kV'], 10, ['get', 'name']],
          'text-font': ['Open Sans Regular'],
          'text-size': 10.5,
          'text-offset': [0, -0.9],
          'symbol-spacing': 320,
          'symbol-sort-key': ['-', ['get', 'kv']],
        }}
        paint={{ 'text-color': '#f1e991', 'text-halo-color': '#0b0b0b', 'text-halo-width': 1.3 }}
      />
      <MapCircleLayer
        data={substations}
        sourceKey={SUBSTATIONS}
        color="#0b0b0b"
        radius={['interpolate', ['linear'], ['zoom'], 3, 1.4, 8, 3, 13, 6]}
        opacity={1}
        strokeColor="#f5f1c4"
        strokeWidth={['interpolate', ['linear'], ['zoom'], 3, 0.6, 10, 1.6]}
        filter={substationFilter(substationsAsked)}
        visible={layers.substations}
        pickPriority={2}
        layerOrder={9}
        {...answers('substation')}
      />
      <SymbolLayer
        id="brazil-substation-names"
        source={`circle-shared-${SUBSTATIONS}`}
        visible={layers.substations}
        order={10}
        minZoom={9}
        filter={substationFilter(substationsAsked) as unknown as ExpressionSpecification}
        layout={{
          'text-field': ['get', 'name'],
          'text-font': ['Open Sans Regular'],
          'text-size': 11,
          'text-anchor': 'top',
          'text-offset': [0, 0.7],
          'text-optional': true,
        }}
        paint={{ 'text-color': '#f5f1c4', 'text-halo-color': '#0b0b0b', 'text-halo-width': 1.4 }}
      />
      <MapCircleLayer
        data={dataCentres}
        color="#ffffff"
        radius={['interpolate', ['linear'], ['zoom'], 3, 3, 10, 6]}
        opacity={1}
        strokeColor="#111111"
        strokeWidth={2}
        visible={layers.dataCentres}
        pickPriority={3}
        layerOrder={11}
        {...answers('dataCentre')}
      />
      <MapCircleLayer
        data={fires}
        sourceKey={FIRES}
        color="#000000"
        opacity={0}
        strokeWidth={0}
        radius={['interpolate', ['linear'], ['zoom'], 3, 6, 12, 13]}
        filter={fireFilter(firesAsked)}
        visible={layers.fires}
        pickPriority={3}
        layerOrder={11.3}
        {...answers('fire')}
      />
      <FireMarks source={`circle-shared-${FIRES}`} asked={firesAsked} visible={layers.fires} order={11.5} />
      {/* Holds the assets' source and answers the pointer; the diamonds over it are what is seen. */}
      <MapCircleLayer
        data={assets}
        sourceKey={ASSETS}
        color="#000000"
        opacity={0}
        strokeWidth={0}
        radius={['interpolate', ['linear'], ['zoom'], 3, 8, 7, 12, 12, 17]}
        filter={assetFilter(sectors)}
        visible={sectors.length > 0}
        pickPriority={4}
        layerOrder={12}
        {...answers('asset')}
      />
      <AssetDiamonds source={`circle-shared-${ASSETS}`} sectors={sectors} visible={sectors.length > 0} order={13} />
      <SymbolLayer
        id="brazil-asset-names"
        source={`circle-shared-${ASSETS}`}
        visible={sectors.length > 0}
        order={14}
        minZoom={6}
        filter={assetFilter(sectors) as unknown as ExpressionSpecification}
        layout={{
          'text-field': ['get', 'name'],
          'text-font': ['Open Sans Bold'],
          'text-size': 12,
          'text-anchor': 'top',
          'text-offset': [0, 1.3],
          'text-max-width': 11,
        }}
        paint={{ 'text-color': '#ffffff', 'text-halo-color': '#0b0b0b', 'text-halo-width': 1.6 }}
      />
    </>
  )
}
