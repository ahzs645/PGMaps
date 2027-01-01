import { hasRoundedBreaks } from './style'
import { acceptsContext } from './designs'
import type { PlateMedia } from './research/plate'
import { studyFigure } from './research'
import type { AtlasReference } from './research/atlas'
import type { Relief } from './research/relief'
import { analyse } from './analysis'
import { layout } from './layout'
import type { FigureOptions, PublicationSource } from './model'
import { figureSvg } from './svg'

export interface FigureRequest {
  source: PublicationSource
  options: FigureOptions
  context?: PublicationSource
  relief?: Relief
  media?: PlateMedia
}

export function buildFigure({ source, options, context, relief, media }: FigureRequest, reference?: AtlasReference) {
  if (context && !acceptsContext(options.design, context))
    throw Error('This context layer is incompatible with the selected figure style.')
  const analysis = analyse(source, options, context)
  const page = layout(analysis)
  if (media && options.design !== 'plate') throw Error('Select the overview and details style for image panels.')
  if (relief && options.design !== 'susceptibility' && options.design !== 'plate')
    throw Error('Select a four-class area or overview and details design to use a hillshade.')
  const paper = studyFigure(analysis, relief, reference, media)
  if (paper) {
    const { svg, ...study } = paper
    return { analysis, page, svg, study, relief, warnings: page.warnings, width: study.width, height: study.height }
  }
  return {
    analysis,
    page,
    ...figureSvg(analysis, page),
    width: page.width,
    height: page.height,
    study: undefined,
    relief: undefined,
  }
}
export type Figure = ReturnType<typeof buildFigure>

/** Counts, parameters and print geometry only. No individual source attributes in the agent response. */
export function report({ analysis: a, page, warnings, width, height, study }: Figure) {
  const total = a.result.key.reduce((sum, v) => sum + (v.areaKm2 ?? v.count), 0)
  return {
    method: a.options.method,
    design: a.options.design,
    polygonOutline: a.result.kind === 'vector' ? a.result.polygonOutline : undefined,
    study,
    qgisLayoutMm: [page.width, page.height],
    caption: a.caption,
    count: a.count,
    used: a.used,
    omitted: a.count - a.used,
    source: a.provenance.source,
    skippedOnImport: a.provenance.skipped,
    credit: a.options.credit,
    context: a.provenance.context,
    title: a.options.title,
    field:
      a.options.field ||
      (a.result.style.type !== 'simple' && a.options.method === 'layer' ? a.result.style.column : undefined),
    units: a.options.units || undefined,
    labelField: a.options.labelField || undefined,
    classification: a.options.breaks.length
      ? 'custom'
      : a.options.method === 'gi-star'
        ? 'Two-sided normal z, unadjusted'
        : 'classification' in a.result.style
          ? a.result.style.classification
          : a.result.style.type,
    shareDenominator:
      a.options.method === 'kde'
        ? 'positive density pixels'
        : a.options.method === 'idw'
          ? 'valid pixels'
          : a.options.method === 'hex'
            ? 'occupied hexagons'
            : a.options.areaShare
              ? 'sum of polygon areas (km²)'
              : 'filtered features',
    sourceBoundsWgs84: a.geo,
    crs: `EPSG:${a.epsg}`,
    extent: page.extent,
    distanceMeters: a.distance,
    kernel: a.options.method === 'kde' ? a.options.kernel : undefined,
    contextLabelField: a.options.contextLabelField || undefined,
    pageMm: [width, height],
    dpi: a.options.dpi,
    scaleBarMeters: study ? study.statistics?.scaleBarMetres : page.ruler.meters,
    qgisScaleBarMeters: a.epsg === 4326 ? undefined : page.ruler.meters,
    rasterCellMetres: a.result.kind === 'raster' ? a.result.grid.cellSize : undefined,
    breaks: 'breaks' in a.result.style ? a.result.style.breaks : undefined,
    roundedLegend:
      !a.options.breaks.length &&
      !a.options.classField &&
      a.options.method !== 'gi-star' &&
      hasRoundedBreaks(a.result.style),
    observationBreaks: a.observations && 'breaks' in a.observations.style ? a.observations.style.breaks : undefined,
    classes: a.result.key.map(({ label, color, count, areaKm2 }) => ({
      label,
      color,
      count,
      areaKm2,
      fraction: total ? (areaKm2 ?? count) / total : 0,
    })),
    warnings,
  }
}
