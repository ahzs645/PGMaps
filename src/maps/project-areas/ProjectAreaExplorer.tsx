/**
 * `area-explorer-v1`: polygons to look through. One level shows at a time; its search, filters and
 * legend decide the rows, and the map, list, figures and table all read those rows. A click on an
 * area or a row focuses it. Contract: `docs/project-area-explorer.md`.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { visibleMapInsets } from '@pgmaps/geo-toolkit/map/camera-framing'
import { workspaceMapPanels } from '@pgmaps/geo-toolkit/workspace/visible-map-panels'
import { useWorkspaceInteractions } from '@pgmaps/geo-toolkit/workspace/workspace-context'
import { RotateCcw } from 'lucide-react'

import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { MapTableBridge, defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { ProjectBackButton } from '@/components/projects/ProjectBackButton'
import { Button } from '@/components/ui/button'
import { Map, MapControls, MapScaleBar, useMap } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import {
  LegendItem,
  MapGradientLegendItem,
  MapLegendNote,
  MapLegendPanel,
  MapLegendSection,
  MapSwatch,
} from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { YEAR_STOPS } from '@/lib/lidar/bcLidarIndex'
import type { AreaShape } from '@/lib/lidar/lidarBcArea'
import type {
  AreaExplorerColourDef,
  AreaExplorerLevelDef,
  ProjectAreaExplorerWorkspaceDef,
} from '@/lib/projectAreaExplorer'
import type { ProjectPackage } from '@/lib/projectPackages'

import {
  AREA_ID,
  classCounts,
  classOf,
  colourExpression,
  drilledRows,
  fillTemplate,
  filterAreaRows,
  formatValue,
  isHatched,
  OTHER_CLASS,
  sortAreaRows,
  type AreaRow,
  type Bounds,
} from './areaModel'
import { AreaExplorerSidebar, type LevelView } from './AreaExplorerSidebar'
import { AreaHatchLayer, AreaHatchSwatch } from './AreaHatchLayer'
import { FocusFrame } from './FocusFrame'
import { FOCUS_GAP_COLOUR, LidarBcFocusLayer, useFocusTiles, yearColour } from './LidarBcFocusLayer'
import { useAreaLevels } from './useAreaLevels'

const defaultView = (level: AreaExplorerLevelDef): LevelView => ({
  query: '',
  filters: {},
  hidden: new Set(),
  colourId: level.colourBy[0].id,
})

export interface Drill {
  level: string
  property: string
  value: string
  /** The area it was opened from, for the "opened from" line. */
  fromName: string
  fromLevel: string
  fromId: string
}

function unionBounds(rows: readonly AreaRow[]): Bounds | null {
  if (!rows.length) return null
  return rows.reduce<Bounds>(
    (b, row) => [
      Math.min(b[0], row.bounds[0]),
      Math.min(b[1], row.bounds[1]),
      Math.max(b[2], row.bounds[2]),
      Math.max(b[3], row.bounds[3]),
    ],
    [...rows[0].bounds],
  )
}

/** An area's hover card: its class, and the hatch's figure where it is hatched. */
function areaTooltip(row: AreaRow | undefined, colour: AreaExplorerColourDef) {
  if (!row) return null
  const { hatch } = colour
  return mapTooltipHtml({
    title: row.name,
    rows: [
      [colour.label, classOf(row, colour)?.label ?? formatValue(row.properties[colour.property], 'text')],
      ...(hatch?.value && isHatched(row, hatch)
        ? [[hatch.label, formatValue(row.properties[hatch.value.property], hatch.value.format)] as [string, string]]
        : []),
    ],
  })
}

/** Space kept round a fitted area; on a phone its top clears the toolbar over the map. */
const FIT_PADDING = { top: 60, right: 60, bottom: 60, left: 60 }
const PHONE_FIT_PADDING = { top: 64, right: 20, bottom: 20, left: 20 }
/** Less open map than this (a sheet drawn right up) and an area is fitted to the whole map instead. */
const MIN_OPEN_HEIGHT = 200

