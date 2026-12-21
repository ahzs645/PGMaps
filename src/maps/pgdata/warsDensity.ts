import { HEATMAP_COLOR_RAMPS } from '@pgmaps/geo-toolkit/map/map-styles'

export const WARS_HEATMAP_PALETTES = {
  spectrum: { label: 'Blue → red', stops: HEATMAP_COLOR_RAMPS.crime },
  viridis: {
    label: 'Purple → yellow',
    stops: [
      [0, 'rgba(68,1,84,0)'],
      [0.15, '#440154'],
      [0.35, '#3b528b'],
      [0.55, '#21918c'],
      [0.75, '#5ec962'],
      [1, '#fde725'],
    ],
  },
  fire: {
    label: 'Yellow → red',
    stops: [
      [0, 'rgba(255,255,178,0)'],
      [0.15, '#ffffb2'],
      [0.35, '#fecc5c'],
      [0.55, '#fd8d3c'],
      [0.75, '#f03b20'],
      [1, '#bd0026'],
    ],
  },
} as const

export interface WarsHeatmapSettings {
  scale: 'relative' | 'fixed'
  palette: keyof typeof WARS_HEATMAP_PALETTES
  weighting: 'records' | 'animals'
  intensity: number
  radius: number
  opacity: number
}

export const DEFAULT_WARS_HEATMAP: WarsHeatmapSettings = {
  scale: 'relative',
  palette: 'spectrum',
  weighting: 'records',
  intensity: 35,
  radius: 20,
  opacity: 65,
}

export function parseWarsHeatmapSettings(value: string | null): WarsHeatmapSettings {
  const [palette, weighting, intensity, radius, opacity, scale] = (value ?? '').split(',')
  const bounded = (raw: string | undefined, fallback: number, min: number, max: number) => {
    const n = Number(raw)
    return raw?.trim() && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
  }
  return {
    // Older shared links retain their manual scale; new maps use relative density.
    scale: scale === 'fixed' || (value && !scale) ? 'fixed' : 'relative',
    palette: palette === 'viridis' || palette === 'fire' ? palette : 'spectrum',
    weighting: weighting === 'animals' ? 'animals' : 'records',
    intensity: bounded(intensity, DEFAULT_WARS_HEATMAP.intensity, 1, 200),
    radius: bounded(radius, DEFAULT_WARS_HEATMAP.radius, 5, 60),
    opacity: bounded(opacity, DEFAULT_WARS_HEATMAP.opacity, 0, 100),
  }
}

export function serializeWarsHeatmapSettings(settings: WarsHeatmapSettings): string {
  return [
    settings.palette,
    settings.weighting,
    settings.intensity,
    settings.radius,
    settings.opacity,
    settings.scale,
  ].join(',')
}

export const warsRecordWeight = 0.25
export function warsDensity(settings: WarsHeatmapSettings, relativeIntensity = 1) {
  return {
    intensityStops:
      settings.scale === 'relative'
        ? ([
            [0, relativeIntensity],
            [24, relativeIntensity],
          ] as const)
        : ([
            [8, (settings.intensity / 100) * 0.56],
            [11, settings.intensity / 100],
            [14, (settings.intensity / 100) * 1.52],
          ] as const),
    radiusStops: [
      [8, settings.radius * 0.53],
      [11, settings.radius],
      [14, settings.radius * 1.53],
    ] as const,
    opacity: settings.opacity / 100,
    colorRamp: WARS_HEATMAP_PALETTES[settings.palette].stops,
  }
}
