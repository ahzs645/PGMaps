/** What every solid model in the twin shares: ground heights, colours, meshes, and steps that do not jump with zoom. */
import type { SolidMesh } from '@pgmaps/geo-toolkit/calculations/solid-models'
import type { MapRef } from '@/components/ui/map'
import type { Exposure } from './exposure'
import { levelColors, type Point, type TwinLine, type TwinSite } from './model'
import type { TallTreeScene } from './tallTreeLayers'

export type Color = [number, number, number, number]
export type Vertex = [number, number, number]
export interface Held {
  line: string
  from: number
  to: number
}
export interface ModelScene {
  site: TwinSite
  exposures: Exposure[]
  tower: { line: TwinLine; index: number } | null
  /** A place on a pipeline that is being looked at, metres along it. */
  pipe: { line: TwinLine; along: number } | null
  /** Parts of lines that are chosen, metres along them. */
  held: readonly Held[]
  gaps: boolean
  /** Trees tall enough to reach a wire, while they are shown. */
  tallTrees?: TallTreeScene | null
  /** The pipe found on top at a crossing, by the crossing's id. */
  tops?: Record<string, string>
  /** `extend`: the shift key was down, so the choice reaches to here. */
  onTower: (line: string, index: number, extend?: boolean) => void
  onPipe: (line: string, along: number, extend?: boolean) => void
}

export const cream: Color = [255, 246, 222, 255]
export const pink: Color = [255, 190, 212, 255]
export const chosen: Color = [140, 228, 255, 255]
export const material = {
  ambient: 0.62,
  diffuse: 0.62,
  shininess: 18,
  specularColor: [40, 40, 38] as Vertex,
}
export const rgb = (hex: string, alpha = 255): Color => {
  const value = parseInt(hex.slice(1), 16)
  return [value >> 16, (value >> 8) & 255, value & 255, alpha]
}
export const faded = ([r, g, b, a]: Color, share: number): Color => [r, g, b, a * share]
export const mix = (a: number, b: number, share: number) => a + (b - a) * share
/** 0 up to `from`, 1 past `to`, and a smooth rise between. */
export const rise = (value: number, from: number, to: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/** The colour of each part of a line, the worst where two conditions meet. */
export function exposedColor(scene: ModelScene, line: string) {
  const here = scene.exposures.filter((item) => item.line === line)
  return (along: number, slack = 0): string | null => {
    const level = here.reduce<'high' | 'medium' | null>(
      (worst, item) =>
        item.from - slack <= along && item.to + slack >= along && worst !== 'high' ? item.level : worst,
      null,
    )
    return level && levelColors[level]
  }
}

/** Whether a place on a line is in the part that is chosen. */
export function heldOn(scene: ModelScene, line: string) {
  const here = scene.held.filter((item) => item.line === line)
  return (along: number) => here.some(({ from, to }) => along >= from && along <= to)
}
/** The shift key, from a click deck.gl passes on: the map wraps the pointer's own event. */
export const shifted = (event: unknown) => {
  const { srcEvent } = event as { srcEvent?: { shiftKey?: boolean; originalEvent?: { shiftKey?: boolean } } }
  return Boolean((srcEvent?.originalEvent ?? srcEvent)?.shiftKey)
}

// Meshes are built once each and shared by every place.
const meshes = new Map<string, SolidMesh>()
export const meshFor = (key: string, build: () => SolidMesh) => {
  let mesh = meshes.get(key)
  if (!mesh) meshes.set(key, (mesh = build()))
  return mesh
}

/**
 * How many of a row of things to draw so that they stand at least `pixels` apart: every `stride`th, and how far the
 * ones between have come in, 0 to 1. Strides double, so zooming adds things between those already there and never
 * swaps one set for another.
 */
export function nested(spacing: number, pixels: number): { stride: number; between: number } {
  const steps = Math.max(0, Math.log2(pixels / spacing))
  const whole = Math.ceil(steps - 1e-9)
  return { stride: 2 ** whole, between: whole ? rise(whole - steps, 0.35, 0.95) : 0 }
}

/** Heights already read, for the moments when the terrain under a place is being swapped for a finer tile. */
const heights = new Map<string, number>()
/** Ground heights for one drawing of the map. Null far outside the view, or where no terrain has loaded yet. */
export function groundOf(map: MapRef, zoom: number) {
  const bounds = map.getBounds()
  const [west, south, east, north] = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]
  const [wide, tall] = zoom >= 13 ? [0.03, 0.018] : [0.3, 0.2]
  if (heights.size > 60_000) heights.clear()
  return (point: readonly [number, number], key?: string): number | null => {
    const [lng, lat] = point
    if (lng < west - wide || lng > east + wide || lat < south - tall || lat > north + tall) return null
    // The map answers 0 for a place whose tile is missing. No ground here lies at the sea.
    const height = map.queryTerrainElevation([lng, lat]) || null
    if (!key) return height
    if (height === null) return heights.get(key) ?? null
    heights.set(key, height)
    return height
  }
}
export type Ground = ReturnType<typeof groundOf>
/** A point on a mapped path as the drawing libraries want it. */
export const lifted = ([lng, lat]: Point, z: number): Vertex => [lng, lat, z]
