/// <reference lib="webworker" />
import { openNetwork } from '@/lib/cityAccess/drawnLink'
import type { BuildGoal, CityAccess, LonLat, RideNetwork } from '@/lib/cityAccess/types'

/** Orders the city's links away from the page, which a phone would feel for some seconds. */
export type OrderRequest = {
  network: RideNetwork
  city: Pick<CityAccess, 'blocks' | 'services'>
  goalId: string
  lines: LonLat[][]
  weights: number[]
}
export type OrderReply = Pick<BuildGoal, 'share' | 'steps'>

self.onmessage = ({ data }: MessageEvent<OrderRequest>) => {
  const reply: OrderReply = openNetwork(data.network, data.city).order(data.goalId, data.lines, data.weights)
  ;(self as unknown as DedicatedWorkerGlobalScope).postMessage(reply)
}
