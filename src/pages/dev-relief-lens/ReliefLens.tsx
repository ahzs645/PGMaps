import { useAtom } from '@effect/atom-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Box, Crosshair, Eye, Ruler, Search, Spline, Sun } from 'lucide-react'
import { RELIEF_PRESETS, reliefViewInfo } from '@pgmaps/geo-toolkit/terrain/relief'
import { reliefMeasureKey } from '@pgmaps/geo-toolkit/terrain/relief-params'
import { MapLens, type LensView } from '@pgmaps/geo-toolkit/map/map-lens'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { GalleryIdentifyClicks } from '@/components/layer-gallery/GalleryIdentifyClicks'
import { GalleryLayerGroup } from '@/components/layer-gallery/GalleryLayerGroup'
import { GalleryMapLayers, type GalleryAnchor } from '@/components/layer-gallery/GalleryMapLayers'
import { LayerGalleryDialog } from '@/components/layer-gallery/LayerGalleryDialog'
import { useGalleryIdentify } from '@/components/layer-gallery/useGalleryIdentify'
import { useLayerGallery } from '@/components/layer-gallery/useLayerGallery'
import { Button } from '@/components/ui/button'
import { Map, MapControls, MapScaleBar, type MapRef } from '@/components/ui/map'
import { MapGoTo } from '@/components/ui/map-go-to'
import { useReliefStretch } from '@/components/ui/map-layers'
import {
  InlineAlert,
  MapLegendPanel,
  MapLegendSection,
  MapSidebarShell,
  SidebarSection,
} from '@/components/ui/map-panels'
import { useMapContextMenuActions, type MapContextMenuAction } from '@/components/ui/map-context-menu'
import { MapDrawCapture } from '@/pages/dev-forestry/MapDrawCapture'
import { MapPageKeyBindings, type MapPageKey } from '@/components/ui/map-page-keys'
import { MapRelief, ReliefLegend } from '@/components/ui/map-relief'
import {
  MapBasemapControl,
  SatelliteImagery,
  IMAGERY_BASEMAPS,
  useStoredImageryBasemap,
} from '@/components/ui/map-satellite-imagery'
import { useMapViewUrlState } from '@/components/ui/map-url-state'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import {
  applyPreset,
  changeSettings,
  encodeReliefLens,
  flipLight,
  lookInUse,
  RELIEF_LENS_PARAM,
  takeGround,
  takeRange,
} from '@/features/relief-lens/reliefLensState'
import { firstSymbolLayerId } from '@/lib/layerGallery/order'
import { placeZoom } from '@/lib/geo/placeSearch'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { useClearOfSheets } from '@/components/map/useClearOfSheets'
import { useIsMobile } from '@pgmaps/geo-toolkit/workspace/useIsMobile'
import { ReliefLookSection, ReliefViewSection, ReliefWaterSection } from './ReliefControls'
import { SectionLayers, SectionPanel, useSectionTool } from './SectionTool'
import { LandformLayers, LandformPanel, useLandformTool } from './LandformTool'
import { SkylineLayers, SkylinePanel, SkylineSection, usePickingEscape, useSkylineTool } from './SkylineTool'
import { lensAtom } from './state/lens'
import { useSettled } from './useSettled'

/** The cutbanks of the Nechako at Prince George: terraces, old channels, slumps and roads together. */
const FIRST_VIEW = { center: [-122.767, 53.9285] as [number, number], zoom: 14.4 }
/** three.js, only once a block is asked for. */
const BlockDialog = lazy(() => import('./BlockDialog'))

const GALLERY_ANCHOR: GalleryAnchor = (layers) => firstSymbolLayerId(layers)

/** Metres across one cell of a 512-pixel tile. */
const cellMetres = (zoom: number, latitude: number) =>
  (40_075_016.686 * Math.cos((latitude * Math.PI) / 180)) / (512 * 2 ** zoom)

/** What the tool in hand is about stays in view above a phone's sheet. */
function ClearOfSheets({ target }: { target: { lng: number; lat: number } | null }) {
  useClearOfSheets(target)
  return null
}

function ContextActions({ actions }: { actions: readonly MapContextMenuAction[] }) {
  useMapContextMenuActions(actions)
  return null
}

