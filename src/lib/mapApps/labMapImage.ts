import { COLOR_SCALES, NULL_COLOR } from '@pgmaps/geo-toolkit/map/map-styles'
import { BIVARIATE_3X3_PALETTE, RESIDUAL_GRADIENT } from '../../maps/scorebuilder/lib/correlationColors'
import { formatMetricValue, getMetricLabel } from '../../maps/scorebuilder/lib/metrics'
import type { ScoreMetricKey, ScoreMetricRangeMap, ScoreMethodSettings } from '../../maps/scorebuilder/types'
import type { ScoreSpread } from '../../maps/scorebuilder/lib/scoreSummaries'
import type { ScorePaletteProfile } from '../../maps/scorebuilder/constants/paletteTypes'
import { scoreScale } from '../../maps/scorebuilder/lib/scoreScale'

/** What a saved map image needs to explain its colours once it is away from the page. */
export type MapImageLegend = (
  | { kind: 'gradient'; title: string; colors: readonly string[]; minLabel: string; maxLabel: string }
  | { kind: 'bivariate'; title: string; palette: readonly (readonly string[])[]; xLabel: string; yLabel: string }
  | { kind: 'categories'; title: string; items: ReadonlyArray<{ color: string; label: string }>; note?: string }
) & {
  /** Some areas on the map have no value; name their colour. */
  noData?: boolean
}

export interface MapImageOptions {
  title: string
  subtitle: string
  legend?: MapImageLegend | null
  filename: string
}

export function indexImageLegend(
  profile: ScorePaletteProfile,
  settings: Pick<ScoreMethodSettings, 'visualOutput' | 'mapColorScale'>,
  spread: ScoreSpread,
): MapImageLegend {
  const scale = scoreScale(profile, settings, spread)
  return {
    kind: 'gradient',
    title: profile.label,
    colors: profile.colors,
    minLabel: scale.min.toFixed(0),
    maxLabel: scale.max.toFixed(0),
  }
}

export function densityImageLegend(
  metric: ScoreMetricKey,
  ranges: ScoreMetricRangeMap,
  noData = false,
): MapImageLegend {
  const range = ranges[metric]
  return {
    kind: 'gradient',
    title: getMetricLabel(metric),
    colors: COLOR_SCALES.amber,
    minLabel: range ? formatMetricValue(metric, range.min, true) : 'Lower',
    maxLabel: range ? formatMetricValue(metric, range.max, true) : 'Higher',
    noData,
  }
}

export function correlationImageLegend(
  x: ScoreMetricKey,
  y: ScoreMetricKey,
  residual: boolean,
  noData = false,
): MapImageLegend {
  return residual
    ? {
        kind: 'gradient',
        title: getMetricLabel(y) + ' against fit',
        colors: RESIDUAL_GRADIENT,
        minLabel: 'Below fit',
        maxLabel: 'Above fit',
        noData,
      }
    : {
        kind: 'bivariate',
        title: 'Bivariate map',
        palette: BIVARIATE_3X3_PALETTE,
        xLabel: getMetricLabel(x),
        yLabel: getMetricLabel(y),
        noData,
      }
}

type Box = { x: number; y: number; width: number; height: number }
type Mark =
  | ({ kind: 'fill'; color: string } & Box)
  | ({ kind: 'gradient'; colors: readonly string[] } & Box)
  | ({ kind: 'map' } & Box)
  | {
      kind: 'text'
      value: string
      x: number
      y: number
      size: number
      color: string
      width: number
      bold: boolean
      align: 'left' | 'right'
    }

/** Same layout in canvas and native SVG, in display pixels. Text y is a baseline. */
export function mapArtwork(options: MapImageOptions, mapWidth: number, mapHeight: number, attribution: string) {
  const width = mapWidth,
    banner = 56,
    footer = 22,
    height = mapHeight + banner + footer
  const marks: Mark[] = []
  function fill(color: string, x: number, y: number, width: number, height: number) {
    marks.push({ kind: 'fill', color, x, y, width, height })
  }
  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    width: number,
    color = '#475569',
    bold = false,
    align: 'left' | 'right' = 'left',
  ) {
    marks.push({ kind: 'text', value, x, y, size, width, color, bold, align })
  }
  fill('#0f172a', 0, 0, width, height)
  text(options.title, 16, 29, 22, width - 32, '#f8fafc', true)
  text(options.subtitle, 16, 48, 13, width - 32, '#94a3b8')
  marks.push({ kind: 'map', x: 0, y: banner, width, height: mapHeight })
  text(attribution || 'Map data © OpenStreetMap contributors', 16, height - 7, 11, width - 32, '#cbd5e1')
  const { legend } = options
  if (legend) {
    const card = Math.min(220, width - 24)
    const keyHeight =
      legend.kind === 'gradient'
        ? 66
        : legend.kind === 'categories'
          ? 36 + legend.items.length * 17 + (legend.note ? 16 : 0)
          : 92
    const boxHeight = keyHeight + (legend.noData ? 17 : 0)
    const left = width - card - 12
    const top = banner + mapHeight - boxHeight - 12
    const x = left + 10,
      y = top + 30,
      inner = card - 20
    fill('rgba(255, 255, 255, 0.94)', left, top, card, boxHeight)
    text(legend.title, x, top + 21, 12, inner, '#0f172a', true)
    if (legend.noData) {
      fill(NULL_COLOR, x, top + keyHeight - 3, 11, 11)
      text('No data', x + 19, top + keyHeight + 7, 11, inner - 19)
    }
    if (legend.kind === 'gradient') {
      marks.push({ kind: 'gradient', colors: legend.colors, x, y, width: inner, height: 9 })
      text(legend.minLabel, x, y + 24, 11, inner / 2)
      text(legend.maxLabel, x + inner, y + 24, 11, inner / 2, '#475569', false, 'right')
    } else if (legend.kind === 'categories') {
      legend.items.forEach((item, i) => {
        fill(item.color, x, y + i * 17, 11, 11)
        text(item.label, x + 19, y + 10 + i * 17, 11, inner - 19)
      })
      if (legend.note) text(legend.note, x, y + 12 + legend.items.length * 17, 11, inner)
    } else {
      // The first palette row is low Y, so it belongs at the bottom.
      legend.palette.forEach((row, i) => row.forEach((color, j) => fill(color, x + j * 16, y + (2 - i) * 16, 16, 16)))
      text('Up · ' + legend.yLabel, x + 58, y + 16, 11, inner - 58)
      text('Right · ' + legend.xLabel, x + 58, y + 36, 11, inner - 58)
    }
  }
  return { marks, width, height }
}