/** The fit's padding, with the part of the map a phone's sheet covers, or is moving to cover. */
function fitPadding(container: HTMLElement, panels: readonly HTMLElement[]) {
  const bounds = container.getBoundingClientRect()
  const base = bounds.width < 640 ? PHONE_FIT_PADDING : FIT_PADDING
  const covered = visibleMapInsets(
    bounds,
    panels
      .filter((panel) => panel.getClientRects().length)
      .map((panel) => {
        const { left, right, top, bottom } = panel.getBoundingClientRect()
        const going = Number(panel.dataset.mapTargetVisibleHeight ?? Number.NaN)
        return { left, right, top: Number.isFinite(going) ? bounds.bottom - going : top, bottom }
      }),
  )
  if (bounds.height - covered.top - covered.bottom < MIN_OPEN_HEIGHT) return base
  return {
    top: base.top + covered.top,
    right: base.right + covered.right,
    bottom: base.bottom + covered.bottom,
    left: base.left + covered.left,
  }
}

/** Moves the camera to a target each time a new one is set. */
function FitTo({ target }: { target: { bounds: Bounds; nonce: number } | null }) {
  const { map, isLoaded } = useMap()
  const interactions = useWorkspaceInteractions()
  useEffect(() => {
    if (!map || !isLoaded || !target) return
    const [west, south, east, north] = target.bounds
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: fitPadding(map.getContainer(), workspaceMapPanels(interactions)), maxZoom: 12, duration: 700 },
    )
  }, [map, isLoaded, target, interactions])
  return null
}

