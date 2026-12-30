import { useAtomValue } from '@effect/atom-react'
import * as Effect from 'effect/Effect'
import { AsyncResult, Atom } from 'effect/reactivity'
import { notAsked } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import type { BuildingLook } from '../presentation'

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

/** The buildings' materials, once "Real materials" is chosen and they are here. */
export function useBuildingMaterials(): Materials | undefined {
  const look = useAtomValue(buildingLookAtom)
  const loaded = useAtomValue(look === 'real' ? buildingMaterialsAtom : buildingMaterialsIdle)
  return AsyncResult.isSuccess(loaded) ? loaded.value : undefined
}

/** Whether the chosen materials are still on their way. They no longer are once they failed to come. */
export function useMaterialsComing() {
  const look = useAtomValue(buildingLookAtom)
  const loaded = useAtomValue(look === 'real' ? buildingMaterialsAtom : buildingMaterialsIdle)
  return look === 'real' && AsyncResult.isInitial(loaded)
}

type Inside = typeof import('../indoorMaterials')
/** The materials of the floors, which load with the choice once the map is close enough to see inside. */
const indoorMaterialsAtom = toolRuntime
  .atom(
    Effect.tryPromise({
      try: () => import('../indoorMaterials'),
      catch: (error) => (error instanceof Error ? error : new Error('The indoor materials could not be loaded.')),
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:indoor-materials'))
const indoorMaterialsIdle = notAsked<Inside, Error>('indoor-maps:indoor-materials-idle')

/** What puts the floors in their real materials, once it is chosen and here. Until then they stay as they are.
 * `coming` says that it is on its way, and no longer once it failed to come. */
export function useIndoorMaterials(wanted = true): { materials?: Inside; coming: boolean } {
  const look = useAtomValue(buildingLookAtom)
  const real = wanted && look === 'real'
  const loaded = useAtomValue(real ? indoorMaterialsAtom : indoorMaterialsIdle)
  return {
    materials: AsyncResult.isSuccess(loaded) ? loaded.value : undefined,
    coming: real && AsyncResult.isInitial(loaded),
  }
}
