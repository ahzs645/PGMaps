import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { Clapperboard, CloudSun, Factory, UtilityPole, Zap } from 'lucide-react'
import { OutlookChart } from '@pgmaps/geo-toolkit/ui/outlook-chart'
import { MapTimeline } from '@pgmaps/geo-toolkit/ui/map-timeline'
import type { TimelineBucket } from '@pgmaps/geo-toolkit/calculations/timeline'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { BaseMapGroup, LayerSwitchGroup, type MapLayerSwitch } from '@/components/map-layers/LayerTree'
import { Button } from '@/components/ui/button'
import { Map as PgMap, MapControls } from '@/components/ui/map'
import { MapKey } from '@/components/ui/map-key'
import {
  CollapsibleSection,
  FilterChipGroup,
  InlineAlert,
  KeyValueRows,
  MapLegendPanel,
  MapOverlay,
  MapSidebarShell,
  MapSwatch,
  SelectedItemCard,
  SidebarSection,
} from '@/components/ui/map-panels'
import { IMAGERY_BASEMAPS, SatelliteImagery, type ImageryBasemap } from '@/components/ui/map-satellite-imagery'
import { useMapViewUrlState } from '@/components/ui/map-url-state'
import { MobileFeatureCard, ResponsiveFeatureDetail } from '@/components/ui/mobile-feature-card'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ShareBars } from '@/components/ui/share-bars'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useIsMobile } from '@/hooks/useIsMobile'
import { BrazilMap, type LayerState } from './dev-brazil/BrazilMap'
import type { Fuel, Sector } from './dev-brazil/data'
import { ALL_ZOOM, AUTO_LAYERS } from './dev-brazil/detail'
import { linesNearFire, plantsOut, stretchesOf, type LineNearFire, type PlantOut } from './dev-brazil/conditions'
import { DayStoryCard, useSceneCamera, useSceneClock } from './dev-brazil/DayStory'
import { GridDay, LineFires } from './dev-brazil/GridDay'
import { RAIL_ZOOM, WAY_COLOR } from './dev-brazil/GridEffects'
import {
  currentSlot,
  FIRE_COLOR,
  OUT_COLOR,
  flowAt,
  FUEL_KEYS,
  FUELS,
  GENERATION,
  GENERATION_ORDER,
  HEAT,
  LOADINGS,
  SECTOR_KEYS,
  SECTORS,
  slotLabel,
  SLOTS,
  totalMw,
  VOLTAGES,
  type LineMode,
} from './dev-brazil/model'
import { PlaceSearch } from './dev-brazil/PlaceSearch'
import { cardFor, type SearchPick, type Selection } from './dev-brazil/selection'
import { dayScenes, type Bounds } from './dev-brazil/story'
import { useSnapshot } from './dev-brazil/useSnapshot'
import { LanguageContext, translations } from './dev-trace/language'

const BRAZIL: Bounds = [
  [-74, -34],
  [-34.5, 5.4],
]
const SPEEDS = [
  { label: '1×', intervalMs: 420 },
  { label: '2×', intervalMs: 210 },
  { label: '½×', intervalMs: 840 },
]
/**
 * The shared timeline as one row for a phone, half its height there: play, the time and the bars to drag. The step and
 * speed buttons and the hours under the bars go; the time rides over the finger while it drags.
 */
const ONE_ROW = [
  'flex items-center gap-2 py-1 pl-1 pr-3',
  '[&_[aria-label=Previous]]:hidden [&_[aria-label=Next]]:hidden [&_[aria-label="Timeline_options"]]:hidden',
  '[&>:first-child]:w-28 [&>:first-child]:shrink-0 [&>:first-child]:gap-2',
  '[&>:last-child]:mt-0 [&>:last-child]:min-w-0 [&>:last-child]:flex-1',
  '[&_[role=slider]+div]:hidden',
].join(' ')
const LAYER_KEYS = ['transmission', 'plants', 'substations', 'distribution', 'dataCentres', 'motorways', 'railways', 'daylight', 'fires'] as const // prettier-ignore
/** What the story draws, whatever the panel's switches say; they are as they were when it closes. */
const STORY_LAYERS: LayerState = {
  transmission: true,
  plants: true,
  substations: false,
  distribution: false,
  dataCentres: false,
  motorways: false,
  railways: false,
  daylight: true,
  fires: false,
}
const NO_SECTORS: Sector[] = []

