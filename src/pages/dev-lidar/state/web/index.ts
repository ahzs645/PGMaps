/**
 * The LiDAR workspace's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**):
 * state whose type is the browser's or a browser library's. Everything else in `state/` is portable.
 */
import { useAtomValue } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import type { ElevationProfile } from 'maplibre-gl-lidar'

/**
 * The cross-section the map's transect draws, written by the map (`NativeLidarMap`, at most every
 * half second while it changes) and read by the transect pane alone, so the workspace around them no
 * longer re-renders for each new profile.
 */
export const transectProfileAtom = Atom.make<ElevationProfile | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('lidar:transect-profile'),
)

export const useTransectProfile = () => useAtomValue(transectProfileAtom)
