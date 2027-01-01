import type { Scene } from '@/lib/fieldNotes/scene'

export type SearchInput = {
  scene: Scene
  pixels: { width: number; height: number; data: Uint8ClampedArray | Uint8Array }
  calibrate?: boolean
  radius?: 250 | 1000
  radial?: number
  fov: number
}
export type Suggestion = {
  radial?: number
  fov?: number
  eye?: import('@/lib/fieldNotes/alignment').Eye
  bearing: number
  pitch: number
  roll: number
  agreement: number
  columns: number
}
export type Match = (input: SearchInput, signal: AbortSignal, progress: (value: number) => void) => Promise<Suggestion>
