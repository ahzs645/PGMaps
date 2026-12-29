import { useEffect, useMemo, useState } from 'react'
import { useFetchData } from '@/hooks/useFetchData'
import type { BuildGoal, CityAccess, LonLat, RideNetwork } from '@/lib/cityAccess/types'
import { withBase } from '@/lib/dataUrl'
import type { OrderReply, OrderRequest } from './order.worker'

type Lines = GeoJSON.FeatureCollection<GeoJSON.LineString>

/** The calm streets and the lines of the plan's links, read once someone needs them. */
export function useRideNetwork(city: string, wanted: boolean) {
  const url = (name: string) => (wanted ? withBase(`/data/city-access/${city}-${name}`) : null)
  const { data: network, error } = useFetchData<RideNetwork>(url('rides.json'))
  const { data: links, error: noLinks } = useFetchData<Lines>(url('links.geojson'))
  const lines = useMemo(() => links?.features.map(({ geometry }) => geometry.coordinates as LonLat[]) ?? null, [links])
  return { network, lines, failed: Boolean(error || noLinks) }
}

/** A goal's order worked out again with `weights` on each block's people. `goal` is null until it is ready. */
export function useIndexOrder(city: CityAccess, standard: BuildGoal, weights: number[] | null) {
  const { network, lines, failed: unread } = useRideNetwork(city.city, weights !== null)
  const [done, setDone] = useState<{ request: OrderRequest; reply: OrderReply | null } | null>(null)
  const request = useMemo((): OrderRequest | null => {
    if (!network || !lines || !weights) return null
    return { network, lines, weights, goalId: standard.id, city: { blocks: city.blocks, services: city.services } }
  }, [network, lines, weights, standard.id, city])
  useEffect(() => {
    if (!request) return
    const worker = new Worker(new URL('./order.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<OrderReply>) => setDone({ request, reply: data })
    worker.onerror = () => setDone({ request, reply: null })
    worker.postMessage(request)
    return () => worker.terminate()
  }, [request])
  const reply = request && done?.request === request ? done.reply : undefined
  return {
    goal: useMemo((): BuildGoal | null => (reply ? { ...standard, ...reply } : null), [reply, standard]),
    failed: unread || reply === null,
  }
}