export function ProjectAreaExplorer({
  project,
  config,
  onBack,
}: {
  project: ProjectPackage
  config: ProjectAreaExplorerWorkspaceDef
  onBack: () => void
}) {
  const [levelId, setLevelId] = useState(config.levels[0].id)
  const asked = config.levels.find((l) => l.id === levelId) ?? config.levels[0]
  // The level asked for, and the level a click on it opens, so its count is known before the click.
  const wanted = useMemo(() => [asked.id, ...(asked.drill ? [asked.drill.level] : [])], [asked])
  const { data, retry } = useAreaLevels(config.levels, wanted)
  // The level on the page stays there until the one asked for is read. Swapping the page for the
  // loading screen between them rebuilt the map and folded a phone's sheet under the person's finger.
  const [heldId, setHeldId] = useState(asked.id)
  if (heldId !== asked.id && data[asked.id].status !== 'loading') setHeldId(asked.id)
  const level = config.levels.find((l) => l.id === heldId) ?? asked
  const [views, setViews] = useState<Record<string, LevelView>>({})
  const view = views[level.id] ?? defaultView(level)
  const setView = useCallback(
    (change: Partial<LevelView>) =>
      setViews((all) => ({ ...all, [level.id]: { ...(all[level.id] ?? defaultView(level)), ...change } })),
    [level],
  )
  const [hatchShown, setHatchShown] = useState(true)
  const [selected, setSelected] = useState<{ level: string; id: string } | null>(null)
  const [drill, setDrill] = useState<Drill | null>(null)
  const [fit, setFit] = useState<{ bounds: Bounds; nonce: number } | null>(null)
  const fitTo = useCallback((bounds: Bounds | null) => {
    if (bounds) setFit((last) => ({ bounds, nonce: (last?.nonce ?? 0) + 1 }))
  }, [])

  const current = data[level.id]
  const rows = current?.status === 'ready' ? current.rows : null
  const colour = level.colourBy.find((c) => c.id === view.colourId) ?? level.colourBy[0]
  const levelDrill = drill?.level === level.id ? drill : null

  const shown = useMemo(
    () =>
      rows
        ? sortAreaRows(
            filterAreaRows(rows, level, {
              ...view,
              colour,
              drill: levelDrill && { property: levelDrill.property, value: levelDrill.value },
            }),
            level.sort,
          )
        : [],
    [rows, level, view, colour, levelDrill],
  )
  // The legend counts what search, filters and drill leave, before any class is switched off.
  const counted = useMemo(
    () =>
      rows
        ? filterAreaRows(rows, level, {
            ...view,
            hidden: new Set(),
            colour,
            drill: levelDrill && { property: levelDrill.property, value: levelDrill.value },
          })
        : [],
    [rows, level, view, colour, levelDrill],
  )
  const counts = useMemo(() => classCounts(counted, colour), [counted, colour])

  const selectedRow = selected?.level === level.id && rows ? (rows.find((r) => r.id === selected.id) ?? null) : null

  const drillTarget = level.drill ? config.levels.find((l) => l.id === level.drill!.level) : undefined
  const drillRows = drillTarget ? data[drillTarget.id] : undefined
  // The same question asked of the areas inside: their colouring of the same id, else their first.
  const insideColour = drillTarget && (drillTarget.colourBy.find((c) => c.id === colour.id) ?? drillTarget.colourBy[0])
  // A focused area with areas inside it shows them: its own colour is one figure for ground that is
  // mostly not theirs. Until they are read it keeps that colour.
  const inside = useMemo(() => {
    if (!selectedRow || !level.drill || level.focus || drillRows?.status !== 'ready' || !insideColour) return null
    const areas = drilledRows(drillRows.rows, level.drill, selectedRow)
    if (!areas.length) return null
    const hatched = insideColour.hatch
    return {
      rows: areas,
      filter: ['in', ['get', AREA_ID], ['literal', areas.map((r) => r.id)]] as unknown[],
      counts: classCounts(areas, insideColour),
      hatchIds: hatched ? areas.filter((r) => isHatched(r, hatched)).map((r) => r.id) : [],
    }
  }, [selectedRow, level, drillRows, insideColour])
  const openedId = inside ? selectedRow?.id : undefined
  const filter = useMemo(
    () => ['in', ['get', AREA_ID], ['literal', shown.filter((r) => r.id !== openedId).map((r) => r.id)]] as unknown[],
    [shown, openedId],
  )
  const hatch = colour.hatch
  const hatchCount = useMemo(() => (hatch ? counted.filter((r) => isHatched(r, hatch)).length : 0), [counted, hatch])
  // The chosen area is left out: its tiles and its gap are drawn there instead.
  const hatchIds = useMemo(
    () => (hatch ? shown.filter((r) => r.id !== selectedRow?.id && isHatched(r, hatch)).map((r) => r.id) : []),
    [shown, hatch, selectedRow?.id],
  )
  const focusShape = useMemo<AreaShape | null>(() => {
    if (!selectedRow || current?.status !== 'ready') return null
    const feature = current.display.features.find((f) => f.properties[AREA_ID] === selectedRow.id)
    const geometry = feature?.geometry
    return geometry && (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') ? geometry : null
  }, [selectedRow, current])
  const outlineUrl = useMemo(
    () =>
      selectedRow && level.focus?.outline
        ? fillTemplate(level.focus.outline, [selectedRow.properties], { encode: true })
        : null,
    [selectedRow, level.focus],
  )
  const focus = useFocusTiles(level.focus, selectedRow ? `${level.id}:${selectedRow.id}` : null, focusShape, outlineUrl)

  const select = useCallback(
    (row: AreaRow | null) => {
      setSelected(row ? { level: level.id, id: row.id } : null)
      if (row) fitTo(row.bounds)
    },
    [level.id, fitTo],
  )

  const drillCount = (row: AreaRow) =>
    level.drill && drillRows?.status === 'ready' ? drilledRows(drillRows.rows, level.drill, row).length : null
  /** Opens the level inside `row`, on one of its areas when `areaId` names it. */
  const openDrill = (row: AreaRow, areaId?: string) => {
    if (!level.drill || !drillTarget) return
    const value = String(row.properties[level.drill.value] ?? '')
    setDrill({
      level: drillTarget.id,
      property: level.drill.property,
      value,
      fromName: row.name,
      fromLevel: level.id,
      fromId: row.id,
    })
    const areas = drillRows?.status === 'ready' ? drilledRows(drillRows.rows, level.drill, row) : []
    const area = areas.find((r) => r.id === areaId)
    setSelected(area ? { level: drillTarget.id, id: area.id } : null)
    // The drill shows every area inside: a search or filter left on that level would hide some. Its
    // colouring is the one they were just seen in.
    setViews((all) => {
      const before = all[drillTarget.id] ?? defaultView(drillTarget)
      return {
        ...all,
        [drillTarget.id]: {
          query: '',
          filters: {},
          hidden: new Set(),
          colourId: insideColour?.id ?? before.colourId,
        },
      }
    })
    setLevelId(drillTarget.id)
    fitTo(area ? area.bounds : unionBounds(areas))
  }
  const closeDrill = () => {
    if (!drill) return
    setDrill(null)
    setLevelId(drill.fromLevel)
    setSelected({ level: drill.fromLevel, id: drill.fromId })
    const from = data[drill.fromLevel]
    if (from?.status === 'ready') fitTo(from.rows.find((r) => r.id === drill.fromId)?.bounds ?? null)
  }
  const changeLevel = (id: string) => {
    setLevelId(id)
    setSelected(null)
    setDrill(null)
  }

  const columns = useMemo(
    () => [
      textColumn<AreaRow>(
        'name',
        level.singular.replace(/^./, (c) => c.toUpperCase()),
        (row) => row.name,
      ),
      ...level.fields
        .filter((f) => f.table)
        .map((f) =>
          f.format === 'percent' || f.format === 'hectares' || f.format === 'number'
            ? numberColumn<AreaRow>(
                f.property,
                f.label,
                (row) => {
                  const value = row.properties[f.property]
                  return typeof value === 'number' ? value : null
                },
                {
                  format: (value) => formatValue(value, f.format),
                  ...(f.format !== 'number' && {
                    exportHeader: `${f.label} (${f.format === 'percent' ? '%' : 'ha'})`,
                  }),
                },
              )
            : textColumn<AreaRow>(f.property, f.label, (row) => formatValue(row.properties[f.property], f.format)),
        ),
    ],
    [level],
  )
  const sources = useMemo(
    () =>
      rows
        ? [
            defineTableSource<AreaRow>({
              id: level.id,
              label: level.label,
              color: '#0e7490',
              shape: 'fill',
              rows: shown,
              columns,
              getRowId: (row) => row.id,
              getRowCenter: (row) => row.centre,
              getRowBounds: (row) => row.bounds,
              exportFileName: `${project.title} - ${level.label}`,
            }),
          ]
        : [],
    [rows, level, shown, columns, project.title],
  )
  const table = useMapTable({
    sources,
    selectedRowId: selectedRow?.id ?? null,
    onSelectRow: (row: AreaRow) => select(row),
    flyOnSelect: false,
    url: false,
  })

  const hoverHtml = useCallback(
    (properties: Record<string, unknown>) =>
      areaTooltip(
        rows?.find((r) => r.id === String(properties[AREA_ID])),
        colour,
      ),
    [rows, colour],
  )
  const insideHoverHtml = useCallback(
    (properties: Record<string, unknown>) =>
      insideColour
        ? areaTooltip(
            inside?.rows.find((r) => r.id === String(properties[AREA_ID])),
            insideColour,
          )
        : null,
    [inside, insideColour],
  )

  if (!current || current.status === 'loading') {
    return (
      <div className="flex h-full items-center justify-center bg-background">
        <span className="text-sm text-muted-foreground">{config.labels.loading}</span>
      </div>
    )
  }
  if (current.status === 'error') {
    return (
      <div className="flex h-full items-center justify-center bg-background p-6">
        <div className="max-w-sm rounded-lg border bg-card p-5 text-center shadow-sm">
          <h2 className="text-base font-semibold text-foreground">{config.labels.unavailable}</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">{current.error}</p>
          <div className="mt-4 flex justify-center gap-2">
            <ProjectBackButton onBack={onBack} />
            <Button type="button" size="sm" onClick={retry}>
              <RotateCcw className="h-4 w-4" />
              Try again
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const focused = Boolean(level.focus && focusShape)
  return (
    <MapSectionLayout
      table={table}
      sidebar={
        <AreaExplorerSidebar
          project={project}
          config={config}
          level={level}
          opening={asked.id === level.id ? null : asked}
          onBack={onBack}
          onLevel={changeLevel}
          view={view}
          onView={setView}
          rows={current.rows}
          shown={shown}
          selected={selectedRow}
          onSelect={select}
          drill={levelDrill}
          onCloseDrill={closeDrill}
          drillCount={drillCount}
          onDrill={level.drill ? openDrill : undefined}
          focus={focus.state}
          insideShown={inside && insideColour ? insideColour.label : null}
        />
      }
      desktopSidebarWidth={380}
      mobileInitialSheetState="collapsed"
      mobileCollapsedVisibleHeight={68}
      // The card is in the sheet, so on a phone the sheet's own line names the area chosen.
      mobilePeekTitle={selectedRow ? selectedRow.name : project.title}
      mobilePeekSubtitle={
        selectedRow
          ? `${colour.label}: ${classOf(selectedRow, colour)?.label ?? '–'}`
          : asked.id !== level.id
            ? `Loading ${asked.plural}…`
            : `${shown.length.toLocaleString()} of ${current.rows.length.toLocaleString()} ${level.plural}`
      }
    >
      <Map
        center={config.map.center}
        zoom={config.map.zoom}
        minZoom={config.map.minZoom}
        maxZoom={config.map.maxZoom}
        deferResize={table.deferResize}
        controls={<MapControls position="top-right" showZoom showCompass showFullscreen />}
      >
        <MapTableBridge table={table} />
        <FitTo target={fit} />
        <MapScaleBar position="bottom-left" />
        <MapFillLayer
          key={level.id}
          layerOrder={10}
          data={current.display}
          idProperty={AREA_ID}
          fillColor={colourExpression(colour) as never}
          fillOpacity={0.78}
          lineColor="#0f172a"
          lineWidth={0.6}
          lineOpacity={0.5}
          hoverFillOpacity={0.95}
          filter={filter as never}
          selectedId={selectedRow?.id ?? null}
          selectionWidth={3}
          onFeatureClick={(id) => select(current.rows.find((r) => r.id === id) ?? null)}
          hoverHtml={hoverHtml}
        />
        {hatch && hatchShown && (
          <AreaHatchLayer key={`${level.id}:${colour.id}`} hatch={hatch} data={current.display} ids={hatchIds} />
        )}
        {inside && insideColour && drillTarget && drillRows?.status === 'ready' && selectedRow && (
          <>
            <MapFillLayer
              key={drillTarget.id}
              layerOrder={12}
              data={drillRows.display}
              idProperty={AREA_ID}
              fillColor={colourExpression(insideColour) as never}
              fillOpacity={0.85}
              lineColor="#0f172a"
              lineWidth={0.8}
              lineOpacity={0.7}
              hoverFillOpacity={1}
              filter={inside.filter as never}
              onFeatureClick={(id) => openDrill(selectedRow, id)}
              hoverHtml={insideHoverHtml}
            />
            {insideColour.hatch && hatchShown && (
              <AreaHatchLayer
                key={`${drillTarget.id}:${insideColour.id}`}
                hatch={insideColour.hatch}
                data={drillRows.display}
                ids={inside.hatchIds}
                layerOrder={13}
              />
            )}
            {focusShape && <FocusFrame shape={focusShape} />}
          </>
        )}
        {focused && focus.shape && <LidarBcFocusLayer shape={focus.shape} tiles={focus.tiles} />}
        <MapLegendPanel
          title={focused ? 'Acquisition year' : inside && insideColour ? insideColour.label : colour.label}
          description={
            focused
              ? selectedRow?.name
              : inside
                ? `${inside.rows.length.toLocaleString()} ${drillTarget?.plural} in ${selectedRow?.name}`
                : `${level.label} · click a class to hide it`
          }
          collapsible
          defaultCollapsed="mobile"
          width="sm"
          aria-label={`${project.title} legend`}
        >
          {focused ? (
            <>
              {focus.state.years.length > 0 ? (
                focus.state.years.map((year) => (
                  <LegendItem key={year} color={yearColour(year)} swatchShape="square" label={String(year)} />
                ))
              ) : (
                <MapGradientLegendItem
                  colors={YEAR_STOPS.map(([, c]) => c)}
                  ticks={[String(YEAR_STOPS[0][0]), String(YEAR_STOPS[YEAR_STOPS.length - 1][0])]}
                />
              )}
              <MapLegendSection title="Inside the area" className="mt-2 border-t pt-2">
                <p className="flex items-center gap-2 text-xs">
                  <MapSwatch color={FOCUS_GAP_COLOUR} />
                  {level.focus!.gapLabel}
                </p>
              </MapLegendSection>
              <MapLegendNote className="mt-1.5">
                {focus.state.status === 'loading'
                  ? 'Reading the LidarBC tile index…'
                  : focus.state.status === 'error'
                    ? focus.state.error
                    : `${focus.state.tiles.toLocaleString()} point-cloud tiles listed in and round it${focus.state.truncated ? '; more were listed than are drawn' : ''}.`}
              </MapLegendNote>
            </>
          ) : inside && insideColour ? (
            <>
              {insideColour.classes
                .filter((c) => inside.counts.has(c.value))
                .map((c) => (
                  <LegendItem
                    key={c.value}
                    color={c.color}
                    swatchShape="square"
                    label={c.label}
                    value={inside.counts.get(c.value)!.toLocaleString()}
                  />
                ))}
              {inside.counts.has(OTHER_CLASS) && (
                <LegendItem
                  color={insideColour.otherColor}
                  swatchShape="square"
                  label="Other"
                  value={inside.counts.get(OTHER_CLASS)!.toLocaleString()}
                />
              )}
              {insideColour.hatch && inside.hatchIds.length > 0 && (
                <div className="mt-1.5 border-t pt-1.5">
                  <LegendItem
                    color={insideColour.hatch.color}
                    swatch={<AreaHatchSwatch hatch={insideColour.hatch} />}
                    label={insideColour.hatch.label}
                    value={inside.hatchIds.length.toLocaleString()}
                    active={hatchShown}
                    title="Show or hide the hatch; the areas stay on the map"
                    onClick={() => setHatchShown((on) => !on)}
                  />
                </div>
              )}
            </>
          ) : (
            <>
              {colour.classes.map((c) => (
                <LegendItem
                  key={c.value}
                  color={c.color}
                  swatchShape="square"
                  label={c.label}
                  value={(counts.get(c.value) ?? 0).toLocaleString()}
                  active={!view.hidden.has(c.value)}
                  onClick={() => {
                    const hidden = new Set(view.hidden)
                    if (hidden.has(c.value)) hidden.delete(c.value)
                    else hidden.add(c.value)
                    setView({ hidden })
                  }}
                />
              ))}
              {counts.has(OTHER_CLASS) && (
                <LegendItem
                  color={colour.otherColor}
                  swatchShape="square"
                  label="Other"
                  value={(counts.get(OTHER_CLASS) ?? 0).toLocaleString()}
                  active={!view.hidden.has(OTHER_CLASS)}
                  onClick={() => {
                    const hidden = new Set(view.hidden)
                    if (hidden.has(OTHER_CLASS)) hidden.delete(OTHER_CLASS)
                    else hidden.add(OTHER_CLASS)
                    setView({ hidden })
                  }}
                />
              )}
              {hatch && (
                <div className="mt-1.5 border-t pt-1.5">
                  <LegendItem
                    color={hatch.color}
                    swatch={<AreaHatchSwatch hatch={hatch} />}
                    label={hatch.label}
                    value={hatchCount.toLocaleString()}
                    active={hatchShown}
                    title="Show or hide the hatch; the areas stay on the map"
                    onClick={() => setHatchShown((on) => !on)}
                  />
                </div>
              )}
            </>
          )}
        </MapLegendPanel>
      </Map>
    </MapSectionLayout>
  )
}
