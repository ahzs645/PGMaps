import { getNetworkColor } from '../../maps/airquality/constants'

/** Scope to the web viewport or the current Field domain before counting. */
export function monitorNetworks(networks: Iterable<string>) {
  const counts = new Map<string, number>()
  for (const network of networks) counts.set(network, (counts.get(network) ?? 0) + 1)
  return Array.from(counts, ([network, count]) => ({ network, count, color: getNetworkColor(network) })).sort(
    (a, b) => b.count - a.count || a.network.localeCompare(b.network),
  )
}
