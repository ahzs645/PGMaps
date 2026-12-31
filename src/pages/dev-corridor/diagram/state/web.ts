import { useEffect, useMemo, useRef } from 'react'
import * as Effect from 'effect/Effect'
import * as Clock from 'effect/Clock'
import { Atom, type AsyncResult } from 'effect/reactivity'
import { openStreetMapLocator } from '@pgmaps/geo-toolkit/geocoding'
import { readFailure, readFamily, notAsked, type ReadFailure } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles, Fetch } from '@/lib/state/services'
import { useRead } from '@/lib/state/web/hooks'
import { readWindModel, windModelUrl } from '@/lib/weather/currentModel'
import type { CityData } from '../../city/sceneData'
import type { Relief } from '../../city/cityModel'
import { city, terrain } from '../../city/source'
import { checkSheets } from '../../city/state/scene'
import { cityContext, emptyContext, study, type Context } from '../site'
import type { Project, Site } from '../model'
import { readHeights, readWorld, satellite, type Area, type Photo } from '../world'

const cityAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const [data, grid] = await Promise.all([
            files.json<CityData>(city, signal),
            files.json<Relief>(terrain, signal),
          ])
          return checkSheets(data, grid)
        },
        catch: readFailure,
      })
    }),
  )
  .pipe(Atom.withLabel('corridor:diagram-city'))

const worldAtom = readFamily('corridor:diagram-world', (area: Area) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({ try: (signal) => readWorld(area, fetch, signal), catch: readFailure })
  }),
)
const heightAtom = readFamily('corridor:diagram-ground', (area: Area) =>
  Effect.tryPromise({ try: (signal) => readHeights(area, signal), catch: readFailure }),
)
const photoAtom = readFamily('corridor:diagram-imagery', ({ area, zoom }: { area: Area; zoom: number }) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({ try: (signal) => satellite(area, zoom, fetch, signal), catch: readFailure })
  }),
)
const noCity = notAsked<ReturnType<typeof checkSheets>, ReadFailure>('corridor:diagram-no-city')
const noWorld = notAsked<Context, ReadFailure>('corridor:diagram-no-world')
const noHeight = notAsked<Awaited<ReturnType<typeof readHeights>>, ReadFailure>('corridor:diagram-no-height')
const noPhoto = notAsked<Photo, ReadFailure>('corridor:diagram-no-image')
const blank = emptyContext('Blank site')
const pending = emptyContext('No site data')
export const photoStyle = (kind: Project['style']['basemap']) => kind === 'satellite' || kind === 'hybrid'

/** Re-entering a mapped study can reuse its successful reads. Retry a cached failure
 * once on entry, leaving a fresh failure for the explicit Retry button. */
function useSource<A, E>(atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>) {
  const read = useRead(atom)
  const previous = useRef<typeof atom | null>(null)
  useEffect(() => {
    const entering = previous.current !== atom
    previous.current = atom
    if (entering && read.error && !read.loading) read.retry()
  }, [atom, read])
  return read
}

export function useSite(p: Project) {
  const { site, radius, style } = p
  const pg = site.source === 'city',
    world = site.source === 'world'
  const area = { site, radius: Math.ceil(radius / 400) * 400 }
  const imagery = site.source !== 'blank' && photoStyle(style.basemap)
  const heights = world && (style.terrain || style.show.contours)
  const local = useSource(pg ? cityAtom : noCity)
  const map = useSource(world ? worldAtom(area) : noWorld)
  const terrain = useSource(heights ? heightAtom(area) : noHeight)
  const photo = useSource(
    imagery ? photoAtom({ area: { site, radius: Math.ceil(radius / 100) * 100 }, zoom: style.tileZoom }) : noPhoto,
  )
  const base = useMemo(() => {
    if (pg) return local.data ? cityContext(local.data.data, local.data.grid, site, radius) : pending
    if (world) return map.data ? { ...map.data, elevation: terrain.data } : pending
    return blank
  }, [pg, world, local.data, site, radius, map.data, terrain.data])
  const data = useMemo(
    () => study(base, { radius, style: { footprint: style.footprint } }),
    [base, radius, style.footprint],
  )
  const active = [
    ...(pg ? [local] : []),
    ...(world ? [map] : []),
    ...(heights ? [terrain] : []),
    ...(imagery ? [photo] : []),
  ]
  const failed = active.find((r) => r.error)
  return {
    data,
    city: local.data?.data,
    photo: photo.data,
    loading: active.some((r) => r.loading),
    error: failed?.error,
    retry: () => active.filter((r) => r.error).forEach((r) => r.retry()),
    refresh: () => active.forEach((r) => r.retry()),
  }
}

export const searchAtom = toolRuntime
  .fn((text: string) =>
    Effect.gen(function* () {
      const ask = yield* Fetch
      return yield* Effect.tryPromise({
        try: (signal) =>
          openStreetMapLocator.find(text, { signal, fetch: (input, init) => ask.fetch(String(input), init) }),
        catch: readFailure,
      })
    }),
  )
  .pipe(Atom.withLabel('corridor:diagram-search'))

/** This is a current estimate only. No visitor coordinates, no playback or automatic request. */
export const windAtom = toolRuntime
  .fn((site: Site) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const now = yield* Clock.currentTimeMillis
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const r = await fetch(windModelUrl(site), { signal, credentials: 'omit' })
          if (!r.ok)
            throw Error(
              r.status === 429
                ? 'Open-Meteo is limiting requests. Use manual wind values.'
                : 'The weather provider could not supply a reading.',
            )
          const model = readWindModel(await r.json())
          if (Math.abs(now - model.asOf) > 3 * 3600000)
            throw Error('The weather estimate is more than three hours from now.')
          return { site, model }
        },
        catch: readFailure,
      })
    }),
  )
  .pipe(Atom.withLabel('corridor:diagram-weather'))
