/**
 * The LiDAR workspace's map choices that every tool's map follows (`docs/state-atoms.md`,
 * **State-carrying contexts**): the basemap and 3D terrain. They were state carried by the
 * `lidarFrame` context; each map now reads only the atom it draws from, so a basemap change no
 * longer re-renders every child of the frame. The frame context keeps the handles (the tool, the
 * layer gallery, `openTool`).
 *
 * Outside the workspace (a test, a fixture page, a map mounted without `ToolState`) these read
 * their defaults, `map` and off, which is what a missing frame gave before. Portable.
 */
import { Atom } from 'effect/reactivity'
import type { ImageryBasemap } from '@/components/ui/imagery-basemap'

/** `BasemapChoice`: the shared Map / Satellite choice, or `none` for a plain background. */
export type LidarBasemap = ImageryBasemap | 'none'

export const basemapAtom = Atom.make<LidarBasemap>('map').pipe(Atom.keepAlive, Atom.withLabel('lidar:basemap'))

/** Every LiDAR map raised onto the app's light regional terrain (`RegionalTerrain`). */
export const terrain3dAtom = Atom.make(false).pipe(Atom.keepAlive, Atom.withLabel('lidar:terrain-3d'))
