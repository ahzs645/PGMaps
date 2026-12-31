import { useEffect, useMemo, useState } from 'react'
import { useAtomValue } from '@effect/atom-react'
import * as Effect from 'effect/Effect'
import { AsyncResult, Atom } from 'effect/reactivity'
import { useMap } from '@/components/ui/map'
import { notAsked } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { addCurbGround } from './curbGround'
import { curbMiddle, curbThings, type CampusCurbs, type CurbLook } from './curbPieces'
import { bumpThing } from './bumpPieces'
import type { CampusMark } from './campusMarks'
import type { StandingThing } from './standing'
import type { XY } from './solids'

/** They fade in over half a zoom from here. Further out one is thinner than a line can be. */
export const CURBS_FROM = 16.7

const curbsAtom = toolRuntime
  .atom(
    Effect.tryPromise({
      try: () => import('./campus-curbs.json').then(({ default: file }) => file as unknown as CampusCurbs),
      catch: (error) => (error instanceof Error ? error : new Error('The curbs could not be loaded.')),
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:curbs'))
const curbsIdle = notAsked<CampusCurbs, Error>('indoor-maps:curbs-idle')
const nothing: readonly StandingThing[] = []
const noBumps: readonly CampusMark[] = []

/**
 * The curbs and speed bumps where `there` says that their road is, once the map has been close enough to show them.
 * The same list for as long as none of them changes. `flat` is whether what lies on the ground beside them shows too: a
 * past year has no walks for it to be part of.
 */
export function useCurbs(
  there: ((at: XY) => boolean) | undefined,
  look: CurbLook,
  dark: boolean,
  bumps = noBumps,
  flat = true,
) {
  const { map, isLoaded } = useMap()
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (!map || !isLoaded || near) return
    // A little before, so that they are there when they fade in.
    const read = () => setNear(map.getZoom() >= CURBS_FROM - 0.7)
    read()
    map.on('zoom', read)
    return () => {
      map.off('zoom', read)
    }
  }, [map, isLoaded, near])
  // The file comes once the map has settled, not on the first zoom in: a deploy in between replaces it, and the page then
  // reloads itself in the reader's hands to get the new one.
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!map || !isLoaded || settled) return
    const read = () => setSettled(true)
    map.on('idle', read)
    return () => {
      map.off('idle', read)
    }
  }, [map, isLoaded, settled])
  const loaded = useAtomValue((near || settled) && there ? curbsAtom : curbsIdle)
  const curbs = near && AsyncResult.isSuccess(loaded) ? loaded.value.curbs : undefined
  // Most years change no curb.
  const shown = useMemo(
    () => JSON.stringify(curbs && there && curbs.flatMap((curb, i) => (there(curbMiddle(curb)) ? i : []))),
    [curbs, there],
  )
  const own = useMemo(
    () => (curbs && shown ? (JSON.parse(shown) as number[]).map((i) => curbs[i]) : []),
    [curbs, shown],
  )
  const edges = useMemo(
    () => (own.length ? own.flatMap((curb) => curbThings(curb, look, dark)) : nothing),
    [own, look, dark],
  )
  // Flat on the ground, among the map's own layers.
  useEffect(() => {
    if (map && isLoaded && flat && own.length) return addCurbGround(map, own, look, dark)
  }, [map, isLoaded, flat, own, look, dark])
  const humps = useMemo(
    () => (near && there ? bumps.filter(({ at }) => there(at)).map((mark) => bumpThing(mark, look, dark)) : nothing),
    [near, there, bumps, look, dark],
  )
  return useMemo(() => (humps.length ? [...edges, ...humps] : edges), [edges, humps])
}
