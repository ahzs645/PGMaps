import { useCallback, useEffect, useMemo, useState } from 'react'

import {
  readMappedRoads,
  readTenureRoads,
  sceneRoadBox,
  type Box,
  type MappedRoads,
  type TenureRoads,
} from './sceneRoads'
import { inventoryFetch } from '@/lib/offline/inventoryCopies'

/**
 * The scene's mapped roads (`sceneRoads.ts`): the Digital Road Atlas over the scene's box rounded to its grid, read once
 * per box with `inventoryFetch` while `mapped` is on; and the tenure road sections, read only once the reviewer asks
 * (`findTenure`), for the session. Keyed by the rounded box, so an edit that keeps the box reads nothing again. Until a
 * read answers its value is null; a failed read is an answer that says so, with `retry`.
 */
export function useSceneRoads(bounds: Box | null, mapped: boolean) {
  const box = useMemo(() => (bounds ? sceneRoadBox(bounds) : null), [bounds])
  const key = box ? box.join(',') : ''
  const [attempt, setAttempt] = useState(0)
  const [mappedRead, setMappedRead] = useState<MappedRoads | null>(null)
  useEffect(() => {
    if (!key || !mapped) return
    const controller = new AbortController()
    readMappedRoads(key.split(',').map(Number) as Box, inventoryFetch, { signal: controller.signal }).then(
      (answer) => {
        if (!controller.signal.aborted) setMappedRead(answer)
      },
      () => {},
    )
    return () => controller.abort()
  }, [key, mapped, attempt])

  const [tenureAsked, setTenureAsked] = useState<string | null>(null)
  const [tenureRead, setTenureRead] = useState<TenureRoads | null>(null)
  useEffect(() => {
    if (!key || tenureAsked !== key) return
    const controller = new AbortController()
    readTenureRoads(key.split(',').map(Number) as Box, inventoryFetch, { signal: controller.signal }).then(
      (answer) => {
        if (!controller.signal.aborted) setTenureRead(answer)
      },
      () => {},
    )
    return () => controller.abort()
  }, [key, tenureAsked, attempt])

  const current = mapped && mappedRead && mappedRead.box.join(',') === key ? mappedRead : null
  const tenure = tenureRead && tenureRead.box.join(',') === key ? tenureRead : null
  const findTenure = useCallback(() => {
    if (key) setTenureAsked(key)
  }, [key])
  const retry = useCallback(() => {
    setMappedRead(null)
    setTenureRead(null)
    setAttempt((n) => n + 1)
  }, [])
  return {
    /** The atlas read for this box; null while it is out or while mapped roads are off. */
    mapped: current,
    mappedPending: mapped && !!key && !current,
    /** The tenure sections for this box, once asked; null before or while out. */
    tenure,
    tenurePending: !!key && tenureAsked === key && !tenure,
    findTenure,
    retry,
  }
}
