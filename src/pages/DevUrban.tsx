import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { Building2, Redo2, Undo2, X } from 'lucide-react'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { Button } from '@/components/ui/button'
import type { MapRef } from '@/components/ui/map'
import { InlineAlert, MapSidebarShell } from '@/components/ui/map-panels'
import { TabBar } from '@/components/ui/tab-bar'
import { formatArea, formatNumber } from '@/lib/format'
import { ToolState } from '@/lib/state/web/ToolState'
import { useUndoKeys } from '@/lib/undoKeys'
import { useAccess } from './dev-urban/access'
import { useConstraints } from './dev-urban/constraints'
import { Display } from './dev-urban/Display'
import { ProjectFiles } from './dev-urban/Files'
import { useLandform } from './dev-urban/landform'
import { panelTarget, type PanelKey } from './dev-urban/panels'
import { PlanPanel } from './dev-urban/plan'
import type { StudioProject } from './dev-urban/project'
import { BuildingGrowth } from './dev-urban/scan/BuildingGrowth'
import type { ComparisonArea } from './dev-urban/scan/areas'
import { ScanPanel } from './dev-urban/scan'
import { useServices } from './dev-urban/services'
import { useSightlines } from './dev-urban/sightlines'
import { useDrawing } from './dev-urban/site'
import { useStreet } from './dev-urban/street'
import { StudioMap, frameGeometry } from './dev-urban/StudioMap'
import { CorridorPanel, StudyArea } from './dev-urban/StudyControls'
import { inventoryNote } from './dev-urban/study'
import { defaultLayers, type Basemap } from './dev-urban/style'
import { useSun } from './dev-urban/sun'
import { StudioTools } from './dev-urban/Tools'
import type { ColorMode, SelectBuilding, StartDraw } from './dev-urban/types'
import { useDraft } from './dev-urban/useDraft'
import { useStudio } from './dev-urban/useStudio'
import { useZoning } from './dev-urban/zoning'
import { urbanViews, type UrbanView } from './dev-urban/views'

const shortLabel = { plan: 'Plan', scan: 'Scan', street: 'Street', landform: 'Landform' }
const tabs = urbanViews.map(({ value, label, icon }) => ({ value, icon, ariaLabel: label, label: shortLabel[value] }))

export default function DevUrban() {
  return (
    <ToolState>
      <UrbanStudio />
    </ToolState>
  )
}