/** Change the address without losing what another control wrote since the last render. */
function useAddress() {
  const [params, setParams] = useSearchParams()
  const write = useRef(setParams)
  useEffect(() => {
    write.current = setParams
  })
  const change = useCallback((key: string, value: string | null) => {
    const next = new URLSearchParams(window.location.search)
    if (value === null) next.delete(key)
    else next.set(key, value)
    write.current(next, { replace: true })
  }, [])
  return [params, change] as const
}

export function DevBrazilInfrastructure() {
  useDocumentTitle('Brazil infrastructure | PGMaps')
  const [params, change] = useAddress()
  const language = params.get('lang') === 'pt' ? 'pt' : 'en'
  const words = useMemo(() => translations(language), [language])
  const { t, num, date } = words
  const isMobile = useIsMobile()

  // A link can open one sector (`sector=oil`), or add one layer (`layer=substations`), as the reference's links do.
  const [sectors, setSectors] = useState<Sector[]>(() => {
    const asked = SECTOR_KEYS.find((sector) => sector === params.get('sector'))
    return asked ? [asked] : SECTOR_KEYS
  })
  /** `'auto'` comes on by itself with the zoom; a switch set by hand stays as set, at any zoom. */
  const [switches, setLayers] = useState<Record<keyof LayerState, boolean | 'auto'>>(() => {
    const asked = params.get('layer')
    return Object.fromEntries(
      LAYER_KEYS.map((key) => [
        key,
        key === 'transmission' || key === 'plants' || key === asked || (key in AUTO_LAYERS && 'auto'),
      ]),
    ) as Record<keyof LayerState, boolean | 'auto'>
  })
  const [fuels, setFuels] = useState<Fuel[]>(FUEL_KEYS)
  const [planned, setPlanned] = useState(false)
  const [mode, setMode] = useState<LineMode>('flow')
  const [basemap, setBasemap] = useState<ImageryBasemap>('satellite')
  const [slot, setSlot] = useState(() => currentSlot())
  const [playing, setPlaying] = useState(false)
  const [searching, setSearching] = useState(false)
  /** What was opened or closed here; undefined until then, while the address decides. */
  const [chosen, setSelected] = useState<Selection | null | undefined>(undefined)
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const [zoom, setZoom] = useState(4)
  /** The closest zoom so far: what loaded for it stays loaded on the way out. */
  const [closest, setClosest] = useState(0)
  const layers = Object.fromEntries(
    LAYER_KEYS.map((key) => [
      key,
      switches[key] === 'auto' ? zoom >= AUTO_LAYERS[key as keyof typeof AUTO_LAYERS] : switches[key],
    ]),
  ) as unknown as LayerState
  /** Asked for a little before it shows, so it is there when it does. */
  const wanted = (key: keyof typeof AUTO_LAYERS) =>
    switches[key] === 'auto' ? closest >= AUTO_LAYERS[key] - 0.5 : switches[key]

  const data = useSnapshot({
    substations: wanted('substations') || searching,
    distribution: wanted('distribution'),
    dataCentres: wanted('dataCentres') || searching,
    towns: searching,
    fires: wanted('fires'),
  })
  const { day, plants, assets, conditions } = data

  // The story: `view=story`, and `scene=3` for one of its scenes.
  const { lines, flow } = data
  const scenes = useMemo(() => (day && lines && flow ? dayScenes(day, lines, flow) : []), [day, lines, flow])
  const telling = params.get('view') === 'story' && scenes.length > 0
  const sceneIndex = Math.min(Math.max(0, (Number(params.get('scene')) || 1) - 1), Math.max(0, scenes.length - 1))
  const scene = telling ? scenes[sceneIndex] : null
  const [running, setRunning] = useState(true)
  useSceneClock(scene, running, setSlot, () => setRunning(false))
  useSceneCamera(map, scene, BRAZIL, isMobile)
  function tell(index: number | null) {
    setPlaying(false)
    setRunning(index !== null)
    if (index !== null) select(null)
    change('view', index === null ? null : 'story')
    change('scene', index ? String(index + 1) : null)
  }

  const view = useMapViewUrlState({ defaultView: { center: [-52, -15], zoom: 3.4 }, minZoom: 2, maxZoom: 18 })
  const { hasUrlView } = view

  const select = useCallback(
    (next: Selection | null) => {
      setSelected(next)
      const link = next?.type === 'plant' || next?.type === 'asset' ? `${next.type}:${next.item.id}` : null
      change('f', link)
    },
    [change],
  )
  const flyTo = useCallback(
    (at: [number, number], closer: number) =>
      map?.flyTo({
        center: at,
        zoom: Math.max(map.getZoom(), closer),
        // On a phone the card covers the lower half, so the place goes in the middle of what is left.
        offset: isMobile ? [0, -0.22 * map.getContainer().clientHeight] : [0, 0],
      }),
    [map, isMobile],
  )

  // What the address named on arrival, once its list is in.
  const [asked] = useState(() => (params.get('f') ?? '').split(':'))
  const linked = useMemo(() => {
    const [type, id] = asked
    const list = type === 'plant' ? plants : type === 'asset' ? assets : null
    const at = list?.findIndex((item) => item.id === id) ?? -1
    return list && at >= 0 ? ({ type, id: at, item: list[at], at: list[at].at } as Selection) : null
  }, [asked, plants, assets])
  const selected = chosen === undefined ? linked : chosen
  useEffect(() => {
    if (map && linked && !hasUrlView) map.jumpTo({ center: linked.at, zoom: 10 })
  }, [map, linked, hasUrlView])

  function pick(found: SearchPick) {
    if (found.type === 'town') {
      flyTo(found.at, 10.5)
      return
    }
    // What was searched for has to be on the map to be shown.
    if (found.type === 'asset')
      setSectors((all) => (all.includes(found.item.sector) ? all : [...all, found.item.sector]))
    if (found.type === 'plant') {
      setLayers((all) => ({ ...all, plants: true }))
      setFuels((all) => (all.includes(found.item.fuel) ? all : [...all, found.item.fuel]))
      if (found.item.phase) setPlanned(true)
    }
    if (found.type === 'substation') setLayers((all) => ({ ...all, substations: true }))
    if (found.type === 'dataCentre') setLayers((all) => ({ ...all, dataCentres: true }))
    select(found)
    flyTo(found.at, 11)
  }

  const out = useMemo(() => (conditions && plants ? plantsOut(conditions, plants) : []), [conditions, plants])
  const nearFire = useMemo(
    () => (conditions && data.lines ? linesNearFire(conditions, data.lines) : []),
    [conditions, data.lines],
  )
  const showFires = () => setLayers((all) => ({ ...all, transmission: true, fires: all.fires || 'auto' }))
  function look(item: PlantOut | LineNearFire) {
    if (item.type === 'plant') {
      pick({ type: 'plant', id: item.id, item: item.item, at: item.item.at })
      return
    }
    showFires()
    // The stretch with the most fire.
    const { at } = item.along.stretches.reduce((most, next) => (next.count > most.count ? next : most))
    select({ type: 'line', id: item.id, item: item.item, at })
    flyTo(at, 9)
  }

  const buckets = useMemo<TimelineBucket[]>(
    () =>
      Array.from({ length: SLOTS }, (_, i) => {
        const start = new Date(2026, 0, 1, 0, i * 30)
        return {
          key: String(i),
          label: slotLabel(i),
          tickLabel: slotLabel(i),
          periodStart: i % 6 === 0,
          start,
          end: new Date(2026, 0, 1, 0, i * 30 + 30),
        }
      }),
    [],
  )
  const totals = useMemo(
    () => new Map(day ? buckets.map(({ key }, i) => [key, totalMw(day, i) / 1000]) : []),
    [day, buckets],
  )

  const counts = day?.counts
  const thinned = zoom < ALL_ZOOM
  const largest = t('largest first', 'maiores primeiro')
  const loading = (key: keyof typeof data) => (data[key] ? undefined : t('Loading…', 'Carregando…'))
  const layerSwitch = (
    key: keyof LayerState,
    name: string,
    description: string,
    color: string,
    shape: 'line' | 'dot',
    status?: string,
  ): MapLayerSwitch => ({
    key,
    name,
    description,
    status: switches[key] === 'auto' && !layers[key] ? t('Zoom in to see', 'Aproxime o mapa') : status,
    visible: !!switches[key],
    // Rimmed, so the pale ones show on a light panel.
    swatch: <MapSwatch color={color} shape={shape} style={shape === 'dot' ? { borderColor: '#737373' } : undefined} />,
    onVisibleChange: (visible) => setLayers((all) => ({ ...all, [key]: visible })),
  })
  const network: MapLayerSwitch[] = [
    layerSwitch('transmission', t('Transmission', 'Transmissão'), t('Lines of 230 kV and more, from EPE', 'Linhas de 230 kV ou mais, da EPE'), '#f1e991', 'line',
      counts && `${num(counts.transmissionKm)} km`),
    layerSwitch('plants', t('Power plants', 'Usinas'), t('ANEEL’s register, 75 kW and up', 'Cadastro da ANEEL, a partir de 75 kW'), FUELS.hydro.color, 'dot',
      counts && num(counts.operating) + (thinned && fuels.length === FUEL_KEYS.length ? `, ${largest}` : '')),
    layerSwitch('substations', t('Substations', 'Subestações'), t('230 kV and more from afar, all of them closer in', 'De longe, a partir de 230 kV; de perto, todas'), '#f5f1c4', 'dot',
      layers.substations ? (loading('substations') ?? num(counts?.substations ?? 0)) : counts && num(counts.substations)),
    layerSwitch('distribution', t('Distribution', 'Distribuição'), t('The distributors’ high-voltage circuits, from ANEEL', 'Circuitos de alta tensão das distribuidoras, da ANEEL'), '#9fb4c8', 'line',
      layers.distribution && !data.distribution ? loading('distribution') : counts && `${num(counts.distributionKm)} km`),
    layerSwitch('dataCentres', 'Data centers', t('The ones OpenStreetMap has: a small part', 'Os que o OpenStreetMap tem: uma pequena parte'), '#ffffff', 'dot',
      counts && num(counts.dataCentres)),
    layerSwitch('motorways', t('Highways', 'Rodovias'), t('Motorways and trunk roads in the basemap', 'Autoestradas e vias principais do mapa-base'), WAY_COLOR.motorways, 'line'),
    layerSwitch('railways', t('Railways', 'Ferrovias'), t('Railways in the basemap', 'Ferrovias do mapa-base'), WAY_COLOR.railways, 'line',
      layers.railways && zoom < RAIL_ZOOM ? t('Zoom in to see', 'Aproxime o mapa') : undefined),
  ] // prettier-ignore
  const around: MapLayerSwitch[] = [
    layerSwitch('fires', t('Fires', 'Fogo'), t('Seen by satellite that day, from INPE. The ones within 2 km of a line come on first.', 'Vistos por satélite no dia, do INPE. Os que estão a até 2 km de uma linha aparecem primeiro.'), FIRE_COLOR, 'dot',
      layers.fires && !data.fires ? loading('fires') : conditions ? `${num(conditions.fires.places)} ${t('places', 'locais')}` : undefined),
    layerSwitch('daylight', t('Day and night', 'Dia e noite'), t('Where the sun is up at the hour shown', 'Onde há sol na hora mostrada'), '#e27042', 'dot'),
  ] // prettier-ignore
  const sectorSwitches: MapLayerSwitch[] = SECTOR_KEYS.map((sector) => ({
    key: sector,
    name: t(...SECTORS[sector].label),
    description: t(...SECTORS[sector].label),
    status: counts && num(counts.sectors[sector]),
    visible: sectors.includes(sector),
    swatch: <MapSwatch color={SECTORS[sector].color} className="rotate-45 rounded-none border-white" />,
    onVisibleChange: (visible) =>
      setSectors((all) => SECTOR_KEYS.filter((key) => (key === sector ? visible : all.includes(key)))),
  }))

  const line = selected?.type === 'line' ? selected.item : null
  const lineDay = useMemo(
    () =>
      line && flow
        ? Array.from({ length: SLOTS }, (_, at) => [at, flowAt(flow, line.row, at)] as const).filter(
            (sample): sample is readonly [number, number] => sample[1] !== null,
          )
        : [],
    [line, flow],
  )
  const lineFire = useMemo(() => {
    const fire = line && selected && conditions?.lines.get(selected.id)
    return fire ? stretchesOf(line, fire) : null
  }, [line, selected, conditions])
  const measured = selected?.type === 'plant' ? conditions?.plants.get(selected.item.id) : undefined
  const output = measured?.output
  /** The whole plant's size, as ONS counts it where it does. */
  const size = measured?.installed ?? (selected?.type === 'plant' ? selected.item.mw : 0)
  const plantDay = useMemo(() => output?.map((mw, hour) => [hour, mw] as const) ?? [], [output])
  const card = selected && !scene && cardFor(selected, words, { flow: data.flow, slot, conditions, lines })
  const details = card && (
    <>
      {card.figure && <p className="mt-2 text-2xl font-semibold tabular-nums leading-tight">{card.figure}</p>}
      {lineDay.length > 1 && (
        <>
          <OutlookChart
            className="mt-3"
            series={lineDay}
            // Filled from zero, so a line that turns round shows it.
            band={lineDay.map(([at, mw]) => [at, Math.min(0, mw), Math.max(0, mw)] as const)}
            label={t('Scheduled power over the day', 'Potência programada no dia')}
            seriesLabel={t('Scheduled', 'Programado')}
            unit="MW"
            height={72}
            time={slot}
            // The snapshot is one day's programme, so it has no present to mark.
            now={-1}
            formatTime={(at) => slotLabel(Math.min(SLOTS - 1, Math.round(at)))}
            formatValue={(value) => num(value, 0)}
            onTimeChange={(at) => setSlot(Math.min(SLOTS - 1, Math.round(at)))}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            {t('Scheduled, not measured.', 'Programado, não medido.')}{' '}
            {lineDay.some(([, mw]) => mw < 0) &&
              lineDay.some(([, mw]) => mw > 0) &&
              t('Below zero it runs the other way.', 'Abaixo de zero, o fluxo se inverte.')}
          </p>
        </>
      )}
      {conditions && plantDay.length > 1 && (
        <>
          <OutlookChart
            className="mt-3"
            series={plantDay}
            band={plantDay.map(([hour, mw]) => [hour, 0, mw] as const)}
            label={t('Power made over the day', 'Geração ao longo do dia')}
            unit="MW"
            height={72}
            threshold={{ value: size, label: `${t('Full size', 'Capacidade')} ${num(size, 0)} MW` }}
            // Another day than the timeline's, so the clock stays out of it.
            time={-1}
            now={-1}
            formatTime={(hour) => slotLabel(Math.min(23, Math.max(0, Math.round(hour))) * 2)}
            formatValue={(value) => num(value, 0)}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            {t('What it made on', 'O que gerou em')} {date(conditions.plantDate)},{' '}
            {t('measured by ONS', 'medido pelo ONS')}.
          </p>
        </>
      )}
      {lineFire && selected && (
        <LineFires
          key={selected.id}
          along={lineFire}
          onGo={(at) => {
            showFires()
            flyTo(at, 10.5)
          }}
        />
      )}
      <KeyValueRows
        // The chart says the hour already.
        rows={lineDay.length > 1 ? card.rows.filter(({ label }) => label !== t('Hour', 'Hora')) : card.rows}
        variant="divided"
        className="mt-2"
      />
      {card.note && <p className="mt-2 text-xs text-muted-foreground">{card.note}</p>}
      {card.link && (
        <a
          href={card.link.href}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-block text-xs font-medium underline underline-offset-2"
        >
          {t('See it on', 'Ver no')} {card.link.label}
        </a>
      )}
    </>
  )
  const cardKey = selected ? `${selected.type}-${selected.id}` : ''

  const total = day && totalMw(day, slot)
  const sidebar = (
    <MapSidebarShell
      title={t('Brazil infrastructure', 'Infraestrutura do Brasil')}
      subtitle={t('Power, large assets and transport', 'Energia, grandes ativos e transportes')}
      icon={Zap}
      back={<DevLibraryBackLink />}
      actions={
        <SegmentedControl
          size="sm"
          fullWidth={false}
          label={t('Language', 'Idioma')}
          options={[
            { value: 'en', label: 'EN', title: 'English' },
            { value: 'pt', label: 'PT', title: 'Português' },
          ]}
          value={language}
          onChange={(value) => change('lang', value === 'pt' ? 'pt' : null)}
        />
      }
    >
      <SidebarSection>
        <PlaceSearch data={data} onOpen={() => setSearching(true)} onPick={pick} />
        <Button type="button" size="sm" className="mt-3 w-full" disabled={!scenes.length} onClick={() => tell(0)}>
          <Clapperboard />
          {t('Watch the day', 'Assistir ao dia')}
        </Button>
        {data.failed && (
          <InlineAlert
            tone="error"
            className="mt-3"
            title={t('Some of the map could not be loaded', 'Parte do mapa não pôde ser carregada')}
          >
            <Button type="button" size="xs" variant="outline" className="mt-1" onClick={data.retry}>
              {t('Try again', 'Tentar de novo')}
            </Button>
          </InlineAlert>
        )}
      </SidebarSection>
      {conditions && out.length > 0 && nearFire.length > 0 && (
        <SidebarSection title={t('Outages and fire', 'Paradas e fogo')}>
          <GridDay conditions={conditions} plants={out} lines={nearFire} selected={selected} onPick={look} />
        </SidebarSection>
      )}
      <SidebarSection title={t('Layers', 'Camadas')}>
        <ul aria-label={t('Map layers', 'Camadas do mapa')} className="rounded-md border p-1">
          <LayerSwitchGroup
            name={t('Network and routes', 'Rede e vias')}
            icon={<UtilityPole className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
            layers={network}
          />
          <LayerSwitchGroup
            name={t('Large assets', 'Grandes ativos')}
            icon={<Factory className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
            layers={sectorSwitches}
          />
          <LayerSwitchGroup
            name={t('Around the grid', 'Em volta da rede')}
            icon={<CloudSun className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
            layers={around}
          />
          <BaseMapGroup
            basemap={{
              value: basemap,
              options: IMAGERY_BASEMAPS.map((option) => ({
                ...option,
                name: option.value === 'satellite' ? t('Satellite', 'Satélite') : t('Dark map', 'Mapa escuro'),
              })),
              onChange: (value) => setBasemap(value as ImageryBasemap),
            }}
          />
        </ul>
      </SidebarSection>
      <SidebarSection title={t('Colour lines by', 'Linhas por')}>
        <SegmentedControl
          label={t('Colour lines by', 'Linhas por')}
          options={[
            { value: 'flow', label: t('Power flow', 'Fluxo') },
            { value: 'voltage', label: t('Voltage', 'Tensão') },
          ]}
          value={mode}
          onChange={setMode}
        />
      </SidebarSection>
      <SidebarSection title={t('Power plants', 'Usinas')}>
        <FilterChipGroup
          items={FUEL_KEYS.map((fuel) => ({ value: fuel, label: t(...FUELS[fuel].label), color: FUELS[fuel].color }))}
          selectedValues={fuels}
          onToggle={(fuel) =>
            setFuels((all) => (all.includes(fuel) ? all.filter((other) => other !== fuel) : [...all, fuel]))
          }
        />
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm touch:min-h-11">
          <input
            type="checkbox"
            checked={planned}
            onChange={(event) => setPlanned(event.target.checked)}
            className="size-4 accent-primary"
          />
          {t('Include works and licences', 'Incluir obras e outorgas')}
        </label>
      </SidebarSection>
      {day && (
        <SidebarSection
          title={`${t('Generation at', 'Geração às')} ${slotLabel(slot)}`}
          subtitle={`${date(day.date)}, ${t('scheduled by ONS', 'programada pelo ONS')}`}
        >
          <ShareBars
            aria-label={t('Generation by source', 'Geração por fonte')}
            max={Math.max(...GENERATION_ORDER.flatMap((source) => day.generation[source])) / 1000}
            formatValue={(value) => `${num(value, 1)} GW`}
            labelWidth="7rem"
            items={GENERATION_ORDER.map((source) => ({
              key: source,
              label: t(...GENERATION[source].label),
              values: [day.generation[source][slot] / 1000],
            }))}
          />
          <KeyValueRows
            className="mt-3"
            rows={[
              {
                label: t('Marginal cost, Southeast', 'Custo marginal, Sudeste'),
                value: `${words.price(day.marginalCost[slot])}/MWh`,
              },
            ]}
          />
        </SidebarSection>
      )}
      <CollapsibleSection label={t('Sources and limits', 'Fontes e limites')} defaultOpen={false}>
        <div className="space-y-2 text-xs leading-5 text-muted-foreground">
          <p>
            {t(
              'Line flows are the day-ahead programme of the national grid operator (ONS), not measurements. A line’s width is its MW and its colour the share of its rating.',
              'O fluxo das linhas é a programação do dia feita pelo ONS, não uma medição. A largura da linha é a potência em MW e a cor, a parcela da capacidade.',
            )}
          </p>
          <p>
            {t(
              'Lines, flows, substations and distribution circuits: EPE and ONS (CC BY) and ANEEL (ODbL), as compiled by ',
              'Linhas, fluxos, subestações e circuitos de distribuição: EPE e ONS (CC BY) e ANEEL (ODbL), compilados por ',
            )}
            <a
              className="underline underline-offset-2"
              href="https://infraestruturabrasil.com.br/sobre/"
              target="_blank"
              rel="noreferrer"
            >
              Infraestrutura Brasil, do Daily Journal
            </a>
            .
          </p>
          <p>
            {t(
              'Plants: ANEEL SIGA (ODbL). Generation, marginal cost, plants’ output and availability, reservoirs: ONS (CC BY). Fires: INPE, Banco de Dados de Queimadas. Oil, gas and ethanol: ANP. Ports, airports, mines and other plants: Wikidata (CC0). Data centres, roads and railways: © OpenStreetMap contributors (ODbL). Boundaries: IBGE.',
              'Usinas: SIGA/ANEEL (ODbL). Geração, custo marginal, produção e disponibilidade das usinas, reservatórios: ONS (CC BY). Fogo: INPE, Banco de Dados de Queimadas. Petróleo, gás e etanol: ANP. Portos, aeroportos, minas e outras fábricas: Wikidata (CC0). Data centers, rodovias e ferrovias: © colaboradores do OpenStreetMap (ODbL). Limites: IBGE.',
            )}
          </p>
          <p>
            {t(
              'The large assets are chosen by rules from open registers, so mines and factories are far from complete.',
              'Os grandes ativos são escolhidos por regras em cadastros abertos; minas e fábricas estão longe de completas.',
            )}
          </p>
        </div>
      </CollapsibleSection>
    </MapSidebarShell>
  )

  return (
    <LanguageContext.Provider value={language}>
      <MapSectionLayout
        sidebar={sidebar}
        mobileInitialSheetState="collapsed"
        mobilePeekTitle={t('Brazil infrastructure', 'Infraestrutura do Brasil')}
        mobilePeekSubtitle={t('Search, layers and sources', 'Busca, camadas e fontes')}
      >
        <div className="absolute inset-0" lang={language === 'pt' ? 'pt-BR' : undefined}>
          <PgMap
            // The lines and their dashes are drawn for a dark ground, whatever the app's theme.
            theme="dark"
            {...(hasUrlView
              ? { center: view.initialView.center, zoom: view.initialView.zoom }
              : { bounds: BRAZIL, fitBoundsOptions: { padding: 24 } })}
            minZoom={2}
            maxZoom={18}
            maxPitch={75}
            onMapCreate={setMap}
            onViewportChange={(viewport) => {
              view.onViewportChange(viewport)
              setZoom(viewport.zoom)
              setClosest((before) => Math.max(before, viewport.zoom))
            }}
            controls={<MapControls showZoom={!isMobile} showCompass={!isMobile} draggableCompass />}
          >
            <SatelliteImagery visible={basemap === 'satellite'} />
            <BrazilMap
              data={data}
              layers={scene ? STORY_LAYERS : layers}
              substationsAsked={switches.substations === true}
              firesAsked={switches.fires === true}
              sectors={scene ? NO_SECTORS : sectors}
              fuels={fuels}
              planned={planned}
              mode={scene ? 'flow' : mode}
              scene={scene}
              slot={slot}
              selected={selected}
              onSelect={select}
            />
            {layers.transmission && !scene && (
              <MapLegendPanel
                title={mode === 'flow' ? t('Line loading', 'Carregamento') : t('Voltage', 'Tensão')}
                width="fit"
                collapsible
                defaultCollapsed="mobile"
              >
                <div className="max-w-52 space-y-1.5">
                  {/* The lines are pale, for the imagery, so in the key each has a dark rim to show on a light panel. */}
                  <div className="[&_[role=listitem]>span]:h-1 [&_[role=listitem]>span]:ring-1 [&_[role=listitem]>span]:ring-neutral-600">
                    <MapKey
                      legend={{
                        title: t('Transmission lines', 'Linhas de transmissão'),
                        items: (mode === 'flow' ? LOADINGS : VOLTAGES).map(({ color, label }) => ({
                          color,
                          label: t(...label),
                          shape: 'line',
                        })),
                      }}
                    />
                  </div>
                  <MapKey
                    legend={{
                      title: t('Marks', 'Marcas'),
                      items: [
                        ...(layers.plants && conditions
                          ? [
                              {
                                color: OUT_COLOR,
                                shape: 'dot' as const,
                                label: t('Dial: share of a plant out', 'Mostrador: parte da usina fora'),
                              },
                            ]
                          : []),
                        ...(layers.fires
                          ? [
                              {
                                color: FIRE_COLOR,
                                shape: 'line' as const,
                                label: t('Glow: fire within 2 km', 'Brilho: fogo a até 2 km'),
                              },
                              {
                                color: HEAT[0].color,
                                shape: 'square' as const,
                                label: t('Fire seen, paler where more', 'Fogo visto, mais claro onde há mais'),
                              },
                            ]
                          : []),
                      ],
                    }}
                  />
                  {mode === 'flow' && (
                    <p className="text-xs text-muted-foreground">
                      {t('Width is MW. Scheduled, not measured.', 'Largura em MW. Programado, não medido.')}
                      {thinned && ' ' + t('Zoom in for more.', 'Aproxime para ver mais.')}
                    </p>
                  )}
                </div>
              </MapLegendPanel>
            )}
            <MapTimeline
              buckets={buckets}
              value={slot}
              onValueChange={(next) => {
                setRunning(false)
                setSlot(next)
              }}
              values={totals}
              formatValue={(value) => num(value, 1)}
              valueLabel="GW"
              label={t('Half-hour of the day', 'Meia hora do dia')}
              speeds={SPEEDS}
              playing={playing}
              onPlayingChange={(next) => {
                setRunning(false)
                setPlaying(next)
              }}
              loop
              className={isMobile ? ONE_ROW : undefined}
              summary={
                day &&
                total !== null &&
                (isMobile ? (
                  `${num(total / 1000, 1)} GW`
                ) : (
                  <span>
                    {date(day.date)} · {t('marginal cost', 'custo marginal')} {words.price(day.marginalCost[slot])}/MWh{' '}
                    {t('in the Southeast', 'no Sudeste')}
                  </span>
                ))
              }
            />
            {scene && (
              <DayStoryCard
                scenes={scenes}
                index={sceneIndex}
                slot={slot}
                onIndex={tell}
                onReplay={() => {
                  setRunning(false)
                  setPlaying(false)
                  requestAnimationFrame(() => setRunning(true))
                }}
                onClose={() => tell(null)}
              />
            )}
            {!scene && !card && scenes.length > 0 && (
              <MapOverlay position="top-left" clearChrome className="p-0">
                <Button type="button" variant="ghost" size="sm" onClick={() => tell(0)}>
                  <Clapperboard />
                  {t('Watch the day', 'Assistir ao dia')}
                </Button>
              </MapOverlay>
            )}
            {card && (
              <ResponsiveFeatureDetail
                popup={
                  <MapOverlay position="top-left" className="ml-7 w-72 p-0">
                    <SelectedItemCard
                      className="border-0"
                      eyebrow={
                        <span className="flex items-center gap-1.5">
                          <MapSwatch color={card.color} shape="dot" />
                          {card.subtitle}
                        </span>
                      }
                      title={<span className="text-sm">{card.title}</span>}
                      onClear={() => select(null)}
                      clearLabel={t('Close', 'Fechar')}
                    >
                      {details}
                    </SelectedItemCard>
                  </MapOverlay>
                }
                card={
                  <MobileFeatureCard
                    cardKey={cardKey}
                    title={card.title}
                    subtitle={card.subtitle}
                    onClose={() => select(null)}
                  >
                    {details}
                  </MobileFeatureCard>
                }
              />
            )}
          </PgMap>
        </div>
      </MapSectionLayout>
    </LanguageContext.Provider>
  )
}
