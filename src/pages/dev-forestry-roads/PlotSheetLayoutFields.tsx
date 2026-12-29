import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SheetLayoutEditor, type LayoutSheet } from '@/components/ui/map-sheet-layout-editor'
import { NORTH_ARROW_STYLES, isDefaultLayout } from '@/lib/mapSheet/sheetLayout'
import { REPORT_PAPERS, type ReportChapter, type RoadReportSettings } from './reportSettings'
import {
  DEFAULT_SECTION_GRID,
  PLOT_PANEL_NAMES,
  PLOT_SCALE_BAR_STYLES,
  PLOT_SHEET_HEIGHT,
  SECTION_GRID_LIMITS,
  planFrame,
  plotHeadFoot,
  plotNorthBox,
  plotPanels,
  plotScaleBox,
  SHEET_FRAME,
  TITLE_BLOCK,
  type PlotBookFit,
  type SheetViewId,
} from './plotSheetLayout'
import { chartPanels, chartsBandReserve } from './chartsSheet'
import { chartsOptions } from './reportSettings'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'

/** A plan-and-profile sheet as the layout editor draws it (`plotBook.ts`, `plotSheetLayout.ts`). */
export function plotLayoutSheet(settings: RoadReportSettings): LayoutSheet<SheetViewId> {
  const W = REPORT_PAPERS[settings.paper].viewWidth,
    H = PLOT_SHEET_HEIGHT
  const bands = !!settings.subviews.bands && settings.subviews.profile
  const shown = { plan: settings.subviews.plan, profile: settings.subviews.profile, mass: settings.subviews.mass }
  return {
    width: W,
    height: H,
    k: 1.4,
    neatline: { x: SHEET_FRAME.x, y: SHEET_FRAME.y, w: W - 2 * SHEET_FRAME.x, h: H - 2 * SHEET_FRAME.y },
    title: {
      x: W - SHEET_FRAME.x - TITLE_BLOCK.width,
      y: H - SHEET_FRAME.y - TITLE_BLOCK.height,
      w: TITLE_BLOCK.width,
      h: TITLE_BLOCK.height,
    },
    panels: plotPanels(W, bands, shown),
    names: PLOT_PANEL_NAMES,
    frame: (arranged) => {
      const plan = arranged.find((panel) => panel.id === 'plan')
      const { head, foot } = plotHeadFoot('plan', bands)
      // With the plan turned off the arrow and the bar have no frame: they sit where the plan would.
      return plan
        ? planFrame(W, { top: plan.rect.y + head, height: plan.rect.h - head - foot })
        : planFrame(W, { top: 40, height: bands ? 320 : 380 })
    },
    framePanel: 'plan',
    frameName: 'plan',
    north: (frame, layout) => plotNorthBox(frame, layout),
    scale: (frame, layout) => plotScaleBox(frame, layout),
    northStyles: NORTH_ARROW_STYLES,
    scaleStyles: PLOT_SCALE_BAR_STYLES,
    northDefault: 'needle',
    scaleDefault: 'solid',
    scaleResetLabel: 'Back to its own spot',
  }
}

/** A plan & profile chapter's layout: the plan's north arrow and scale bar, and the views down the sheet. */
export function PlotSheetLayoutFields({
  chapter,
  settings,
  fit,
  onPatch,
}: {
  chapter: ReportChapter
  settings: RoadReportSettings
  fit?: Extract<PlotBookFit, { kind: 'plan-profile' | 'charts' }> | null
  onPatch: (changes: Partial<ReportChapter>) => void
}) {
  return (
    <div className="grid gap-2" data-testid="plot-sheet-layout">
      {!settings.subviews.plan && (
        <p className="text-muted-foreground">Turn the plan on to print its north arrow and scale bar.</p>
      )}
      <SheetLayoutEditor
        sheet={plotLayoutSheet(settings)}
        value={chapter.layout ?? {}}
        onChange={(layout) => onPatch({ layout: isDefaultLayout(layout) ? undefined : layout })}
        fit={fit?.panels}
        hint="Drag the arrow, the scale bar or the blue lines between views; every sheet of this chapter prints this layout, in the HTML and the PDF. Save the setup above to keep it as a preset."
      />
      {!!fit?.legendLeftOut && (
        <p className="flex gap-1.5 text-warning" data-testid="plot-sheet-legend-left-out">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          The legend leaves out {fit.legendLeftOut} {fit.legendLeftOut === 1 ? 'entry' : 'entries'}: it prints one row
          across the sheet. Fewer road components in the plan display, or a wider paper, make room.
        </p>
      )}
    </div>
  )
}

