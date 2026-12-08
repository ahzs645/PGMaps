import { SheetLayoutEditor, type LayoutSheet } from '@/components/ui/map-sheet-layout-editor'
import { NORTH_ARROW_STYLES, isDefaultLayout, type PanelFit } from '@/lib/mapSheet/sheetLayout'
import {
  DLINE_PANEL_NAMES,
  DLINE_SCALE_BAR_STYLES,
  dLineColumns,
  dLineNorthBox,
  dLinePlanInner,
  dLineScaleBox,
  type DLinePanelId,
  type DLineSheetLayout,
} from './dline/sheetLayout'

/** The D-line sheet as the layout editor draws it (`dline/sheet.ts`): the left column's panels, the plan strip's map. */
export function dLineLayoutSheet(): LayoutSheet<DLinePanelId> {
  const { width, height, m, panels } = dLineColumns()
  const inner = (arranged: readonly { id: DLinePanelId; rect: { x: number; y: number; w: number; h: number } }[]) =>
    dLinePlanInner(arranged.find((panel) => panel.id === 'plan')!.rect)
  return {
    width,
    height,
    k: 1,
    neatline: { x: m, y: m, w: width - 2 * m, h: height - 2 * m },
    title: { x: m, y: m, w: width - 2 * m, h: 44 },
    panels,
    names: DLINE_PANEL_NAMES,
    frame: inner,
    framePanel: 'plan',
    frameName: 'plan strip',
    north: (frame, layout) => dLineNorthBox(frame, layout),
    scale: (frame, layout) => dLineScaleBox(frame, layout),
    scaleHome: (arranged) => {
      const plan = arranged.find((panel) => panel.id === 'plan')!.rect
      const map = dLinePlanInner(plan)
      return { x: map.x - 2, y: plan.y + plan.h - 18, w: map.w * 0.4, h: 14 }
    },
    northStyles: NORTH_ARROW_STYLES,
    scaleStyles: DLINE_SCALE_BAR_STYLES,
    northDefault: 'needle',
    scaleDefault: 'solid',
    scaleResetLabel: 'Back under the strip',
  }
}

/**
 * The D-line sheet's layout: the plan strip's north arrow and scale bar, and the profile, the strip and the
 * assumptions down the left column. Saved with the project's report settings (`RoadReportSettings.dLineLayout`).
 */
export function DLineSheetLayoutFields({
  value,
  onChange,
  fit,
  truncated,
}: {
  value: DLineSheetLayout | undefined
  onChange: (layout: DLineSheetLayout | undefined) => void
  fit?: readonly PanelFit<DLinePanelId>[] | null
  /** Rows the tables in the right column left out on the last preview. */
  truncated?: { stakeout: number; forces: number } | null
}) {
  const left = truncated ? truncated.stakeout + truncated.forces : 0
  return (
    <div className="grid gap-2 text-xs" data-testid="dline-sheet-layout">
      <SheetLayoutEditor
        sheet={dLineLayoutSheet()}
        value={value ?? {}}
        onChange={(layout) => onChange(isDefaultLayout(layout) ? undefined : layout)}
        fit={fit}
        hint="Drag the arrow, the scale bar or the blue lines between panels; the preview prints the sheet. The layout is saved with the project, and the PDF prints it."
      />
      {left > 0 && (
        <p className="text-warning" data-testid="dline-sheet-truncated">
          {tableRowsNotice(truncated!)} They are in the D-line report and its CSV.
        </p>
      )}
    </div>
  )
}

/** A sentence naming the rows the D-line sheet's tables leave out, or '' when none. */
export function tableRowsNotice(truncated: { stakeout: number; forces: number }): string {
  const parts = [
    truncated.stakeout
      ? `the stake-out table leaves out ${truncated.stakeout} row${truncated.stakeout === 1 ? '' : 's'}`
      : '',
    truncated.forces ? `the forces table leaves out ${truncated.forces} row${truncated.forces === 1 ? '' : 's'}` : '',
  ].filter(Boolean)
  if (!parts.length) return ''
  const text = parts.join(' and ')
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
}