/** One editable project for all four views. The URL selects a view, never a local file. */
function UrbanStudio() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const { view: requestedView, panel: target } = panelTarget(params)
  const current = urbanViews.find((item) => item.value === requestedView) ?? urbanViews[0]
  const view = current.value
  // Keep a visited map and its camera while the street profile is being edited.
  // A direct link to the street editor needn't initialise a WebGL context.
  const [visitedMap, setVisitedMap] = useState(view !== 'street')
  if (!visitedMap && view !== 'street') setVisitedMap(true)
  const studio = useStudio(visitedMap)
  const { study, scenario, context, unavailable, loading } = studio
  const { start, cancel, active, layers, controls } = useDrawing()
  const mapRef = useRef<MapRef>(null)
  const panel = useRef<HTMLFieldSetElement>(null)
  const [width, setWidth] = useState(380)
  const [sheet, setSheet] = useState<'collapsed' | 'half' | 'full'>('collapsed')
  const [snap, setSnap] = useState<{ to: 'collapsed' | 'half'; key: number }>({ to: 'collapsed', key: 0 })
  const [show, setShow] = useState(defaultLayers)
  const [opacity, setOpacity] = useState(90)
  const [basemap, setBasemap] = useState<Basemap>('local')
  const [colorMode, setColorMode] = useState<ColorMode>('height')
  const [areas, setAreas] = useState<ComparisonArea[]>([])
  const [name, setName] = useState('Site study')
  const [baseline, setBaseline] = useState(false)
  const [selection, setSelection] = useState<string | null>(null)
  const [focus, setFocus] = useState<{ id: string } | null>(null)
  const buildings = baseline ? study.baseline : study.proposed
  const selected = buildings.find((building) => building.id === selection)

  function changeView(next: UrbanView, tool?: PanelKey) {
    if (next === view && !tool && !target) return
    cancel()
    const updated = new URLSearchParams(params)
    updated.set('view', next)
    if (tool) updated.set('tool', tool)
    else updated.delete('tool')
    setParams(updated)
  }

  useLayoutEffect(() => {
    const scroll = panel.current?.closest('[data-map-sidebar-scroll]')
    if (scroll) scroll.scrollTop = 0
  }, [view])

  // Use each section's normal toggle so controlled tools and file lists initialise
  // exactly as they do on a click. Terrain controls mount after the surface loads.
  // A quick Back can reuse the previous history key before the intermediate
  // view mounts. Each visit still has a distinct router location.
  const openedAt = useRef<typeof location | undefined>(undefined)
  useEffect(() => {
    const root = panel.current
    if (!root || !target || loading || active || openedAt.current === location) return
    const reveal = () => {
      const button = root.querySelector<HTMLButtonElement>(`[data-studio-panel="${target}"]`)
      if (!button) return false
      openedAt.current = location
      if (button.getAttribute('aria-expanded') === 'false') button.click()
      setSnap((prev) => ({ to: 'half', key: prev.key + 1 }))
      button.focus({ preventScroll: true })
      const scroll = root.closest('[data-map-sidebar-scroll]')
      if (scroll) scroll.scrollTop += button.getBoundingClientRect().top - scroll.getBoundingClientRect().top
      return true
    }
    const observer = new MutationObserver(() => {
      if (reveal()) observer.disconnect()
    })
    const frame = requestAnimationFrame(() => {
      if (!reveal()) observer.observe(root, { childList: true, subtree: true })
    })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [active, loading, location, target])

  useEffect(() => {
    window.addEventListener('popstate', cancel)
    return () => window.removeEventListener('popstate', cancel)
  }, [cancel])

  const onDraw = useCallback<StartDraw>(
    (request) => {
      start(request)
      setSnap((prev) => ({ to: 'collapsed', key: prev.key + 1 }))
    },
    [start],
  )

  const select: SelectBuilding = (id, zoom) => {
    setSelection(id)
    // Resolve the id after the edit so newly added and restored footprints can be framed too.
    setFocus(zoom && id ? { id } : null)
    if (id) setSnap((prev) => ({ to: 'half', key: prev.key + 1 }))
  }

  function changeSite(site: GeoJSON.Polygon) {
    studio.replace({ ...scenario, site })
    select(null)
  }

  function placeStreet(index?: number) {
    changeView('plan', 'corridor')
    setBaseline(false)
    onDraw({
      tool: 'corridor',
      onFinish: ([start, end]) => {
        if (index === undefined) studio.replace({ ...scenario, corridor: [start, end] })
        else
          studio.replace({
            ...scenario,
            fixedStreets: scenario.fixedStreets?.map((item, i) =>
              i === index ? { ...item, corridor: [start, end] } : item,
            ),
          })
      },
    })
  }
  const street = useStreet(() => placeStreet(), !!scenario.corridor)
  const landform = useLandform({ study, active: view === 'landform', drawing: active, onDraw })
  const access = useAccess({ study, active: view === 'scan', onDraw, context, unavailable })
  const services = useServices({ study, active: view === 'scan', context, unavailable, onDraw, drawing: active })
  const constraints = useConstraints({ study, active: view === 'scan', baseline })
  const zoning = { panel: useZoning({ study, active: view === 'scan', baseline }) }
  const sightlines = useSightlines({ study, active: view === 'scan', baseline, onDraw })
  const sun = useSun({ study, active: view === 'plan' || view === 'scan', baseline })
  const project: StudioProject = {
    format: 'urban-studio-v1',
    name,
    scenario,
    street: street.profile,
    colorMode,
    ...(areas.length ? { areas } : {}),
  }

  function resetSelection() {
    cancel()
    select(null)
    setBaseline(false)
  }
  function loadProject(project: StudioProject) {
    studio.replace(project.scenario, true)
    street.restore(project.street)
    setAreas(project.areas ?? [])
    setName(project.name)
    setColorMode(project.colorMode)
    resetSelection()
  }
  const draft = useDraft({ project, ready: !loading, onRestore: loadProject })
  useUndoKeys({ ...(view === 'street' ? street : studio), disabled: active || loading })

  const sidebar = (
    <MapSidebarShell
      title="Urban studio"
      icon={Building2}
      iconClassName="bg-indigo-100 text-indigo-800 dark:bg-indigo-400/20 dark:text-indigo-200"
      className={MAP_SIDEBAR_CLASS}
      actions={
        <>
          {view !== 'street' && (
            <>
              <Button
                size="icon"
                variant="ghost"
                disabled={active || loading || !studio.undo}
                onClick={studio.undo}
                aria-label="Undo"
                aria-keyshortcuts="Control+Z Meta+Z"
                title="Undo (Ctrl+Z)"
              >
                <Undo2 />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                disabled={active || loading || !studio.redo}
                onClick={studio.redo}
                aria-label="Redo"
                aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
                title="Redo (Ctrl+Shift+Z)"
              >
                <Redo2 />
              </Button>
            </>
          )}
          <StudioTools view={view} onView={changeView} onPanel={changeView} />
        </>
      }
      metadata={
        <TabBar
          activeClassName="text-indigo-700 border-indigo-600 dark:text-indigo-300 dark:border-indigo-400"
          idPrefix="studio"
          label="Urban studio view"
          variant="underline"
          stretch
          stacked
          value={view}
          onChange={changeView}
          options={tabs}
        />
      }
    >
      <fieldset
        ref={panel}
        id={`studio-panel-${view}`}
        role="tabpanel"
        aria-labelledby={`studio-tab-${view}`}
        disabled={active || loading}
        className="min-w-0"
      >
        {loading && <InlineAlert loading>Loading the study…</InlineAlert>}
        {studio.error && (
          <InlineAlert tone="error">
            <div className="flex items-center justify-between">
              <span>{studio.error}</span>
              <Button variant="ghost" size="icon" aria-label="Dismiss error" onClick={() => studio.setError('')}>
                <X />
              </Button>
            </div>
          </InlineAlert>
        )}
        {draft.notice}
        {view !== 'street' && (
          <>
            <StudyArea
              study={study}
              onDraw={onDraw}
              onFit={() => frameGeometry(mapRef.current, study.site)}
              onMapCenter={() => {
                const center = mapRef.current?.getCenter()
                const [w, s, e, n] = study.bounds
                return center ? [center.lng, center.lat] : [(w + e) / 2, (s + n) / 2]
              }}
              onSite={changeSite}
              onExample={async (preset) => {
                const edited = draft.edited
                if (!(await studio.example(preset))) return
                resetSelection()
                if (!edited) draft.settle()
              }}
            />
            <Display
              value={show}
              onChange={setShow}
              basemap={basemap}
              onMap={setBasemap}
              opacity={opacity}
              onOpacity={setOpacity}
              study={study}
              unavailable={unavailable}
              retry={studio.retry}
            />
          </>
        )}
        <ProjectFiles
          project={project}
          onName={setName}
          mapRef={mapRef}
          study={study}
          baseline={baseline}
          view={view}
          terrainNote={landform.imageNote}
          suspended={active || loading}
          onLoad={(next) => {
            loadProject(next)
            draft.settle()
          }}
          onSaved={draft.saved}
          onInventory={(next) => {
            studio.replace(next)
            resetSelection()
          }}
        />
        {!loading && (view === 'plan' || view === 'scan') && (
          <p className="border-b bg-muted/35 px-4 py-2 text-xs leading-5 text-muted-foreground">
            {inventoryNote(scenario)}
          </p>
        )}
        {view === 'plan' && (
          <PlanPanel
            scenario={scenario}
            study={study}
            tools={
              <>
                <CorridorPanel
                  baseline={baseline}
                  scenario={scenario}
                  street={street.profile}
                  onDraw={placeStreet}
                  onStreet={() => changeView('street')}
                  onCommit={studio.commit}
                  onFit={(geometry) => frameGeometry(mapRef.current, geometry, true)}
                  onCopy={(profile) => {
                    street.copy(profile)
                    changeView('street')
                  }}
                />
                {sun.panel}
              </>
            }
            onSelect={select}
            selectedId={selected?.id ?? null}
            onCommit={studio.commit}
            onPlace={studio.replace}
            onDraw={onDraw}
            onStreet={() => changeView('street')}
            colorMode={colorMode}
            onColorMode={setColorMode}
            baseline={baseline}
            onProposal={() => setBaseline(false)}
          />
        )}
        {view === 'scan' && (
          <ScanPanel
            areas={areas}
            onAreas={setAreas}
            onSite={(site) => {
              if (studio.commit({ ...scenario, site })) select(null)
            }}
            study={study}
            scenario={scenario}
            tools={
              <>
                {sun.panel}
                <BuildingGrowth study={study} scenario={scenario} baseline={baseline} />
                {access.panel}
                {services.panel}
                {sightlines.panel}
                {constraints.panel}
                {zoning.panel}
              </>
            }
            context={context}
            unavailable={unavailable}
            onSelect={select}
            selectedId={selected?.id ?? null}
            colorMode={colorMode}
            onColorMode={setColorMode}
            baseline={baseline}
            onFloorHeight={(floorHeightM) => studio.commit({ ...scenario, floorHeightM })}
          />
        )}
        {view === 'street' && street.panel}
        {landform.panel}
      </fieldset>
    </MapSidebarShell>
  )
  return (
    <MapSectionLayout
      sidebar={sidebar}
      desktopSidebarWidth={width}
      onDesktopSidebarWidthChange={setWidth}
      mobilePeekTitle={current.label}
      mobileInitialSheetState="collapsed"
      mobileScrimEnabled={false}
      mobilePeekSubtitle={
        view === 'street'
          ? street.profile.name
          : view === 'landform'
            ? formatArea(study.areaM2)
            : (selected?.name ?? `${formatNumber(buildings.length)} buildings · ${formatArea(study.areaM2)}`)
      }
      onMobileSheetStateChange={setSheet}
      mobileSnapTo={snap.key ? snap.to : undefined}
      mobileSnapKey={snap.key}
      suppressMobileSheet={active}
    >
      <div className="relative h-full min-h-0">
        {view === 'street' && street.canvas}
        {(visitedMap || view !== 'street') && (
          <div
            className={
              view === 'street'
                ? 'hidden'
                : sheet === 'full' && !active
                  ? 'h-full workspace-mobile:[&_.geo-map-chrome]:hidden workspace-mobile:[&_.maplibregl-control-container]:hidden'
                  : 'h-full'
            }
          >
            <StudioMap
              mapRef={mapRef}
              study={study}
              scenario={scenario}
              selected={selected}
              focus={focus}
              onSelect={select}
              onEdit={() => changeView('plan')}
              baseline={baseline}
              onBaseline={setBaseline}
              street={street.profile}
              show={show}
              opacity={opacity}
              basemap={basemap}
              onBasemap={setBasemap}
              context={context}
              colorMode={colorMode}
              terrain={view === 'landform'}
              scan={view === 'scan'}
              drawing={active}
              controls={controls}
            >
              {landform.layers}
              {access.layers}
              {services.layers}
              {sun.layers}
              {sightlines.layers}
              {constraints.layers}
              {layers}
            </StudioMap>
          </div>
        )}
      </div>
    </MapSectionLayout>
  )
}
