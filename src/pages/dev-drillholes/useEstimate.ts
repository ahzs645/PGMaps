import { useEffect, useMemo, useState } from 'react'
import { compositeHoles } from '@/lib/drillholes/estimate'
import type { EstimateRequest, EstimateResult } from '@/lib/drillholes/estimate.worker'
import type { PlacedHole } from '@/lib/drillholes/geometry'
import { scaleOf } from '@/lib/drillholes/grades'

export type Estimate = EstimateResult | 'working' | 'failed' | 'too-few'

/** Estimates one metal between a report's holes, off the page's own thread. Null asks for nothing. */
export function useEstimate(placed: readonly PlacedHole[], metal: number | null, reach: number): Estimate | null {
  const holes = useMemo(() => (metal === null ? null : compositeHoles(placed, metal)), [placed, metal])
  const [answer, setAnswer] = useState<{ holes: typeof holes; reach: number; result: EstimateResult | 'failed' }>()
  const enough = holes !== null && holes.length > 1
  useEffect(() => {
    if (!holes || !enough || metal === null) return
    const worker = new Worker(new URL('../../lib/drillholes/estimate.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<EstimateResult>) => setAnswer({ holes, reach, result: data })
    worker.onerror = () => setAnswer({ holes, reach, result: 'failed' })
    worker.postMessage({ holes, reach, cutoffs: scaleOf(metal).breaks } satisfies EstimateRequest)
    return () => worker.terminate()
  }, [holes, enough, metal, reach])
  if (!holes) return null
  if (!enough) return 'too-few'
  return answer?.holes === holes && answer.reach === reach ? answer.result : 'working'
}
