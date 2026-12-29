import { useEffect, useMemo, useState } from 'react'
import type { PlacedHole } from '@/lib/drillholes/geometry'
import type { Surface } from '@/lib/drillholes/ground'
import { layerHoles, usualLayerReach } from '@/lib/drillholes/layers'
import type { LayersRequest, LayersResult } from '@/lib/drillholes/layers.worker'
import type { Barrier } from '@/lib/drillholes/spread'

export type Layers = LayersResult | 'working' | 'failed'

/** From the top down. The loose ground without a name of its own takes the page's colour for it. */
const LAYER_COLORS = [
  '#e0a84e',
  '#4c9f70',
  '#c96f8a',
  '#5b8bd0',
  '#a3b84c',
  '#8d6cc4',
  '#d9794a',
  '#3fa7a7',
  '#b0574f',
  '#7a8f3c',
  '#d08fc4',
  '#6d7fa3',
]
export const layerColor = (index: number, cover: boolean, loose: string) =>
  cover ? loose : LAYER_COLORS[index % LAYER_COLORS.length]

/** Layers between a set of holes, off the page's own thread. A null reach picks the usual one; not `on` asks nothing. */
export function useLayers(
  placed: readonly PlacedHole[],
  on: boolean,
  reach: number | null,
  barriers: readonly Barrier[] | null,
  surface: Surface | null,
) {
  const holes = useMemo(() => (on ? layerHoles(placed) : null), [placed, on])
  const usual = useMemo(() => (holes ? usualLayerReach(holes) : null), [holes])
  const request = useMemo<LayersRequest | null>(
    () => (holes && usual !== null ? { holes, reach: reach ?? usual, barriers: barriers ?? [], surface } : null),
    [holes, usual, reach, barriers, surface],
  )
  const [answer, setAnswer] = useState<{ request: LayersRequest; result: LayersResult | 'failed' }>()
  useEffect(() => {
    if (!request) return
    const worker = new Worker(new URL('../../lib/drillholes/layers.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<LayersResult>) => setAnswer({ request, result: data })
    worker.onerror = () => setAnswer({ request, result: 'failed' })
    worker.postMessage(request)
    return () => worker.terminate()
  }, [request])
  const layers: Layers | null = request && (answer?.request === request ? answer.result : 'working')
  return { layers, reach: request?.reach ?? null }
}
