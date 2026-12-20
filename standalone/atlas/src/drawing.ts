import { format, type Metric, type Scene } from './model'
export type ArtProps = { scene: Scene; index: number }
export type GlyphProps = { d: string; color: string; size: number; fill?: boolean }
export type ShadeProps = { colors: string[]; vertical?: boolean }
export type LegendProps = {
  colors: string[]
  minLabel: string
  maxLabel: string
  description: string
  overlaySize: 'sm' | 'md' | 'lg'
}

// Both renderers use the layer's fixed colour limits, even when the marker is outside them.
export function legendProps(m: Metric, focus: boolean, small: boolean): LegendProps {
  return {
    colors: m.ramp,
    minLabel: format(m, m.lo, true),
    maxLabel: format(m, m.hi, true),
    description: `${m.title} colour scale from ${format(m, m.lo)} to ${format(m, m.hi)}`,
    overlaySize: focus ? 'lg' : small ? 'sm' : 'md',
  }
}

export function strokes(scene: Scene) {
  if (scene.light)
    return [
      { path: scene.outline, color: '#253950', width: 0.6, opacity: 0.42 },
      { path: scene.paths[0], color: '#3b5068', width: 1.25, opacity: 0.23 },
      { path: scene.paths[0], color: '#fff', width: 0.65, opacity: 0.74 },
      { path: scene.paths[1], color: '#41546a', width: 2.35, opacity: 0.45 },
      { path: scene.paths[1], color: '#fff', width: 1.18, opacity: 0.92 },
    ]
  return [
    { path: scene.outline, color: '#effaff', width: 0.55, opacity: 0.58 },
    { path: scene.paths[0], color: '#132037', width: 1.25, opacity: 0.16 },
    { path: scene.paths[0], color: '#f2ffff', width: 0.65, opacity: 0.39 },
    { path: scene.paths[1], color: '#131b32', width: 2.35, opacity: 0.43 },
    { path: scene.paths[1], color: '#ffffff', width: 1.18, opacity: 0.68 },
  ]
}
