import type { Histogram, HistogramBin } from './histogram'
import type { Bins, Panel, Panels, Trace } from '../../vendor/graph-kit/src/analysis'

/** Use the same points as Geo Toolkit. No replacement of gaps with a baseline. */
export interface FigureLine {
  label: string
  color?: string
  dashed?: boolean
  points: Trace['points']
}
export function axisLabels(xs: readonly number[], format: (x: number) => string, limit = 6) {
  const values = [...new Set(xs)].sort((a, b) => a - b)
  const step = Math.max(1, Math.ceil((values.length - 1) / (limit - 1)))
  return values.filter((_, i) => i % step === 0).map((value) => ({ value, label: format(value) }))
}
export function linePanel(label: string, unit: string, lines: readonly FigureLine[], band?: string): Panel {
  const series = lines
    .filter((l) => l.points.length)
    .map((l) => ({
      name: l.label,
      color: l.color?.match(/^#[\da-f]{6}$/i)?.[0],
      dashed: l.dashed,
      band: l.points.some((p) => p.range) ? band : undefined,
      points: l.points,
    }))
  return { label, unit, series }
}
export function panelsFigure(
  title: string,
  xLabel: string,
  panels: readonly Panel[],
  details: Partial<Pick<Panels, 'source' | 'ticks' | 'marker' | 'domain' | 'maxGap'>> = {},
  description?: string,
): Panels {
  return { kind: 'panels', version: 1, options: { title, description }, xLabel, panels, ...details }
}
export function histogramFigure(
  h: Histogram,
  label: string,
  unit: string,
  markers: readonly { label: string; value: number }[],
  color?: (bin: HistogramBin) => string,
): Bins {
  const bins = h.bins.map((bin) => {
    const paint = color?.(bin)
    const rgb = paint?.match(/^rgb\((\d+) (\d+) (\d+)\)$/)
    const hex =
      rgb && rgb.slice(1).every((n) => Number(n) <= 255)
        ? '#' +
          rgb
            .slice(1)
            .map((s) => Number(s).toString(16).padStart(2, '0'))
            .join('')
        : paint
    return { ...bin, color: hex?.match(/^#[\da-f]{6}$/i)?.[0] }
  })
  return {
    kind: 'histogram',
    version: 1,
    unit,
    options: {
      title: label,
      description: 'Each bin includes its lower edge. The last bin also includes its upper edge.',
    },
    bins,
    below: h.below,
    above: h.above,
    missing: h.missing,
    markers: markers.filter((m) => Number.isFinite(m.value)),
  }
}
