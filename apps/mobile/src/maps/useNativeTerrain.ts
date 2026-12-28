import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Alert, findNodeHandle, type View } from 'react-native'
import { nativeMapData } from '../../modules/map-data'
import { useLiveAction } from '../components/useLiveAction'
import { attachTerrain } from './attachTerrain'

export type NativeForest = {
  below: string
  origin: number[]
  instances: Uint8Array
  atlas: Uint8Array
  density: number
}

export const canRaiseTerrain = typeof nativeMapData?.setTerrain === 'function'

/** Attach to a non-collapsible container around one MapLibre view. The source
 * belongs to that map's style. Reapply after style reloads, never per frame. */
export function useNativeTerrain(
  source: string,
  revision: unknown,
  exaggeration: number,
  {
    loadForest,
    waitForGround = false,
    patience,
    onUnavailable,
  }: {
    loadForest?: () => Promise<NativeForest>
    waitForGround?: boolean
    /** How long the ground may take to arrive, in milliseconds. */
    patience?: number
    onUnavailable?: () => void
  } = {},
) {
  const container = useRef<ComponentRef<typeof View>>(null)
  const [binding, bind] = useState<{ tag: number; source: string; revision: unknown; exaggeration: number }>()
  const tag =
    binding?.source === source && binding.revision === revision && binding.exaggeration === exaggeration
      ? binding.tag
      : undefined
  const unavailable = useLiveAction(() => {
    if (onUnavailable) onUnavailable()
    else Alert.alert('3D terrain unavailable', 'The flat map is still available.')
  })

  useEffect(() => {
    if (!revision || !nativeMapData?.setTerrain || !exaggeration) return
    const id = findNodeHandle(container.current)
    if (!id) return unavailable()
    const next = { tag: id, source, revision, exaggeration }
    const settle = (ready: boolean) => (ready ? bind(next) : unavailable())
    const stop = attachTerrain(nativeMapData, id, source, exaggeration, waitForGround, settle, patience)
    return () => {
      // Retain the source until the native map has cleared its terrain reference.
      void stop().then(() => bind((current) => (current === next ? undefined : current)))
    }
  }, [source, revision, exaggeration, waitForGround, patience, unavailable])

  useEffect(() => {
    if (!tag || !loadForest || !nativeMapData?.setForest) return
    let stopped = false
    void loadForest()
      .then(async ({ below, origin, instances, atlas, density }) => {
        if (stopped) return
        if (!(await nativeMapData!.setForest!(tag, below, origin, instances, atlas, density)))
          throw Error('Missing forest layer')
      })
      .catch(() => {
        if (!stopped) Alert.alert('Trees unavailable', 'Terrain and trails are still available.')
      })
    return () => {
      stopped = true
      void nativeMapData?.setForest?.(tag, '', [], new Uint8Array(), new Uint8Array(), 0).catch(() => {})
    }
  }, [tag, loadForest])
  return { container, raised: !!tag, boundSource: binding?.source }
}
