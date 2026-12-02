/**
 * The inventory (VRI) volume of one area, read live from DataBC: the hook the timber volume page and
 * every map's *Volume of an area* tool share (`docs/forestry-timber-volume.md`, **Volume of any
 * shape**). The read follows `key`: a new key aborts the last read. The rules apply after the read,
 * so changing them never reads again.
 */
import { useEffect, useMemo, useState } from 'react'
import type { Shape } from '@/lib/geo/albersOverlay'
import { clipVriToArea, readVriForArea, vriEstimate } from '@/lib/forestry/timberVolume/vriArea'
import type { RawFeature } from '@/lib/forestry/wfsReads'
import type { VriVolumeRules } from '@/lib/forestry/vriVolume'

export interface VriRead {
  key: string
  value: { features: RawFeature[]; truncated: boolean } | null
  error: string | null
  loading: boolean
}

const aborted = (e: unknown) => (e as { name?: string })?.name === 'AbortError'

/** VRI rank-1 stands under `shape`, read again when `key` changes or on `retry`. */
export function useVriForArea(shape: Shape | null, key: string) {
  const [read, setRead] = useState<VriRead>({ key: '', value: null, error: null, loading: false })
  const [count, setCount] = useState(0)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!shape || !key) return setRead({ key: '', value: null, error: null, loading: false })
    const controller = new AbortController()
    const readKey = `${key}|${revision}`
    setRead({ key: readKey, value: null, error: null, loading: true })
    setCount(0)
    readVriForArea(shape, (url, init) => fetch(url, init), { signal: controller.signal, onPage: setCount })
      .then((value) => setRead({ key: readKey, value, error: null, loading: false }))
      .catch((e) => {
        if (!aborted(e))
          setRead({
            key: readKey,
            value: null,
            error: e instanceof Error ? e.message : 'The inventory could not be read from DataBC.',
            loading: false,
          })
      })
    return () => controller.abort()
    // The key names the shape; the shape object follows it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, revision])
  return { ...read, count, retry: () => setRevision((n) => n + 1) }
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
