import { useEffect, useMemo, useState } from 'react'

import { readSceneWater, sceneWaterBox, type Box, type SceneWater } from './sceneWater'
import type { PolygonGeometry } from './visibility'
import { inventoryFetch } from '@/lib/offline/inventoryCopies'

/**
 * The scene's water (`sceneWater.ts`): FWA and TRIM over the scene's box rounded to its grid, read once per box with
 * `inventoryFetch`. Until it answers, or when it fails, the basemap's loaded water stands in, and `read` says which
 * (`sceneWaterNote`). Keyed by the rounded box, so an edit that keeps the box reads nothing again.
 */
export function useSceneWater(
  bounds: Box | null,
  basemapWater: PolygonGeometry[],
): { water: PolygonGeometry[]; read: SceneWater | null } {
  const box = useMemo(() => (bounds ? sceneWaterBox(bounds) : null), [bounds])
  const key = box ? box.join(',') : ''
  const [read, setRead] = useState<SceneWater | null>(null)
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const asked = key.split(',').map(Number) as Box
    readSceneWater(asked, inventoryFetch, { signal: controller.signal }).then(
      (answer) => {
        if (!controller.signal.aborted) setRead(answer)
      },
      () => {},
    )
    return () => controller.abort()
  }, [key])
  const current = read && read.box.join(',') === key ? read : null
  return useMemo(
    () => ({ water: current?.status === 'ready' ? current.water : basemapWater, read: current }),
    [current, basemapWater],
  )
}
