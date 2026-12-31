import { ForestScenarioControls } from '@/components/ui/forest-scenario-controls'
import { ForestObservations } from '@/components/ui/forest-observations'
import { baseline } from '@/lib/forestry/forestSimulation'
import { roadsideObservations } from './roadsideObservations'
import { useState, type ReactNode } from 'react'
import { SlidersHorizontal, Trees } from 'lucide-react'

import { CheckboxField, StyledSelect } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { TabBar, type TabOption } from '@/components/ui/tab-bar'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { cn } from '@/lib/utils'
import { ENGINE_CLOUDS, ENGINE_VISIBILITY, ENGINE_WEATHER, localDate } from '@/lib/engines/environment'

import {
  ENGINE_LOOKS,
  ENGINE_WIND,
  SITE_TIME_ZONES,
  TREE_LAB_EXPOSURE,
  ROAD_RENDERERS,
  roadRendererUnavailable,
  roadRendererUrl,
  type EngineEnvironmentChoice,
  type RoadRendererId,
} from './externalRenderers'
import { useEngineBrowserOptions, useSetEngineBrowserOptions } from './engineBrowserOptions'
import { EngineRenderControls } from './EngineRenderControls'
import { RoadOptionsRows, type RoadOptionsRowsProps } from './RoadOptionsRows'
import { DrawnTimberPanel, type DriveState } from './Sidebar'
import type { TargetPolygon } from './types'
import { LENS_FOCAL_LENGTHS, lensLabel } from './viewsOfInterest'
import { compassPoint, EVQO_COLORS, EVQO_NAMES, type EvqoCode } from './visualsNarrative'

const SELECT_CLASS =
  'h-7 w-full min-w-0 rounded-md border border-border bg-background px-1.5 text-2xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'

export type LookArrow = { id: string; label: string; bearing: number }

/** How many of the panel's choices change the picture from its plain default, for the button's badge. */
export function roadViewOptionsCount(drive: DriveState): number {
  return [
    drive.showAnalysis,
    drive.reportLook,
    drive.showEvqo,
    drive.showLandform,
    drive.haze,
    drive.previewFigureStyle,
  ].filter(Boolean).length
}

/**
 * The panel's tabs, one per kind of setting. Roads (`'roads'`) holds how roads and forest service roads are drawn in
 * the road view: add each of its settings as an `OptionRow` in that tab's `Group` below.
 */
export type RoadViewOptionsTab = 'general' | 'trees' | 'water' | 'roads'
export const ROAD_VIEW_OPTION_TABS: readonly TabOption<RoadViewOptionsTab>[] = [
  { value: 'general', label: 'General' },
  { value: 'trees', label: 'Trees' },
  { value: 'water', label: 'Water' },
  { value: 'roads', label: 'Roads' },
]
/** The open tab is this browser's, kept between visits; it never reaches a scene or a project file. */
const TAB_STORAGE_KEY = 'pgmaps-visuals-road-view-options-tab'

function storedTab(): RoadViewOptionsTab {
  try {
    const value = globalThis.localStorage?.getItem(TAB_STORAGE_KEY)
    return ROAD_VIEW_OPTION_TABS.find((tab) => tab.value === value)?.value ?? 'general'
  } catch {
    return 'general'
  }
}

function storeTab(tab: RoadViewOptionsTab) {
  try {
    globalThis.localStorage?.setItem(TAB_STORAGE_KEY, tab)
  } catch {
    /* Private windows and blocked storage: the tab is only a convenience. */
  }
}

function Group({ title, help, children }: { title: string; help?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2 border-t border-border/60 pt-2.5 first:border-t-0 first:pt-0" aria-label={title}>
      <h3 className="flex items-center gap-1 text-3xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
        {help}
      </h3>
      {children}
    </section>
  )
}

/**
 * One option: its label (with its explanation beside it) on the left, its control in a column of one width on the
 * right, so every row of the panel lines up. `stacked` puts a control too wide for the column (a date and a time)
 * under its label, full width. Not a `<label>`: a click on the explanation must not open the control.
 */
export function OptionRow({
  label,
  info,
  stacked = false,
  children,
}: {
  label: string
  info?: ReactNode
  stacked?: boolean
  children: ReactNode
}) {
  const title = (
    <span className="flex min-w-0 items-center gap-1 text-xs text-foreground">
      <span className="truncate">{label}</span>
      {info}
    </span>
  )
  if (stacked)
    return (
      <div className="space-y-1">
        {title}
        {children}
      </div>
    )
  return (
    <div className="flex items-center justify-between gap-2">
      {title}
      <div className="w-[10.5rem] shrink-0">{children}</div>
    </div>
  )
}
const Row = OptionRow

/**
 * Everything about how the road view looks, in its own panel on the road view's bar, in tabs: General (where to look
 * and a jump to a view of the block, what is drawn over the ground, a preview of the export's figure style), Trees (how
 * the timber and the view are drawn, and another renderer's light), Water and Roads. The figure and label style are
 * chosen in Save & export, which draws the figures; this panel only previews them. Display only: none of it is in
 * `sceneFingerprint` or the run.
 */
