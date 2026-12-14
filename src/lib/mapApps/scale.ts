/** The map renderer supplies its projection and the toolkit's round-distance
 * function. All clients share distances, menu choices and preference validation. */
export const scaleUnits = [
  { value: 'metric', label: 'Metric' },
  { value: 'imperial', label: 'Imperial' },
  { value: 'nautical', label: 'Nautical' },
  { value: 'dual', label: 'Metric and imperial' },
] as const
export const scaleStyles = [
  { value: 'line', label: 'Line' },
  { value: 'blocks', label: 'Alternating blocks' },
] as const

export type ScaleSettings = {
  unit: (typeof scaleUnits)[number]['value']
  style: (typeof scaleStyles)[number]['value']
}
export const defaultScale: ScaleSettings = { unit: 'metric', style: 'line' }

export function scaleSettings(raw: unknown): ScaleSettings {
  if (!raw || typeof raw !== 'object') return defaultScale
  const value = raw as Record<string, unknown>
  return {
    unit: scaleUnits.find((item) => item.value === value.unit)?.value ?? defaultScale.unit,
    style: scaleStyles.find((item) => item.value === value.style)?.value ?? defaultScale.style,
  }
}

type Reading = { meters: number; pixels: number; label: string }
const foot = 0.3048
const mile = 1609.344
const nauticalMile = 1852

export function scaleReading(
  metric: Reading | null,
  unit: ScaleSettings['unit'],
  round: (unitsPerPixel: number, maxPixels: number) => Reading | null,
  maxPixels = 100,
): Reading | null {
  if (!metric || unit === 'metric') return metric
  if (unit === 'dual') {
    const imperial = metric.meters >= mile ? ([mile, 'mi'] as const) : ([foot, 'ft'] as const)
    const equivalent = Number((metric.meters / imperial[0]).toPrecision(3))
    return { ...metric, label: metric.label + ' · ' + equivalent + ' ' + imperial[1] }
  }
  const resolution = metric.meters / metric.pixels
  const [factor, suffix] =
    unit === 'nautical'
      ? ([nauticalMile, 'nmi'] as const)
      : resolution * maxPixels >= mile
        ? ([mile, 'mi'] as const)
        : ([foot, 'ft'] as const)
  const result = round(resolution / factor, maxPixels)
  if (!result) return null
  return {
    meters: result.meters * factor,
    pixels: result.pixels,
    label: Number(result.meters.toPrecision(10)) + ' ' + suffix,
  }
}

export function scaleGroups(settings: ScaleSettings, change: (next: ScaleSettings) => void) {
  return [
    {
      id: 'units',
      label: 'Units',
      choices: scaleUnits.map(({ value, label }) => ({
        id: value,
        label,
        selected: settings.unit === value,
        onPress: () => change({ ...settings, unit: value }),
      })),
    },
    {
      id: 'design',
      label: 'Design',
      choices: scaleStyles.map(({ value, label }) => ({
        preview: value,
        id: value,
        label,
        selected: settings.style === value,
        onPress: () => change({ ...settings, style: value }),
      })),
    },
  ] as const
}