export default function ReliefLens() {
  const [state, setState] = useAtom(lensAtom)
  const mobile = useIsMobile()
  const quality = mobile ? 'light' : 'full'
  const mapRef = useRef<MapRef>(null)
  const [basemap, setBasemap] = useStoredImageryBasemap('pgmaps-relief-lens-basemap')
  const { initialView, onViewportChange } = useMapViewUrlState({ defaultView: FIRST_VIEW, minZoom: 3 })

  // The address bar follows the controls (the link itself was read in `index.tsx`).
  const [, setSearchParams] = useSearchParams()
  const link = encodeReliefLens(useSettled(state, 350))
  const setParams = useRef(setSearchParams)
  useEffect(() => {
    setParams.current = setSearchParams
  })
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get(RELIEF_LENS_PARAM) === link) return
    if (link) params.set(RELIEF_LENS_PARAM, link)
    else params.delete(RELIEF_LENS_PARAM)
    setParams.current(params, { replace: true })
  }, [link])

  const { mode, settings } = state
  const drawn = useSettled(settings, 120)
  const info = reliefViewInfo(settings.view)
  const [lensView, setLensView] = useState<LensView | null>(null)
  const [mapView, setMapView] = useState<LensView | null>(null)
  const shown = mode === 'lens' ? lensView : mapView
  const area = useMemo(
    () => (shown && shown.zoom >= 9.5 ? { bounds: shown.bounds, zoom: shown.zoom, round: mode === 'lens' } : null),
    [shown, mode],
  )
  const { answer, failed } = useReliefStretch({ dem: MAPTERHORN_DEM, settings: drawn, quality, area })
  const current = answer?.key === reliefMeasureKey(settings, quality) ? answer.stretch : null
  const measured = current?.range
  const { view } = settings
  const { autoContrast } = state
  useEffect(() => {
    if (autoContrast && measured) setState((now) => takeRange(now, view, measured))
  }, [autoContrast, measured, view, setState])
  const ground = current?.ground ?? null
  useEffect(() => {
    if (ground) setState((now) => takeGround(now, ground))
  }, [ground, setState])
  const look = useMemo(() => lookInUse(state), [state])
  const drawnLook = useSettled(look, 120)
  // A view and its colours change together: never one view's values on another's ramp.
  const picture = drawn.view === settings.view ? { settings: drawn, look: drawnLook } : { settings, look }
  const relief = <MapRelief {...picture} quality={quality} opacity={state.opacity} minZoom={10} handoffNote={false} />

  const section = useSectionTool()
  const { sketch } = section
  const drawing = sketch.state.mode !== 'idle'
  const skyline = useSkylineTool()
  const { standAt } = skyline
  const landform = useLandformTool()
  const { measureAt } = landform
  usePickingEscape(skyline)
  const menu = useMemo<MapContextMenuAction[]>(
    () => [
      {
        id: 'relief-skyline',
        label: 'Skyline from here',
        icon: Eye,
        onSelect: ({ lng, lat }) => standAt({ lng, lat }),
      },
      {
        id: 'relief-measure',
        label: 'Measure this ground',
        icon: Ruler,
        onSelect: ({ lng, lat }) => measureAt({ lng, lat }),
      },
    ],
    [standAt, measureAt],
  )
  const gallery = useLayerGallery('relief-lens')
  const [controlsUp, setControlsUp] = useState(false)
  // A phone's sheet leaves the map too short for the legend as well as the lens and the map's buttons.
  const short = mobile && (controlsUp || drawing || landform.open || skyline.open)
  const [blockOpen, setBlockOpen] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const identify = useGalleryIdentify(gallery.entries)
  // A line being drawn takes the map's clicks: *What's here?* stands down for it.
  const { active: identifying, setActive: setIdentifying } = identify
  useEffect(() => {
    if (drawing && identifying) setIdentifying(false)
  }, [drawing, identifying, setIdentifying])
  const reference = (
    <GalleryMapLayers
      entries={gallery.entries}
      prefix="relief-gallery-"
      anchor={GALLERY_ANCHOR}
      onPick={identify.takePick}
    />
  )
  const startSection = sketch.start
  const keys = useMemo<MapPageKey[]>(
    () => [
      ...RELIEF_PRESETS.map((preset, index) => ({
        key: String(index + 1),
        action: preset.label,
        run: () => setState((now) => applyPreset(now, preset)),
      })),
      { key: 'L', action: 'Light from the other side', run: () => setState(flipLight) },
      {
        key: 'F',
        action: 'Lens or whole map',
        run: () => setState((now) => ({ ...now, mode: now.mode === 'lens' ? 'map' : 'lens' })),
      },
      { key: 'C', action: 'Bring lens back', run: () => setState((now) => ({ ...now, place: null })) },
      { key: 'P', action: 'Draw a cross-section', run: () => startSection('line') },
    ],
    [setState, startSection],
  )

  const recentre = useCallback(() => setState((now) => ({ ...now, place: null })), [setState])
  const tooFar = shown !== null && shown.zoom < 9.5
  const coarser = current && current.demZoom < current.wantedZoom ? current : null

  const sidebar = (
    <MapSidebarShell
      title="Relief lens"
      subtitle="Bare ground, fifteen ways"
      icon={Search}
      iconClassName="bg-emerald-700 text-white"
    >
      <SidebarSection title="Go to">
        <MapGoTo
          onGo={(place) =>
            mapRef.current?.flyTo({ center: [place.lng, place.lat], zoom: placeZoom(place), essential: true })
          }
        />
      </SidebarSection>
      <ReliefViewSection state={state} change={setState} />
      <SidebarSection title="Lens" className="space-y-3">
        <SegmentedControl
          label="Where the relief is drawn"
          options={[
            { value: 'lens', label: 'Lens' },
            { value: 'map', label: 'Whole map' },
          ]}
          value={mode}
          onChange={(value) => setState((now) => ({ ...now, mode: value as typeof mode }))}
        />
        {mode === 'lens' && (
          <>
            <p className="text-xs text-muted-foreground">
              Drag the rim to move the lens and the corner to resize it. The map under it moves as usual.
            </p>
            <Button size="sm" variant="outline" onClick={recentre}>
              <Crosshair size={14} /> Bring lens back
            </Button>
          </>
        )}
        <NumericRangeField
          label="Opacity"
          value={state.opacity}
          min={0.2}
          max={1}
          step={0.05}
          display={`${Math.round(state.opacity * 100)}%`}
          onChange={(opacity) => setState((now) => ({ ...now, opacity }))}
        />
      </SidebarSection>
      <ReliefLookSection state={state} change={setState} />
      <ReliefWaterSection state={state} change={setState} ground={ground} />
      <SidebarSection title="Look closer">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" aria-pressed={drawing} onClick={() => sketch.start('line')}>
            <Spline size={14} /> Cross-section
          </Button>
          <Button
            size="sm"
            variant="outline"
            aria-pressed={landform.open}
            onClick={landform.open ? landform.close : landform.start}
          >
            <Ruler size={14} /> Measure
          </Button>
          <Button size="sm" variant="outline" disabled={!shown || tooFar} onClick={() => setBlockOpen(true)}>
            <Box size={14} /> 3D block
          </Button>
          <Button
            size="sm"
            variant="outline"
            aria-pressed={skyline.open}
            disabled={!shown}
            onClick={() => (skyline.open ? skyline.close() : shown && standAt(shown.center))}
          >
            <Eye size={14} /> Skyline
          </Button>
        </div>
      </SidebarSection>
      {skyline.open && <SkylineSection tool={skyline} lensCenter={shown?.center ?? null} />}
      <SidebarSection title="Reference layers">
        <ul>
          <GalleryLayerGroup
            gallery={{
              state: gallery,
              identify,
              identifyDisabled: drawing ? 'The cross-section has the map’s clicks.' : undefined,
              onBrowse: () => setGalleryOpen(true),
            }}
            title="Reference layers from the layer gallery, drawn over the relief"
            testId="relief-gallery-layers"
          />
        </ul>
      </SidebarSection>
      <SidebarSection title="About the ground" className="space-y-2">
        {current?.ground && shown && (
          <p className="text-xs text-muted-foreground" data-testid="relief-ground">
            {current.ground[0].toFixed(0)}–{current.ground[1].toFixed(0)} m above sea level here, from cells about{' '}
            {cellMetres(current.demZoom, shown.center.lat).toFixed(1)} m across.
          </p>
        )}
        {failed && <InlineAlert tone="warning">The ground could not be read. Move the map to try again.</InlineAlert>}
        <p className="text-xs text-muted-foreground">
          Trees and buildings are taken off where LiDAR was flown. Elsewhere the ground is coarser and can hold
          treetops. A shape in the relief is not proof of what made it.
        </p>
      </SidebarSection>
    </MapSidebarShell>
  )

  return (
    <MapSectionLayout
      sidebar={sidebar}
      mobilePeekTitle="Relief lens"
      mobilePeekSubtitle={info.label}
      onMobileSheetStateChange={(sheet) => setControlsUp(sheet !== 'collapsed')}
    >
      <Map
        ref={mapRef}
        center={initialView.center}
        zoom={initialView.zoom}
        minZoom={3}
        maxZoom={19}
        onViewportChange={onViewportChange}
        onMoveEnd={({ center: [lng, lat], zoom, bounds }) => setMapView({ center: { lng, lat }, zoom, bounds })}
        controls={
          <MapControls showZoom showCompass showLocate>
            <MapBasemapControl value={basemap} onChange={setBasemap} choices={IMAGERY_BASEMAPS} />
          </MapControls>
        }
      >
        <MapScaleBar />
        <ClearOfSheets target={drawing ? null : skyline.open ? skyline.observer : landform.point} />
        <SatelliteImagery visible={basemap === 'satellite'} />
        <MapPageKeyBindings group="Relief lens" keys={keys} />
        {mode === 'map' && relief}
        {reference}
        {identify.active && <GalleryIdentifyClicks identify={identify} />}
        <SectionLayers {...section} />
        <ContextActions actions={menu} />
        <SkylineLayers tool={skyline} />
        <MapDrawCapture
          active={skyline.picking || (landform.open && !drawing)}
          onPoint={([lng, lat]) => (skyline.picking ? standAt : measureAt)({ lng, lat })}
        />
        <LandformLayers tool={landform} />
        {mode === 'lens' && (
          <MapLens
            label="Relief lens"
            place={state.place}
            onPlaceChange={(place) => setState((now) => ({ ...now, place }))}
            onView={setLensView}
            dial={
              info.settings.includes('sunAzimuth')
                ? {
                    degrees: settings.sunAzimuth,
                    label: 'Light direction',
                    icon: <Sun size={16} />,
                    onChange: (sunAzimuth) => setState((now) => changeSettings(now, { sunAzimuth })),
                  }
                : undefined
            }
          >
            {relief}
            {reference}
            <SectionLayers {...section} inLens />
            <SkylineLayers tool={skyline} dot />
            <LandformLayers tool={landform} />
          </MapLens>
        )}
      </Map>
      {drawing && <SectionPanel {...section} onClose={sketch.clear} />}
      {landform.open && !drawing && !skyline.open && (
        <LandformPanel tool={landform} onFlipLight={() => setState(flipLight)} />
      )}
      {skyline.open && !drawing && <SkylinePanel tool={skyline} />}
      {blockOpen && shown && (
        <Suspense>
          <BlockDialog center={shown.center} state={state} quality={quality} onClose={() => setBlockOpen(false)} />
        </Suspense>
      )}
      <LayerGalleryDialog
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        gallery={gallery}
        note="They are drawn over the relief, for reference only."
      />
      {!short && (
        <MapLegendPanel title={info.label} collapsible defaultCollapsed="mobile">
          <MapLegendSection>
            <ReliefLegend settings={settings} look={look} />
          </MapLegendSection>
          {tooFar && <InlineAlert tone="info">Zoom in to see the relief.</InlineAlert>}
          {coarser && shown && (
            <InlineAlert tone="info">
              Coarser ground here: cells about {cellMetres(coarser.demZoom, shown.center.lat).toFixed(0)} m across.
            </InlineAlert>
          )}
          <p
            className="text-2xs text-muted-foreground [&_a]:underline"
            // The constant credit of `MAPTERHORN_DEM`; the lens' own map has no room for one.
            dangerouslySetInnerHTML={{ __html: `Ground: ${MAPTERHORN_DEM.attribution}` }}
          />
        </MapLegendPanel>
      )}
    </MapSectionLayout>
  )
}