export function RoadViewOptions({
  drive,
  onDriveChange,
  blocks,
  roadsideDemo = false,
  lookArrows = [],
  jump,
  lensMm = null,
  onLensChange,
  distantTreesNote = null,
  burntStandsNote = null,
  lightNotes = null,
  exportFigureStyleName = null,
  roads,
}: {
  drive: DriveState
  onDriveChange: (patch: Partial<DriveState>) => void
  roadsideDemo?: boolean
  blocks: ReadonlyArray<Pick<TargetPolygon, 'id' | 'name'>>
  /** Standing at an inventory viewpoint: its arrows, each a direction the view can face. */
  lookArrows?: ReadonlyArray<LookArrow>
  /** *Go to a view of the block*: places on the road that see the most of it. */
  jump?: ReactNode
  /**
   * The road view's lens, full-frame-equivalent millimetres (`LENS_FOCAL_LENGTHS`); null for MapLibre's own field.
   * Display only: a view saved with a lens set frames its analysis sheet with that lens.
   */
  lensMm?: number | null
  onLensChange?: (focalMm: number | null) => void
  /** *Distant trees*: why none are drawn yet, or at all (`useDriveTerrain`'s `forestContextNote`); null says nothing. */
  distantTreesNote?: string | null
  /** What the read of fire perimeters found or missed, while *Burnt stands* asks for it. */
  burntStandsNote?: string | null
  /** Where the sun stands for another renderer and for PGMaps' own trees (`roadLightNotes`). */
  lightNotes?: { engine: string; trees: string } | null
  /** The name of the figure style Save & export draws in (`FigureLook`), for the preview's explanation. */
  exportFigureStyleName?: string | null
  /** The Roads tab: mapped roads kept clear and the roads the reviewer adds (`RoadOptionsRows`, `sceneRoads.ts`). */
  roads?: RoadOptionsRowsProps
}) {
  const [tab, setTab] = useState(storedTab)
  const chooseTab = (next: RoadViewOptionsTab) => {
    setTab(next)
    storeTab(next)
  }
  const arrowAt = (bearing: number) => lookArrows.find((entry) => Math.abs(entry.bearing - bearing) < 0.5)
  const engineOptions = useEngineBrowserOptions()
  const setEngineBrowserOptions = useSetEngineBrowserOptions()
  const setEnvironment = (change: Partial<EngineEnvironmentChoice>) =>
    onDriveChange({ engineEnvironment: { ...drive.engineEnvironment, ...change } })
  const labStops = TREE_LAB_EXPOSURE[drive.renderer]
  const stillWater = drive.renderer === 'smartimposter' && (drive.engineEnvironment.look ?? 'via') === 'via'
  /**
   * The date, time and clock the light is drawn for (`engineEnvironment`): another engine's sun, or PGMaps' trees under
   * *Tree light: Site date and time*. Shown in one place at a time: with the engine's options while one draws, else
   * under *Tree light*.
   */
  const siteClockRows = (lit: 'engine' | 'trees') => {
    const prefix = lit === 'engine' ? 'Engine' : 'Tree light'
    return (
      <>
        <Row
          stacked
          label="When"
          info={
            lit === 'engine' ? (
              <InfoTip label="About the engine's light">
                Where the sun stands in the engine&apos;s picture: this date and time on the site&apos;s clock.
                PGMaps&apos; own trees take the same sun when Tree light (Trees) is Site date and time; otherwise they
                keep their fixed light, so the shadows turn when you change the renderer. Display only: every figure
                ignores it.
              </InfoTip>
            ) : (
              <InfoTip label="About the trees' light">
                The date and time the trees are lit for, on the site&apos;s clock: the same clock the other renderers
                are given. A light only: every tree covers the same part of the view.
              </InfoTip>
            )
          }
        >
          <span className="flex gap-1">
            <input
              type="date"
              aria-label={`${prefix} date`}
              className={cn(SELECT_CLASS, 'flex-1')}
              value={
                drive.engineEnvironment.date ?? localDate(new Date(), drive.engineEnvironment.timeZone ?? undefined)
              }
              onChange={(event) => setEnvironment({ date: event.target.value || null })}
            />
            <input
              type="time"
              aria-label={`${prefix} time`}
              className={cn(SELECT_CLASS, 'w-[6.5rem] flex-none')}
              value={drive.engineEnvironment.time}
              onChange={(event) => setEnvironment({ time: event.target.value || '14:00' })}
            />
          </span>
        </Row>
        <Row
          label="Clock"
          info={
            <InfoTip label="About the site's clock">
              The time zone the date and time are read in. From the site takes B.C.&apos;s clock at the road: Pacific,
              Mountain in the East Kootenay, Mountain standard all year in the Peace, Fort Nelson and Creston. The same
              entry then means the same moment on any computer.
            </InfoTip>
          }
        >
          <StyledSelect
            aria-label={`${prefix} time zone`}
            className={SELECT_CLASS}
            value={drive.engineEnvironment.timeZone ?? ''}
            onChange={(event) => setEnvironment({ timeZone: event.target.value || null })}
          >
            <option value="">From the site</option>
            {SITE_TIME_ZONES.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </StyledSelect>
        </Row>
        {lit === 'engine' && lightNotes && (
          <p className="text-2xs text-muted-foreground" data-testid="engine-light-note">
            {lightNotes.engine}
          </p>
        )}
      </>
    )
  }
  return (
    <div className="flex h-[26rem] max-h-[inherit] flex-col" data-testid="road-view-options">
      <TabBar
        label="View options"
        value={tab}
        options={ROAD_VIEW_OPTION_TABS}
        onChange={chooseTab}
        idPrefix="road-view-options"
        // The panel opens with focus on the open tab (`ToolbarPopover` reads `data-autofocus`).
        getTabProps={(option) => ({ 'data-autofocus': option.value === tab ? '' : undefined })}
        stretch
        className="mx-3 mt-3 shrink-0"
      />
      {/* The panel keeps one height whichever tab is open; a long tab scrolls inside it. */}
      <div
        role="tabpanel"
        id={`road-view-options-panel-${tab}`}
        aria-labelledby={`road-view-options-tab-${tab}`}
        className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3"
      >
        {tab === 'general' && (
          <>
            <Group title="Look">
              <Row label="Where to look">
                <StyledSelect
                  className={cn(SELECT_CLASS, 'w-full')}
                  value={
                    drive.lookAtTargetId ??
                    (drive.lookBearing !== null
                      ? (() => {
                          const arrow = arrowAt(drive.lookBearing)
                          return arrow ? `arrow:${arrow.id}` : 'bearing'
                        })()
                      : '')
                  }
                  onChange={(event) => {
                    const value = event.target.value
                    if (value === 'bearing') return
                    const arrow = value.startsWith('arrow:')
                      ? lookArrows.find((entry) => `arrow:${entry.id}` === value)
                      : null
                    onDriveChange(
                      arrow
                        ? { lookAtTargetId: null, lookBearing: arrow.bearing }
                        : { lookAtTargetId: value || null, lookBearing: null },
                    )
                  }}
                  aria-label="Where to look"
                >
                  <option value="">Along the road</option>
                  {blocks.map((block) => (
                    <option key={block.id} value={block.id}>
                      Face {block.name}
                    </option>
                  ))}
                  {lookArrows.map((arrow) => (
                    <option key={arrow.id} value={`arrow:${arrow.id}`}>
                      {arrow.label}
                    </option>
                  ))}
                  {/* Set by turning the view cone on the plan; picking it again keeps that bearing. */}
                  {drive.lookBearing !== null && !arrowAt(drive.lookBearing) && (
                    <option value="bearing">
                      Turned on the map · {compassPoint(drive.lookBearing)} ({Math.round(drive.lookBearing)}°)
                    </option>
                  )}
                </StyledSelect>
              </Row>
              {onLensChange && (
                <Row
                  label="Lens"
                  info={
                    <InfoTip label="About the lens">
                      The field of view across the road view, as a full-frame camera lens. 50 mm is the reference
                      sheets&apos; lens. A view saved with a lens set frames its analysis sheet with that lens; the
                      field photo, while one is lined up, sets its own.
                    </InfoTip>
                  }
                >
                  <StyledSelect
                    className={cn(SELECT_CLASS, 'w-full')}
                    value={lensMm === null ? '' : String(lensMm)}
                    onChange={(event) => onLensChange(event.target.value ? Number(event.target.value) : null)}
                    aria-label="Lens"
                  >
                    <option value="">Road view default</option>
                    {LENS_FOCAL_LENGTHS.map((focal) => (
                      <option key={focal} value={focal}>
                        {lensLabel(focal)}
                      </option>
                    ))}
                    {/* A planned view's own lens (a field or focal length typed on its row) while it is stood at. */}
                    {lensMm !== null && !(LENS_FOCAL_LENGTHS as readonly number[]).includes(lensMm) && (
                      <option value={String(lensMm)}>{`${lensLabel(lensMm)} (the view's own)`}</option>
                    )}
                  </StyledSelect>
                </Row>
              )}
              {jump}
            </Group>
            <Group
              title="Show"
              help={
                <InfoTip label="About what the road view shows">
                  Analysis points are the block ground the terrain lets the nearest station see. EVQO polygons drape the
                  established objectives over the ground, coloured by class, as a planner&apos;s Google Earth layer
                  does. Landform drapes the landform being assessed (light blue) and the other ridge layers read for it
                  (purple), so you can see which band of the mountain the block takes a share of. Distance haze fades
                  each ridge a little more than the one in front, as real air does; it changes only the picture. Note
                  screenshot look is how planning-note screenshots are taken in Google Earth: imagery, the proposed
                  blocks filled white, no drawn timber or points. Satellite imagery is the road view&apos;s Layers
                  button.
                </InfoTip>
              }
            >
              <div className="grid grid-cols-2 gap-x-2 gap-y-1.5" role="group" aria-label="Show in the road view">
                <CheckboxField
                  className="min-w-0 text-xs"
                  label="Analysis points"
                  checked={drive.showAnalysis}
                  onCheckedChange={() => onDriveChange({ showAnalysis: !drive.showAnalysis })}
                />
                <CheckboxField
                  className="min-w-0 text-xs"
                  label="Note screenshot look"
                  checked={drive.reportLook}
                  onCheckedChange={() =>
                    onDriveChange(
                      drive.reportLook
                        ? { reportLook: false }
                        : {
                            reportLook: true,
                            harvestPhase: 'after',
                            showAnalysis: false,
                            imagery: true,
                            forest: false,
                          },
                    )
                  }
                />
                <CheckboxField
                  className="min-w-0 text-xs"
                  label="EVQO polygons"
                  checked={drive.showEvqo}
                  onCheckedChange={() => onDriveChange({ showEvqo: !drive.showEvqo })}
                />
                <CheckboxField
                  className="min-w-0 text-xs"
                  label="Landform"
                  checked={drive.showLandform}
                  onCheckedChange={() => onDriveChange({ showLandform: !drive.showLandform })}
                />
                <CheckboxField
                  className="min-w-0 text-xs"
                  label="Distance haze"
                  checked={drive.haze}
                  onCheckedChange={() => onDriveChange({ haze: !drive.haze })}
                />
              </div>
              {drive.showEvqo && (
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-3xs text-muted-foreground">
                  {(Object.entries(EVQO_COLORS) as Array<[EvqoCode, string]>).map(([code, color]) => (
                    <span key={code} className="inline-flex items-center gap-1" title={EVQO_NAMES[code]}>
                      <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: color }} />
                      {code}
                    </span>
                  ))}
                </p>
              )}
            </Group>
            <Group title="Figure">
              <Row
                label="Export's figure style"
                info={
                  <InfoTip label="About previewing the export's figure style">
                    Drapes the figure style Save &amp; export draws its figures in (chosen in its analysis sheet&apos;s
                    options; now {exportFigureStyleName ?? 'PGMaps\u2019 default'}) over the terrain, which hides its
                    outlines behind nearer ridges, as the sheet does. Display only: the export reads its own choice
                    whether or not it is previewed here.
                  </InfoTip>
                }
              >
                <StyledSelect
                  aria-label="Preview the export's figure style"
                  className={SELECT_CLASS}
                  value={drive.previewFigureStyle ? 'on' : 'off'}
                  onChange={(event) => onDriveChange({ previewFigureStyle: event.target.value === 'on' })}
                >
                  <option value="off">Not shown</option>
                  <option value="on">Preview</option>
                </StyledSelect>
              </Row>
            </Group>
          </>
        )}

        {tab === 'trees' && (
          <>
            <Group title="Drawing">
              <Row
                label="While moving"
                info={
                  <InfoTip label="About drawing while moving">
                    Lighter draws the road view at a lower resolution while it moves and at the screen&apos;s own half a
                    second after it stops: on a high-density screen that is about 60% fewer pixels a frame, for a
                    smoother drive on a slower computer. Sharper draws four times the pixels on an ordinary screen, so
                    distant trees glitter less as the view turns; it needs a faster computer and changes nothing on a
                    high-density screen. Saved views and images are taken still, at full resolution.
                  </InfoTip>
                }
              >
                <StyledSelect
                  aria-label="While moving"
                  className={SELECT_CLASS}
                  value={drive.movingResolution}
                  onChange={(event) =>
                    onDriveChange({ movingResolution: event.target.value as DriveState['movingResolution'] })
                  }
                >
                  <option value="full">Full resolution</option>
                  <option value="reduced">Lighter</option>
                  <option value="finer">Sharper</option>
                </StyledSelect>
              </Row>
              <Row label="Display quality">
                <StyledSelect
                  aria-label="Display quality"
                  className={SELECT_CLASS}
                  value={drive.quality}
                  onChange={(event) => onDriveChange({ quality: event.target.value as DriveState['quality'] })}
                >
                  <option value="auto">Default</option>
                  <option value="detailed">Detailed</option>
                  <option value="fast">Faster</option>
                </StyledSelect>
              </Row>
              <Row
                label="Renderer"
                info={
                  <InfoTip label="About the renderer">
                    Each renderer follows the road view&apos;s camera and uses its terrain, stands and openings.
                    SmartImposter draws the live view. PGMaps provides the analysis and saved images. Worldgen and
                    Nanite can also draw the analysis sheet.
                    {ROAD_RENDERERS.map((entry) => (
                      <span key={entry.id} className="mt-1 block">
                        <b>{entry.label}</b> ({entry.licence}): {entry.summary}
                      </span>
                    ))}
                  </InfoTip>
                }
              >
                <StyledSelect
                  aria-label="Renderer"
                  className={SELECT_CLASS}
                  value={drive.renderer}
                  onChange={(event) => onDriveChange({ renderer: event.target.value as RoadRendererId })}
                >
                  {ROAD_RENDERERS.map((entry) => {
                    const reason = roadRendererUnavailable(entry.id, {
                      url: roadRendererUrl(entry.id, import.meta.env),
                      webGpu: typeof navigator !== 'undefined' && 'gpu' in navigator,
                    })
                    return (
                      <option key={entry.id} value={entry.id} disabled={!!reason} title={reason ?? undefined}>
                        {entry.label}
                      </option>
                    )
                  })}
                </StyledSelect>
              </Row>
              {roadRendererUrl('nanite', import.meta.env) && (
                <Row
                  label="Nanite trees"
                  info={
                    <InfoTip label="About keeping grown trees">
                      Nanite Forest grows each tree type when its page starts, which takes about a second. Kept in this
                      browser, the next start skips that. They take about 120 MB for one scene&apos;s tree types and at
                      most about 300 MB; set back to Not kept, the engine deletes them the next time it starts. The
                      choice is this browser&apos;s, not the scene&apos;s, and changes no picture or figure.
                    </InfoTip>
                  }
                >
                  <StyledSelect
                    aria-label="Nanite Forest grown trees"
                    className={SELECT_CLASS}
                    value={engineOptions.keepGrownTrees ? 'kept' : 'off'}
                    onChange={(event) => setEngineBrowserOptions({ keepGrownTrees: event.target.value === 'kept' })}
                  >
                    <option value="off">Not kept</option>
                    <option value="kept">Kept in this browser</option>
                  </StyledSelect>
                </Row>
              )}
              {drive.renderer !== 'pgmaps' && (
                <>
                  <EngineRenderControls renderer={drive.renderer} />
                  {siteClockRows('engine')}
                  <Row
                    label="Sun"
                    info={
                      <InfoTip label="About the sun">
                        True position lights the scene from where the sun is at that moment: low and long-shadowed near
                        sunset, and no sunlight at night. Kept to daylight lets the engine lift a low sun and move a
                        night clock to dusk, for a picture that stays lit. The status line names the sun the light came
                        from.
                      </InfoTip>
                    }
                  >
                    <StyledSelect
                      aria-label="Engine sun"
                      className={SELECT_CLASS}
                      value={drive.engineEnvironment.sun}
                      onChange={(event) =>
                        setEnvironment({ sun: event.target.value as EngineEnvironmentChoice['sun'] })
                      }
                    >
                      <option value="true">True position</option>
                      <option value="daylight">Kept to daylight</option>
                    </StyledSelect>
                  </Row>
                  <Row
                    label="Exposure"
                    info={
                      <InfoTip label="About engine exposure">
                        Tree Lab adjusts the whole image for each renderer using a pine stand in low sunlight. Check the
                        result at midday. Choose 0 stops to restore the original exposure. Lighting does not affect
                        sightline measurements.
                      </InfoTip>
                    }
                  >
                    <StyledSelect
                      aria-label="Engine exposure"
                      className={SELECT_CLASS}
                      value={drive.engineEnvironment.exposureStops ?? 0}
                      onChange={(event) => {
                        const value = event.target.value
                        setEnvironment({ exposureStops: value === 'tree-lab' ? value : Number(value) })
                      }}
                    >
                      <option value="tree-lab">
                        Tree Lab ({labStops > 0 ? '+' : '−'}
                        {Math.abs(labStops)} EV)
                      </option>
                      <option value={-1}>−1 stop</option>
                      <option value={0}>0 stops</option>
                      <option value={1}>+1 stop</option>
                      <option value={2}>+2 stops</option>
                    </StyledSelect>
                  </Row>
                  {(['canopyEV', 'groundEV'] as const).map((field) => {
                    const label = field === 'canopyEV' ? 'Canopy light' : 'Ground light'
                    return (
                      <Row key={field} label={label}>
                        <StyledSelect
                          aria-label={label}
                          className={SELECT_CLASS}
                          value={drive.engineEnvironment[field] ?? 0}
                          onChange={(event) => setEnvironment({ [field]: Number(event.target.value) })}
                        >
                          {[-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2].map((ev) => (
                            <option key={ev} value={ev}>
                              {ev > 0 ? '+' : ''}
                              {ev} EV
                            </option>
                          ))}
                        </StyledSelect>
                      </Row>
                    )
                  })}
                  <Row
                    label="Forest floor"
                    info={
                      <InfoTip label="About forest floor colours">
                        BC forest uses the same colours for litter, moss and cut ground across renderers. Ground cover
                        and shadows still depend on the renderer.
                      </InfoTip>
                    }
                  >
                    <StyledSelect
                      aria-label="Forest floor"
                      className={SELECT_CLASS}
                      value={drive.engineEnvironment.bcForestFloor ? 'bc' : 'default'}
                      onChange={(event) => setEnvironment({ bcForestFloor: event.target.value === 'bc' })}
                    >
                      <option value="default">Renderer default</option>
                      <option value="bc">BC forest</option>
                    </StyledSelect>
                  </Row>
                  <Row label="Ground">
                    <StyledSelect
                      aria-label="Engine ground"
                      className={SELECT_CLASS}
                      value={drive.engineEnvironment.ground}
                      onChange={(event) =>
                        setEnvironment({ ground: event.target.value as EngineEnvironmentChoice['ground'] })
                      }
                    >
                      <option value="bare">Bare</option>
                      <option value="snow">Snow</option>
                    </StyledSelect>
                  </Row>
                  <Row label="Weather">
                    <StyledSelect
                      aria-label="Engine weather"
                      className={SELECT_CLASS}
                      value={drive.engineEnvironment.weather}
                      onChange={(event) =>
                        setEnvironment({ weather: event.target.value as EngineEnvironmentChoice['weather'] })
                      }
                    >
                      {ENGINE_WEATHER.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.label}
                        </option>
                      ))}
                    </StyledSelect>
                  </Row>
                  <Row
                    label="Clouds"
                    info={
                      <InfoTip label="About clouds">
                        How much of the sky is under cloud in clear weather; a clear sky by default, so nothing above
                        the ridge pulls the eye from the blocks. Every engine draws this much cloud, so two renderers
                        can be compared under one sky. Overcast, rain and snow are fully clouded.
                      </InfoTip>
                    }
                  >
                    <StyledSelect
                      aria-label="Engine clouds"
                      className={SELECT_CLASS}
                      disabled={drive.engineEnvironment.weather !== 'clear'}
                      value={String(drive.engineEnvironment.cloudCover)}
                      onChange={(event) => setEnvironment({ cloudCover: Number(event.target.value) })}
                    >
                      {ENGINE_CLOUDS.map((entry) => (
                        <option key={entry.value} value={String(entry.value)}>
                          {entry.label}
                        </option>
                      ))}
                    </StyledSelect>
                  </Row>
                  <Row
                    label="Visibility"
                    info={
                      <InfoTip label="About visibility">
                        How far one can see: the haze every engine lays over distance (Koschmieder&apos;s law, the
                        farthest slope fading to the sky at this range). The same setting gives the same haze in every
                        renderer.
                      </InfoTip>
                    }
                  >
                    <StyledSelect
                      aria-label="Engine visibility"
                      className={SELECT_CLASS}
                      value={String(drive.engineEnvironment.visibilityKm)}
                      onChange={(event) => setEnvironment({ visibilityKm: Number(event.target.value) })}
                    >
                      {ENGINE_VISIBILITY.map((entry) => (
                        <option key={entry.value} value={String(entry.value)}>
                          {entry.label}
                        </option>
                      ))}
                    </StyledSelect>
                  </Row>
                  <Row
                    label="Look"
                    info={
                      <InfoTip label="About the look">
                        VIA convention draws as the consultants&apos; renders do: a dark olive canopy, little haze to
                        8–10 km, mirror lakes and a cloudless sky. Photo match draws as a photograph: haze from
                        Visibility, blue-grey far forest and wind-rippled water. Neither changes a figure.
                      </InfoTip>
                    }
                  >
                    <StyledSelect
                      aria-label="Engine look"
                      className={SELECT_CLASS}
                      value={drive.engineEnvironment.look ?? 'via'}
                      onChange={(event) =>
                        setEnvironment({ look: event.target.value as NonNullable<EngineEnvironmentChoice['look']> })
                      }
                    >
                      {ENGINE_LOOKS.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.label}
                        </option>
                      ))}
                    </StyledSelect>
                  </Row>
                </>
              )}
            </Group>
            {roadsideDemo && drive.renderer === 'pgmaps' && (
              <Group title="Roadside demo">
                <CheckboxField
                  className="text-xs"
                  label="Preview TreeGen forest"
                  checked={!!drive.forestScenario}
                  onCheckedChange={(enabled) => onDriveChange({ forestScenario: enabled ? baseline : undefined })}
                />
                {drive.forestScenario && (
                  <>
                    <p className="text-xs text-muted-foreground">
                      The nearest 300 m use simulated trees on the existing terrain. Mortality is illustrative and needs
                      field calibration. The assessment stays unchanged.
                    </p>
                    <ForestScenarioControls
                      scenario={drive.forestScenario}
                      change={(forestScenario) => onDriveChange({ forestScenario })}
                      observations={<ForestObservations pair={roadsideObservations} />}
                    />
                  </>
                )}
              </Group>
            )}
            <Group title="Trees">
              <Row
                label="Tree shading"
                info={
                  <InfoTip label="About tree shading">
                    Lit shades each tree as a crown: the sunny side brighter, the lower crown in its own shade, light
                    through the needles when you look toward the sun. Flat draws each tree in the drawing&apos;s own
                    colours. Either way every tree covers the same part of the view, so screening and every number are
                    unchanged.
                  </InfoTip>
                }
              >
                <StyledSelect
                  aria-label="Tree shading"
                  className={SELECT_CLASS}
                  value={drive.treeLook}
                  onChange={(event) => onDriveChange({ treeLook: event.target.value as DriveState['treeLook'] })}
                >
                  <option value="lit">Lit</option>
                  <option value="flat">Flat</option>
                </StyledSelect>
              </Row>
              <Row
                label="Tree light"
                info={
                  <InfoTip label="About tree light">
                    Fixed lights every tree from one direction, high in the northeast, as the page always has. The real
                    sun never stands there in B.C., so another renderer lights the view from elsewhere. Site date and
                    time lights them from where the sun is at the date and time set for the view (set below, or in
                    General with another renderer&apos;s options while one draws: the same clock it is given), kept at
                    least 12° above the horizon so a low sun does not turn the stand black. A light only: every tree
                    covers the same part of the view.
                  </InfoTip>
                }
              >
                <StyledSelect
                  aria-label="Tree light"
                  className={SELECT_CLASS}
                  value={drive.treeSun}
                  onChange={(event) => onDriveChange({ treeSun: event.target.value as DriveState['treeSun'] })}
                >
                  <option value="fixed">Fixed</option>
                  <option value="site">Site date and time</option>
                </StyledSelect>
              </Row>
              {drive.treeSun === 'site' && drive.renderer === 'pgmaps' && siteClockRows('trees')}
              {lightNotes && (
                <p className="text-2xs text-muted-foreground" data-testid="tree-light-note">
                  {lightNotes.trees}
                </p>
              )}
              <Row
                label="Tree shadows"
                info={
                  <InfoTip label="About tree shadows">
                    The trees within 140 m lay a soft shadow on the ground, away from the trees&apos; light, so a stem
                    stands on its ground instead of on a flat sheet. A drawing aid: shadows fall on the ground only, are
                    bent over it at three points and can sit a little off steep ground, and no tree covers more or less
                    of the view for them.
                  </InfoTip>
                }
              >
                <StyledSelect
                  aria-label="Tree shadows"
                  className={SELECT_CLASS}
                  value={drive.treeShadows ? 'on' : 'off'}
                  onChange={(event) => onDriveChange({ treeShadows: event.target.value === 'on' })}
                >
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </StyledSelect>
              </Row>
              <Row
                label="Tree colours"
                info={
                  <InfoTip label="About tree colours">
                    By treatment colours the trees of blocks with a stand prescription: before harvest the trees marked
                    to cut, after it the trees kept, and protected trees in both. A colour only: every tree covers the
                    same part of the view, so screening and every number are unchanged.
                  </InfoTip>
                }
              >
                <StyledSelect
                  aria-label="Tree colours"
                  className={SELECT_CLASS}
                  value={drive.treeColours}
                  onChange={(event) => onDriveChange({ treeColours: event.target.value as DriveState['treeColours'] })}
                >
                  <option value="natural">Natural</option>
                  <option value="treatment">By treatment</option>
                </StyledSelect>
              </Row>
              <Row
                label="Burnt stands"
                info={
                  <InfoTip label="About burnt stands">
                    Dead draws the trees inside a BC Wildfire Service perimeter of the last 20 years as standing dead
                    wood. Young trees that have come up since the fire stay green. A perimeter is only the fire&apos;s
                    outer edge: patches inside it that never burnt are not mapped, so this shows the most that can have
                    burnt. A colour only: every tree covers the same part of the view, so screening and every number are
                    unchanged.
                  </InfoTip>
                }
              >
                <StyledSelect
                  aria-label="Burnt stands"
                  className={SELECT_CLASS}
                  value={drive.burntStands}
                  onChange={(event) => onDriveChange({ burntStands: event.target.value as DriveState['burntStands'] })}
                >
                  <option value="alive">Drawn alive</option>
                  <option value="dead">Dead</option>
                </StyledSelect>
              </Row>
              {burntStandsNote && (
                <p className="text-2xs text-muted-foreground" role="status">
                  {burntStandsNote}
                </p>
              )}
              <Row
                label="Species brightness"
                info={
                  <InfoTip label="About species brightness">
                    As drawn, most conifers are 25 to 45% as bright as aspen and birch. In summer Sentinel-2 images of
                    closed BC stands they are 70 to 85%, so a mixed hillside is more even than we draw it. Satellite
                    match brightens each species to that share. Aspen and birch stay as they are. A colour only: every
                    tree covers the same part of the view, so screening and every number are unchanged.
                  </InfoTip>
                }
              >
                <StyledSelect
                  aria-label="Species brightness"
                  className={SELECT_CLASS}
                  value={drive.speciesBrightness}
                  onChange={(event) =>
                    onDriveChange({ speciesBrightness: event.target.value as DriveState['speciesBrightness'] })
                  }
                >
                  <option value="drawn">As drawn</option>
                  <option value="satellite">Satellite match</option>
                </StyledSelect>
              </Row>
              <Row
                label="Detail when stopped"
                info={
                  <InfoTip label="About detail when stopped">
                    While the view moves, every tree is a picture card, which keeps walking and driving smooth. Once it
                    holds still for half a second, the trees within this distance are drawn again as full 3D trees
                    (branches in whorls, foliage sprays) for a better still frame and screenshot. The same trees in the
                    same places, at the same heights and crown widths: nothing about the stand or the numbers changes.
                  </InfoTip>
                }
              >
                <StyledSelect
                  aria-label="Detail when stopped"
                  className={SELECT_CLASS}
                  value={String(drive.detailRadiusMeters)}
                  onChange={(event) => onDriveChange({ detailRadiusMeters: Number(event.target.value) })}
                >
                  <option value="0">Off</option>
                  <option value="80">Within 80 m</option>
                  <option value="150">Within 150 m</option>
                  <option value="250">Within 250 m</option>
                </StyledSelect>
              </Row>
              <Row
                label="Distant trees"
                info={
                  <InfoTip label="About distant trees">
                    Out to 8 km stands a coarse stand on the hills behind a small scene, one tree for every 160 m, on
                    coarser terrain and the inventory&apos;s open ground read for the purpose: water, rock, meadow and
                    other open ground stay clear, and ground that could not be read stays empty. A drawing only: a saved
                    view&apos;s pictures show the distant trees (and its <em>with drawn timber</em> figure counts them),
                    but its pixel figure, the camera, the sightline run and the scene given to another renderer keep the
                    road view&apos;s own ground and timber.
                  </InfoTip>
                }
              >
                <StyledSelect
                  aria-label="Distant trees"
                  className={SELECT_CLASS}
                  value={drive.distantTrees ? 'on' : 'off'}
                  onChange={(event) => onDriveChange({ distantTrees: event.target.value === 'on' })}
                >
                  <option value="off">Off</option>
                  <option value="on">Out to 8 km</option>
                </StyledSelect>
              </Row>
              {drive.distantTrees && distantTreesNote && (
                <p className="text-2xs text-muted-foreground" role="status">
                  {distantTreesNote}
                </p>
              )}
            </Group>
          </>
        )}

        {tab === 'water' && (
          <Group title="Water">
            {drive.renderer !== 'pgmaps' ? (
              <Row
                label="Wind"
                info={
                  <InfoTip label="About wind">
                    Wind over water: calm draws a mirror lake with the far shore in it, and more wind ripples it until
                    it reflects the sky more than the shore. Display only.
                  </InfoTip>
                }
              >
                <StyledSelect
                  aria-label="Engine wind"
                  className={SELECT_CLASS}
                  disabled={stillWater}
                  value={stillWater ? '0' : String(drive.engineEnvironment.windMs ?? 0)}
                  onChange={(event) => setEnvironment({ windMs: Number(event.target.value) })}
                >
                  {ENGINE_WIND.map((entry) => (
                    <option key={entry.value} value={String(entry.value)}>
                      {entry.label}
                    </option>
                  ))}
                </StyledSelect>
              </Row>
            ) : (
              <p className="text-2xs text-muted-foreground">
                PGMaps draws lakes and rivers from the map. The wind over water is set here while another renderer draws
                the road view.
              </p>
            )}
            {drive.renderer === 'smartimposter' && (
              <p className="text-2xs text-muted-foreground">
                {stillWater
                  ? 'VIA convention keeps the water still. To see ripples, choose Photo match under Trees → Look, then set the wind here.'
                  : 'Calm water mirrors the visible shore. Try Light for gentle ripples. Stronger wind breaks up the reflection.'}
              </p>
            )}
          </Group>
        )}

        {/* Roads: how roads and forest service roads are drawn in the road view. Add each setting as an OptionRow
            (`Row`) inside this Group; the tab's id is 'roads'. */}
        {tab === 'roads' && (
          <Group title="Roads">
            {roads ? (
              <RoadOptionsRows {...roads} />
            ) : (
              <p className="text-2xs text-muted-foreground">No road settings yet.</p>
            )}
          </Group>
        )}
      </div>
    </div>
  )
}

/** The road view bar's *View options* button and its panel. */
export function RoadViewOptionsButton(props: Parameters<typeof RoadViewOptions>[0]) {
  return (
    <ToolbarPopover
      label="View options"
      icon={<SlidersHorizontal className="size-3.5" aria-hidden="true" />}
      count={roadViewOptionsCount(props.drive)}
      width={344}
      touchSize="default"
    >
      {/* The popover adds no padding of its own; the panel pads its tabs and their content itself. */}
      <RoadViewOptions {...props} />
    </ToolbarPopover>
  )
}

/**
 * The road view bar's *Drawn timber* button: the timber the view is drawn with, beside *View options* rather than in
 * the sidebar, so it is changed where its effect is seen. A drawing only; the figures never change.
 */
export function DrawnTimberButton(props: Parameters<typeof DrawnTimberPanel>[0]) {
  return (
    <ToolbarPopover
      label="Drawn timber"
      icon={<Trees className="size-3.5" aria-hidden="true" />}
      width={320}
      touchSize="default"
    >
      <div className="p-3">
        <DrawnTimberPanel {...props} />
      </div>
    </ToolbarPopover>
  )
}
