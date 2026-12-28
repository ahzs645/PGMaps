import type { MapData } from '../../modules/map-data'

/** Fabric can mount the source after the style callback. Once attached, wait
 * for real elevation on a hill before moving the camera or inserting trees.
 * A general offline area may have its centre outside the saved tiles. */
export function attachTerrain(
  bridge: Pick<MapData, 'setTerrain' | 'hasTerrainElevation'>,
  tag: number,
  source: string,
  exaggeration: number,
  waitForGround: boolean,
  complete: (ready: boolean) => void,
  /** Elevation streamed from a website needs longer than a file on the phone. */
  patience = 5000,
) {
  let stopped = false
  let detached: Promise<unknown> | undefined
  let attached = false
  let retry: ReturnType<typeof setTimeout>
  const deadline = setTimeout(() => finish(false), patience)
  function stop() {
    clearTimeout(deadline)
    clearTimeout(retry)
    if (detached) return detached
    stopped = true
    detached = bridge.setTerrain?.(tag, source, 0).catch(() => {}) ?? Promise.resolve()
    return detached
  }
  function finish(ready: boolean) {
    if (stopped) return
    clearTimeout(deadline)
    if (!ready) stop()
    complete(ready)
  }
  async function check(attempt: number) {
    if (stopped) return
    try {
      if (!attached) attached = !!(await bridge.setTerrain?.(tag, source, exaggeration))
      if (stopped) return
      if (attached && (!waitForGround || !bridge.hasTerrainElevation || (await bridge.hasTerrainElevation(tag))))
        return finish(true)
      if (!attached && attempt >= 10) return finish(false)
      if (!stopped) retry = setTimeout(() => void check(attempt + 1), 100)
    } catch {
      finish(false)
    }
  }
  void check(0)
  return stop
}
