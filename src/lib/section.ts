/** Sections drawn by GraphKit: describe the layers once for the page, a canvas and the report figure. */
export {
  differenceAreas,
  drawAxes,
  drawLayers,
  frameTicks,
  layerExtent,
  layerParts,
  roundTicks,
  sectionFigure,
  sectionFrame,
  valueAt,
  wrapFrame,
  type Frame,
  type Layer,
  type LayerPoint,
  type Rule,
} from '../../vendor/graph-kit/src/section'
export { placeLabels } from '../../vendor/graph-kit/src/labels'
export { textWidth } from '../../vendor/graph-kit/src/react/textWidth'
export {
  PatternZones,
  SectionAxes,
  SectionLayers,
  SectionPlot,
  type AxisInk,
  type AxisSpec,
} from '../../vendor/graph-kit/src/react/SectionPlot'

/** The reading that follows the cursor. */
export const SECTION_TIP =
  'rounded-md border bg-popover px-2 py-1 text-2xs text-popover-foreground shadow-sm tabular-nums'
