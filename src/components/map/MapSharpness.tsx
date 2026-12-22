/**
 * Draws a map at twice its width and height on a screen that shows one pixel for each, and lets the browser average it
 * down. A forest is thousands of edges finer than a pixel: as the camera turns, a pixel lands on a tree in one frame
 * and beside it in the next, and the stand glitters. Measured on the road view's and the ski map's own trees by
 * `scripts/forestry/shimmer` (its README has the figures). A dense screen already draws that fine and is left alone.
 *
 * Four times the pixels, so always a reader's choice, never a default.
 */
import { useEffect } from 'react'
import { useMap } from '@/components/ui/map'

export const SHARP_PIXEL_RATIO = 2

/** The ratio a sharper map is drawn at on a screen of `deviceRatio`: never below the screen's own. */
export function sharpPixelRatio(deviceRatio: number): number {
  return Math.max(deviceRatio, SHARP_PIXEL_RATIO)
}

export function MapSharpness({ active }: { active: boolean }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!active || !isLoaded || !map) return
    const device = () => window.devicePixelRatio || 1
    if (sharpPixelRatio(device()) === device()) return
    map.setPixelRatio(sharpPixelRatio(device()))
    return () => {
      map.setPixelRatio(device())
    }
  }, [active, isLoaded, map])
  return null
}
