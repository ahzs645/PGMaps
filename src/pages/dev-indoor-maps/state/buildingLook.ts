import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { notAsked } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'

/** How the closed buildings are coloured: the plan's own blue-grey, or what each is really built of. */
export type BuildingLook = 'simple' | 'real'
export const buildingLooks = [
  { value: 'simple', label: 'Simple' },
  { value: 'real', label: 'Real materials' },
] as const satisfies readonly { value: BuildingLook; label: string }[]

const key = 'pgmaps-campus-building-colours'
/** The choice in the Basemap menu, remembered in this browser. */
export const buildingLookAtom = Atom.writable(
  (): BuildingLook => {
    try {
      return localStorage.getItem(key) === 'real' ? 'real' : 'simple'
    } catch {
      return 'simple'
    }
  },
  (ctx, look: BuildingLook) => {
    try {
      localStorage.setItem(key, look)
    } catch {
      // It still holds until the page is left.
    }
    ctx.setSelf(look)
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:building-look'))

type Materials = typeof import('../buildingMaterials')
/** The materials and what puts them on the buildings, which load with the choice. */
export const buildingMaterialsAtom = toolRuntime
  .atom(
    Effect.tryPromise({
      try: () => import('../buildingMaterials'),
      catch: (error) => (error instanceof Error ? error : new Error('The building materials could not be loaded.')),
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:building-materials'))
export const buildingMaterialsIdle = notAsked<Materials, Error>('indoor-maps:building-materials-idle')
