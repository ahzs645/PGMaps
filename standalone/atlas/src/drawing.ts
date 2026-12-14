import type { Scene } from './model'
export type ArtProps = { scene: Scene; index: number }
export type GlyphProps = { d: string; color: string; size: number; fill?: boolean }
export type ShadeProps = { colors: string[]; vertical?: boolean }
export function strokes(scene: Scene) {
  return [
    { path: scene.outline, color: '#effaff', width: 0.55, opacity: 0.58 },
    { path: scene.paths[0], color: '#132037', width: 1.25, opacity: 0.16 },
    { path: scene.paths[0], color: '#f2ffff', width: 0.65, opacity: 0.39 },
    { path: scene.paths[1], color: '#131b32', width: 2.35, opacity: 0.43 },
    { path: scene.paths[1], color: '#ffffff', width: 1.18, opacity: 0.68 },
  ]
}
