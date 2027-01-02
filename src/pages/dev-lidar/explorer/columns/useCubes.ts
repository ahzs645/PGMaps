import { useEffect, useState } from 'react'
import type { SceneGeometry } from '@pgmaps/geo-toolkit/visualizations/react'
import { cubeTriangles } from '../sceneAssembly'

export interface CubeSource {
  /** Centres on the source grid, in the plot's local metres. */
  grid: Float32Array
  lift: Float32Array | undefined
  colors: Uint8Array
  size: number
}

/** Cubes with a gap between them keep all twelve triangles. More of them than this would not fit on many devices. */
export const GAP_LIMIT = 300_000
export const GAP_SCALE = 0.6

/**
 * Cubes of `source`, made after the scene has been drawn without them: a full survey takes a few tenths of a second
 * and about 180 MB. The last cubes stay until the next ones are ready, together with the source they belong to.
 */
export function useCubes<Source extends CubeSource>(source: Source | null, scale: number) {
  const [made, setMade] = useState<{ source: Source; scale: number; mesh: SceneGeometry } | null>(null)
  if (!source && made) setMade(null)
  const ready = made?.source === source && made?.scale === scale
  const waiting = !!made
  useEffect(() => {
    if (!source || ready) return
    // While a slider moves, wait for it to rest instead of making cubes for every step.
    const timer = setTimeout(
      () =>
        setMade({ source, scale, mesh: cubeTriangles(source.grid, source.colors, source.size, scale, source.lift) }),
      waiting ? 150 : 30,
    )
    return () => clearTimeout(timer)
  }, [source, scale, ready, waiting])
  return { made: source ? made : null, ready }
}
