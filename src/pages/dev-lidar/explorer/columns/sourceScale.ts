import type { ContinuousScale } from '@pgmaps/geo-toolkit/scales'
import { resolveRamp, type Ramp, type Range } from '../attributes'

// Keep count scales usable by the standalone settings decoder, outside the viewer and its web workers.
const countLabel = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 })

export const countModes = [
  { value: 'linear', label: 'Linear' },
  { value: 'log10', label: 'Log₁₀' },
] as const

export const clampModes = [
  { value: 'percentile', label: '1st–95th' },
  { value: 'central', label: '5th–95th' },
  { value: 'full', label: 'Full' },
  { value: 'custom', label: 'Custom' },
] as const

export type CountMode = (typeof countModes)[number]['value']
export type CountLimits = (typeof clampModes)[number]['value']

export function sourceDefaults(id: string): { mode: CountMode; limits: CountLimits } {
  return id === '3793' || id === '3794'
    ? { mode: 'log10', limits: 'central' }
    : { mode: 'linear', limits: 'percentile' }
}

export interface CountScale extends ContinuousScale {
  caption: string
  /** Sample the visual gradient at an evenly spaced screen position. */
  stop: (t: number) => string
}

/** All callers use original positive counts. Only the colour interpolation uses transformed values. */
export function sourceScale(
  domain: Range,
  ramp: Ramp,
  reverse: boolean,
  mode: CountMode,
  limits: CountLimits,
): CountScale {
  const log = mode === 'log10'
  const lo = log ? Math.log10(domain[0]) : domain[0]
  const hi = log ? Math.log10(domain[1]) : domain[1]
  const scale = resolveRamp([lo, hi], ramp, reverse)
  const transform = (value: number | null | undefined) => {
    if (typeof value !== 'number' || value <= 0) return null
    return log ? Math.log10(value) : value
  }
  const style = log ? 'Log₁₀ ' + lo.toFixed(1) + '–' + hi.toFixed(1) : 'Linear'
  const caption = style + ' · ' + clampModes.find((option) => option.value === limits)!.label
  return {
    domain,
    caption,
    gradient: scale.gradient,
    missingColor: scale.missingColor,
    colorForValue: (count) => scale.colorForValue(transform(count)),
    writeRgb: (target, offset, count) => scale.writeRgb(target, offset, transform(count)),
    stop: (t) => scale.colorForValue(lo + (hi - lo) * t),
  }
}

export function countLegend(scale: CountScale) {
  const [min, max] = scale.domain
  return countLabel.format(min) + '–' + countLabel.format(max) + ' points per voxel · ' + scale.caption
}
