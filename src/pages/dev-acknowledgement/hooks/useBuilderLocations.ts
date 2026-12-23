import { useEffect, useState } from 'react'
import { usableRelationships } from '@/lib/acknowledgement/engine'
import type { MatchedRelationshipPlace } from '@/lib/acknowledgement/engine'
import { initialLookupState } from '../data'
import { consultationMatches, type ConsultationAreas } from '../consultationAreas'
import {
  publishedMatches,
  statementPlace,
  statementsAt,
  type ConnectedGraph,
  type LocalGovernmentAnswer,
} from '../localGovernments'
import {
  loadConnectedGraph,
  loadLocalAreas,
  localVerifiedMatches,
  matchBoundaryRelationshipPlace,
  matchRelationshipPlace,
  queryNativeLandSource,
  queryReserveSource,
  queryTreatySources,
  relationshipMatches,
} from '../spatial'
import type { GeocodeResult, MatchType, RelationshipGraph, SourceKey, SourceLookupState } from '../types'
import type { BuilderLocation } from '../builder'

/** Sources read for a location when they are switched on. `cad` joins them once a file is added. */
const LOOKUP_SOURCES = ['verified', 'published', 'nativeLand', 'treaty', 'reserve', 'local'] as const

/**
 * The reviewed place at a location, most specific first: a named campus or facility, the
 * municipality's own statement, the regional district's, then a reference area.
 */
async function documentedPlace(
  { graph }: ConnectedGraph,
  result: GeocodeResult,
  matchTypes: Record<MatchType, boolean>,
  local: LocalGovernmentAnswer | null,
): Promise<MatchedRelationshipPlace | null> {
  const named = matchRelationshipPlace(graph, result, result.fullAddress, matchTypes)
  if (named) return named
  const statements = matchTypes.municipality ? (local?.statements ?? []) : []
  const municipal = statementPlace(graph, statements, 'municipality')
  if (municipal) return municipal
  const regional = statementPlace(graph, statements, 'regional-district')
  const boundary = matchTypes.boundary ? await matchBoundaryRelationshipPlace(graph, result) : null
  if (!regional || !boundary) return regional ?? boundary
  return { place: regional.place, relationships: [...regional.relationships, ...boundary.relationships] }
}

/** Every location uses the same source pipeline; cancelled generations cannot publish stale results. */
export function useBuilderLocations(
  initial: BuilderLocation[],
  enabled: Record<SourceKey, boolean>,
  matchTypes: Record<MatchType, boolean>,
  consultation: ConsultationAreas | null,
) {
  const [locations, setLocations] = useState(initial)
  const [graph, setGraph] = useState<RelationshipGraph | null>(null)
  const [retry, setRetry] = useState(0)
  const locationKey = JSON.stringify(locations.map(({ id, result }) => [id, result]))
  const configKey = JSON.stringify([enabled, matchTypes, consultation?.addedAt ?? null])
  useEffect(() => {
    if (!locations.length) return
    const controller = new AbortController()
    const current = () => !controller.signal.aborted
    const lookupKey = `${configKey}:${retry}`
    const snapshot = locations.filter((item) => item.lookupKey !== lookupKey)
    if (!snapshot.length) return
    const pendingIds = new Set(snapshot.map((item) => item.id))
    const pendingLookups = { ...initialLookupState }
    for (const source of LOOKUP_SOURCES) {
      if (enabled[source]) pendingLookups[source] = { status: 'loading', matches: [] }
    }
    if (consultation) pendingLookups.cad = { status: enabled.cad ? 'loading' : 'idle', matches: [] }
    setLocations((items) =>
      items.map((item) =>
        pendingIds.has(item.id)
          ? {
              ...item,
              status: enabled.verified ? 'loading' : 'done',
              lookups: pendingLookups,
              match: null,
              statements: [],
              areas: null,
            }
          : item,
      ),
    )
    void (async () => {
      let connected: ConnectedGraph | null = null
      try {
        connected = await loadConnectedGraph()
        if (current()) setGraph(connected.graph)
      } catch {
        /* Each curated lookup below exposes the failure with a retry action. */
      }
      if (!current()) return
      await Promise.allSettled(
        snapshot.map(async (location) => {
          const { result } = location
          const update = (change: (item: BuilderLocation) => Partial<BuilderLocation>) => {
            if (!current()) return
            setLocations((items) =>
              items.map((item) => (item.id === location.id ? { ...item, ...change(item) } : item)),
            )
          }
          const run = async (
            source: SourceKey,
            query: () => Promise<SourceLookupState['matches']>,
            also: () => Partial<BuilderLocation> = () => ({}),
          ) => {
            if (!enabled[source]) return
            let lookup: SourceLookupState
            try {
              lookup = { status: 'success', matches: await query() }
            } catch {
              lookup = { status: 'error', matches: [], message: 'This source could not be loaded. Try again.' }
            }
            update((item) => ({ lookups: { ...item.lookups, [source]: lookup }, ...also() }))
          }

          // The legal areas decide which statements apply; both curated sources wait for them.
          const localAnswer = (async () => {
            if (!connected) throw new Error('Relationship data unavailable')
            const answer = statementsAt(result, await loadLocalAreas(), connected)
            const name = (area: GeoJSON.Feature | null) =>
              area ? String(area.properties?.ADMIN_AREA_NAME ?? '') : null
            update(() => ({
              statements: answer.statements,
              areas: { municipality: name(answer.municipality), regionalDistrict: name(answer.regionalDistrict) },
            }))
            return answer
          })()
          const documented = (async () => {
            if (!connected) throw new Error('Relationship data unavailable')
            const local = await localAnswer.catch(() => null)
            const match = await documentedPlace(connected, result, matchTypes, local)
            // A reviewed campus stands without the boundary file. Anything less may be missing its statement.
            if (!local && matchTypes.municipality && !(match && usableRelationships(match).length))
              throw new Error('Municipal boundaries unavailable')
            return match
          })()
          documented.catch(() => undefined)

          let match: BuilderLocation['match'] = null
          let failed = false
          await Promise.allSettled([
            run(
              'verified',
              async () => {
                try {
                  match = await documented
                } catch (error) {
                  failed = true
                  throw error
                }
                return match ? relationshipMatches(connected!.graph, match) : []
              },
              () => ({ match, status: failed ? 'error' : 'done' }),
            ),
            run('published', async () => {
              const { statements } = await localAnswer
              const primary = enabled.verified ? await documented.catch(() => null) : null
              return publishedMatches(connected!.graph, statements, primary)
            }),
            run('nativeLand', () => queryNativeLandSource(result.latitude, result.longitude, controller.signal)),
            run('treaty', () => queryTreatySources(result.latitude, result.longitude)),
            run('reserve', () => queryReserveSource(result.latitude, result.longitude)),
            run('local', () => localVerifiedMatches(result)),
            ...(consultation
              ? [run('cad', async () => consultationMatches(consultation, result.latitude, result.longitude))]
              : []),
          ])
          update(() => ({ lookupKey }))
        }),
      )
    })()
    return () => controller.abort()
    // Serialized configuration and coordinates exclude lookup and selection updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationKey, configKey, retry])
  return { locations, setLocations, graph, retry: () => setRetry((value) => value + 1) }
}
