import { useEffect, useMemo, useState } from 'react'
import { compositeHoles, type GradeModel } from '@/lib/drillholes/estimate'
import type { EstimateRequest, EstimateResult } from '@/lib/drillholes/estimate.worker'
import type { PlacedHole } from '@/lib/drillholes/geometry'
import type { Surface } from '@/lib/drillholes/ground'
import { scaleOf } from '@/lib/drillholes/grades'
import type { Shell } from '@/lib/drillholes/shells'
import type { ShellsRequest } from '@/lib/drillholes/shells.worker'

const NONE: readonly Shell[] = []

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

/**
 * An estimate's surface at every cut-off, so that choosing another only shows and hides them. Off the
 * page's own thread, where a phone would stop for seconds. Empty until worked out.
 */
export function useShells(model: GradeModel | null, metal: number | null, surface: Surface | null): readonly Shell[] {
  const [answer, setAnswer] = useState<{ model: GradeModel; surface: Surface | null; shells: Shell[] }>()
  useEffect(() => {
    if (!model || metal === null) return
    const worker = new Worker(new URL('../../lib/drillholes/shells.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<Shell[]>) => setAnswer({ model, surface, shells: data })
    worker.postMessage({ model, surface, grades: scaleOf(metal).breaks } satisfies ShellsRequest)
    return () => worker.terminate()
  }, [model, metal, surface])
  return answer && answer.model === model && answer.surface === surface ? answer.shells : NONE
}
