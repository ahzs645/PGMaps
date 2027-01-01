import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { ProjectStoryLayerDef } from '@/lib/projectPackages'
import { withBase } from '@/lib/dataUrl'
import { observationArchive, probeObservationTiles } from '@/lib/mapApps/observationTiles'
import { StorySourceStore, loadStorySource } from './storySources'

async function loadMapSource(layer: ProjectStoryLayerDef, signal: AbortSignal) {
  const archive = observationArchive(layer)
  if (archive) {
    const url = new URL(withBase(archive.path), window.location.href).href
    const tiles = await probeObservationTiles(archive, url, signal)
    if (tiles) return tiles
  }
  return loadStorySource(layer, signal)
}

export function useStorySources(layers: ProjectStoryLayerDef[], streamPoints = false) {
  const store = useMemo(() => new StorySourceStore(streamPoints ? loadMapSource : undefined), [streamPoints])
  const sources = useSyncExternalStore(store.subscribe, store.getSnapshot)
  useEffect(() => {
    store.setSources(layers)
  }, [layers, store])
  useEffect(() => () => store.dispose(), [store])
  return { sources, retry: store.retry }
}
