/**
 * The LiDAR workspace's map choices that every tool's map follows (`docs/state-atoms.md`,
 * **State-carrying contexts**): the basemap and 3D terrain, and whether the Layers pane that sets them is open. They were state carried by the
 * `lidarFrame` context; each map now reads only the atom it draws from, so a basemap change no
 * longer re-renders every child of the frame. The frame context keeps the handles (the tool, the
 * layer gallery, `openTool`).
 *
 * Outside the workspace (a test, a fixture page, a map mounted without `ToolState`) these read
 * their defaults, `map` and off, which is what a missing frame gave before. Portable.
 */
import { Option } from 'effect'
import { Atom } from 'effect/reactivity'
import type { ImageryBasemap } from '@/components/ui/imagery-basemap'

/** `BasemapChoice`: the shared Map / Satellite choice, or `none` for a plain background. */
export type LidarBasemap = ImageryBasemap | 'none'

export const basemapAtom = Atom.make<LidarBasemap>('map').pipe(Atom.keepAlive, Atom.withLabel('lidar:basemap'))

/** Every LiDAR map raised onto the app's light regional terrain (`RegionalTerrain`). */
export const terrain3dAtom = Atom.make(false).pipe(Atom.keepAlive, Atom.withLabel('lidar:terrain-3d'))

/**
 * The basemap last shown, which showing the basemap again after *None* goes back to. Derived from the choice, so it
 * follows a basemap set anywhere.
 */
export const lastShownBasemapAtom = Atom.make((get): ImageryBasemap => {
  const basemap = get(basemapAtom)
  return basemap !== 'none' ? basemap : Option.getOrElse(get.self<ImageryBasemap>(), () => 'map' as const)
}).pipe(Atom.keepAlive, Atom.withLabel('lidar:last-shown-basemap'))

/**
 * Whether the workspace's Layers pane is open. Not the control's own state: a map's controls are unmounted while its
 * style loads (`MapControls` waits for the style), and hiding or changing the basemap, or the theme, loads one.
 */
export const layersPaneOpenAtom = Atom.make(false).pipe(Atom.keepAlive, Atom.withLabel('lidar:layers-pane-open'))
