import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { ElevationBackend, ElevationSampler } from '@/lib/routeTools/elevation'
import { sampleLineElevation } from '@/lib/routeTools/elevation'
import type { LngLat } from '@/lib/routeTools/geometry'
import { buildProfile, type RouteProfile } from '@/lib/routeTools/profile'
import { webElevationSampler } from '@/lib/routeTools/web/samplers'

/** How long a route must stay unchanged before its heights are read again (a drag ends, a click lands). */
const QUIET_MS = 350

/** Ground read some other way than the shared backends (the relief lens's fine ground); keep its identity stable. */
export interface FineGround {
  sampler: ElevationSampler
  spacingMetres: number
  /** The rise a climb must pass to count: the source's own noise, not a trail's 3 m. */
  hysteresisMetres: number
}

export interface RouteProfileRead {
  profile: RouteProfile | null
  loading: boolean
  error: string | null
}

/**
 * The elevation profile of a line, read again a moment after it last changed; a superseded read is
 * aborted, and the last profile stays shown (marked loading) until the next arrives.
 */
export function useRouteProfile(
  line: readonly LngLat[] | null,
  backend: Exclude<ElevationBackend, 'grid'>,
  /** Which route this is: another route's profile is never shown while this one's is read. */
  identity: string,
  fine?: FineGround,
): RouteProfileRead {
  const key = line && line.length >= 2 ? JSON.stringify(line) : null
  const [state, setState] = useState<{ key: string | null; backend: string; identity: string } & RouteProfileRead>({
    key: null,
    identity,
    backend,
    profile: null,
    loading: false,
    error: null,
  })
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const points = JSON.parse(key) as LngLat[]
    const timer = window.setTimeout(() => {
      setState((current) => ({ ...current, loading: true, error: null }))
      sampleLineElevation(points, fine?.sampler ?? webElevationSampler(backend), {
        signal: controller.signal,
        ...(fine ? { spacingMetres: fine.spacingMetres } : {}),
      })
        .then((sampled) => {
          if (controller.signal.aborted) return
          setState({
            key,
            backend,
            identity,
            profile: buildProfile(sampled, { hysteresisMetres: fine?.hysteresisMetres }),
            loading: false,
            error: null,
          })
        })
        .catch((reason: unknown) => {
          if (controller.signal.aborted) return
          setState((current) => ({
            key,
            backend,
            identity,
            profile: current.identity === identity ? current.profile : null,
            loading: false,
            error: reason instanceof Error ? reason.message : 'The heights could not be read.',
          }))
        })
    }, QUIET_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [key, backend, identity, fine])
  if (!key) return { profile: null, loading: false, error: null }
  const current = state.key === key && state.backend === backend
  return {
    profile: state.identity === identity ? state.profile : null,
    loading: !current || state.loading,
    error: current ? state.error : null,
  }
}

/**
 * Where along the route a finger or the fly-along is, as a share of its length. Only the marker
 * subscribes: dragging across the chart must not re-render the page or restyle the map
 * (`docs/agent-rules/map-layers.md`, Mini map chart drags).
 */
export function createRouteCursor() {
  let fraction: number | null = null
  const listeners = new Set<() => void>()
  return {
    set(next: number | null) {
      if (next === fraction) return
      fraction = next
      for (const notify of listeners) notify()
    },
    get: () => fraction,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
export type RouteCursor = ReturnType<typeof createRouteCursor>

export function useRouteCursor(cursor: RouteCursor): number | null {
  return useSyncExternalStore(cursor.subscribe, cursor.get, cursor.get)
}

export function useRouteCursorStore(): RouteCursor {
  return useMemo(() => createRouteCursor(), [])
}