/** A charts sheet as the layout editor draws it: its charts down the sheet, and no plan to place things on. */
export function chartsLayoutSheet(settings: RoadReportSettings, chapter: ReportChapter): LayoutSheet<SheetViewId> {
  const sheet = plotLayoutSheet(settings)
  const options = chartsOptions(chapter)
  const boxes = chartPanels(sheet.width, options.panels, chartsBandReserve(options))
  return {
    ...sheet,
    panels: options.panels.map((id) => ({
      id,
      rect: { x: boxes[id]!.left, y: boxes[id]!.top, w: boxes[id]!.width, h: boxes[id]!.height },
    })),
    framePanel: undefined,
    frame: () => ({ x: 0, y: 0, w: 1, h: 1 }),
    furniture: false,
  }
}

/** A charts chapter's layout: the charts' order and heights down the sheet. */
export function ChartsLayoutFields({
  chapter,
  settings,
  fit,
  onPatch,
}: {
  chapter: ReportChapter
  settings: RoadReportSettings
  fit?: Extract<PlotBookFit, { kind: 'charts' }> | null
  onPatch: (changes: Partial<ReportChapter>) => void
}) {
  const options = chartsOptions(chapter)
  return (
    <div className="grid gap-2" data-testid="charts-sheet-layout">
      <SheetLayoutEditor
        sheet={chartsLayoutSheet(settings, chapter)}
        value={chapter.layout ?? {}}
        onChange={(layout) => onPatch({ layout: isDefaultLayout(layout) ? undefined : layout })}
        // A chart the chapter no longer shows says nothing about these.
        fit={fit?.panels.filter((panel) => options.panels.includes(panel.id as never))}
        hint="Drag the blue lines between charts, type a chart's percent or move it up or down; every sheet of this chapter prints this layout. Save the setup above to keep it as a preset."
      />
    </div>
  )
}

/** A cross-section chapter's grid: how many sections a sheet holds, and a warning when sections are cut. */
export function SectionGridFields({
  chapter,
  fit,
  onPatch,
}: {
  chapter: ReportChapter
  fit?: Extract<PlotBookFit, { kind: 'sections' }> | null
  onPatch: (changes: Partial<ReportChapter>) => void
}) {
  const grid = chapter.sectionGrid ?? DEFAULT_SECTION_GRID
  const set = (next: { columns: number; rows: number }) =>
    onPatch({
      sectionGrid:
        next.columns === DEFAULT_SECTION_GRID.columns && next.rows === DEFAULT_SECTION_GRID.rows ? undefined : next,
    })
  // A grid the last preview was not drawn with says nothing about this one.
  const current = fit && fit.grid.columns === grid.columns && fit.grid.rows === grid.rows ? fit : null
  const field = (key: 'columns' | 'rows', label: string) => (
    <label className="grid gap-1">
      <span className="font-medium">{label}</span>
      <input
        type="number"
        min={1}
        max={SECTION_GRID_LIMITS[key]}
        step={1}
        className={`${FORM_INPUT_CLASS} h-8`}
        value={grid[key]}
        aria-label={`Sections ${key === 'columns' ? 'across' : 'down'} a sheet`}
        onChange={(event) => {
          const value = Number(event.target.value)
          if (Number.isInteger(value) && value >= 1 && value <= SECTION_GRID_LIMITS[key]) set({ ...grid, [key]: value })
        }}
      />
    </label>
  )
  return (
    <fieldset className="grid gap-2" data-testid="section-grid">
      <legend className="mb-1 font-medium text-foreground">Layout</legend>
      <div className="grid grid-cols-2 gap-2">
        {field('columns', 'Sections across')}
        {field('rows', 'Sections down')}
      </div>
      <p className="text-muted-foreground">
        {grid.columns * grid.rows} sections a sheet. Fewer give each more room; at a fixed scale a section wider or
        taller than its cell is cut at the cell&rsquo;s edge.
      </p>
      {current && current.cut > 0 && (
        <div
          role="status"
          className="grid gap-1.5 rounded-md border border-warning-border bg-warning-surface p-2 text-warning-foreground"
          data-testid="section-grid-cut"
        >
          <p className="flex gap-1.5">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {current.cut} of {current.total} sections are cut at their cell&rsquo;s edge at 1:
              {chapter.horizontalScale}.
              {current.room
                ? ` ${current.room.columns} across and ${current.room.rows} down draws every one whole.`
                : ' Even one to a sheet would cut some: choose a smaller scale or automatic.'}
            </span>
          </p>
          {current.room && (
            <Button
              type="button"
              variant="outline"
              size="2xs"
              className="justify-self-start bg-background"
              onClick={() => set(current.room!)}
              data-testid="section-grid-make-room"
            >
              Make room
            </Button>
          )}
        </div>
      )}
      {grid.columns * grid.rows !== DEFAULT_SECTION_GRID.columns * DEFAULT_SECTION_GRID.rows || chapter.sectionGrid ? (
        <Button
          type="button"
          variant="ghost"
          size="2xs"
          className="justify-self-start"
          onClick={() => set(DEFAULT_SECTION_GRID)}
        >
          Back to 4 across and 3 down
        </Button>
      ) : null}
    </fieldset>
  )
}
