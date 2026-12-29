/**
 * The inventory (VRI) volume of one area, read live from DataBC: the hook the timber volume page and
 * every map's *Volume of an area* tool share (`docs/forestry-timber-volume.md`, **Volume of any
 * shape**). The read follows `key`: a new key aborts the last read. The rules apply after the read,
 * so changing them never reads again. The read is a function atom (`state/areaVolume.ts`), so the
 * hook runs inside a `ToolState`: `MapVolumeTool` and the timber volume page each mount one.
 */
import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { useEffect, useMemo, useState } from 'react'
import type { Shape } from '@/lib/geo/albersOverlay'
import { clipVriToArea, vriEstimate } from '@/lib/forestry/timberVolume/vriArea'
import type { VriVolumeRules } from '@/lib/forestry/vriVolume'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { IDLE_VRI_READ, vriAreaReadAtom, type VriRead } from './state/areaVolume'

export type { VriRead } from './state/areaVolume'

/** VRI rank-1 stands under `shape`, read again when `key` changes or on `retry`. */
export function useVriForArea(shape: Shape | null, key: string) {
  const atom = useMemo(vriAreaReadAtom, [])
  const [result, read] = useOwnedRun(atom)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!shape || !key) read(Atom.Reset)
    else read({ shape, key: `${key}|${revision}` })
    // The key names the shape; the shape object follows it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, revision])
  const state = Option.getOrElse(AsyncResult.value(result), () => IDLE_VRI_READ)
  const { count, ...rest } = state
  const vri: VriRead = rest
  return { ...vri, count, retry: () => setRevision((n) => n + 1) }
}

/** The area's VRI estimate under `rules`, with its clipped pieces. */
export function useAreaVolume(shape: Shape | null, key: string, rules: VriVolumeRules) {
  const vri = useVriForArea(shape, key)
  const clipped = useMemo(
    () => (shape && vri.value ? clipVriToArea(shape, vri.value.features) : null),
    // The read belongs to the shape it was made for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vri.value],
  )
  const result = useMemo(
    () => (clipped ? vriEstimate(clipped.pieces, clipped.areaHa, rules, { truncated: vri.value?.truncated }) : null),
    [clipped, rules, vri.value],
  )
  return { vri, result }
}
