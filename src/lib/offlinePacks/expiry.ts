/**
 * When a pack's content is current, old or expired. Elevation and the layers drawn from it never
 * expire (the terrain does not change between downloads); the street basemap is checked against its
 * publisher's edition instead (`checkUpdates`); an avalanche forecast expires at its valid-until; a
 * weather snapshot turns stale three hours after it was fetched and expires when its last day ends.
 *
 * Pure: no DOM, React Native or network access. `now` is always passed in.
 */
import type { Pack, PackResource, PackSummary } from './model'

export type Freshness = 'permanent' | 'current' | 'stale' | 'expired'

export function resourceFreshness(resource: Pick<PackResource, 'expiresAt' | 'staleAt'>, now: Date): Freshness {
  const t = now.getTime()
  if (resource.expiresAt && t >= Date.parse(resource.expiresAt)) return 'expired'
  if (resource.staleAt && t >= Date.parse(resource.staleAt)) return 'stale'
  return resource.expiresAt || resource.staleAt ? 'current' : 'permanent'
}

/** The worst state among a pack's resources (expired over stale over current). */
export function packFreshness(pack: Pick<PackSummary, 'expiresAt' | 'staleAt'>, now: Date): Freshness {
  return resourceFreshness(pack, now)
}

/** Sources whose snapshot can be fetched again (refresh), oldest first: only the dated ones. */
export function refreshableSources(pack: Pack, now: Date) {
  return pack.resources
    .filter((r) => r.kind === 'snapshot')
    .map((r) => ({ source: r.source, freshness: resourceFreshness(r, now) }))
}

/** "Expired 2 h ago", "Stale", for a list label. */
export function freshnessLabel(freshness: Freshness) {
  return { permanent: '', current: '', stale: 'Conditions are old', expired: 'Conditions expired' }[freshness]
}
