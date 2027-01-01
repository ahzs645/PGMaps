import { useAtomMount, useAtomSet, useAtomValue } from '@effect/atom-react'
import { useMemo } from 'react'

import { useToolRegistry } from '@/lib/state/web/ToolState'
import {
  sceneAtom,
  sceneLoadAtom,
  scenePersistenceAtom,
  sceneReadyAtom,
  sceneSaveAtom,
  sceneWarningAtom,
} from './state/scene'

/**
 * The scene open on the page, kept in this browser (`state/scene.ts`). Large local rasters use IndexedDB; localStorage
 * remains a migration/fallback. Each write carries a revision to both: localStorage is written at once and IndexedDB's
 * put commits later, so on load the IndexedDB copy is taken only when it is at least as new as localStorage's, and a
 * reload in between keeps the last edit. The scene starts with what `ToolState` gives (`state/web.ts`).
 */
export function usePersistentScene() {
  const scene = useAtomValue(sceneAtom)
  const setScene = useAtomSet(sceneAtom)
  // Mounted for as long as the page is open: the IndexedDB copy is read once, and the save writes every edit.
  useAtomMount(sceneLoadAtom)
  useAtomMount(sceneSaveAtom)
  const ready = useAtomValue(sceneReadyAtom)
  const warning = useAtomValue(sceneWarningAtom)
  const registry = useToolRegistry()
  /**
   * The scene's revisions, for the site checkpoint (`siteCheckpoint.ts`): the newest read when the page opened (final
   * once `ready`), and the one last written, which a later edit raises.
   */
  const revisions = useMemo(() => {
    const kept = () => registry.get(scenePersistenceAtom)
    return { loaded: () => kept().loaded, current: () => kept().revision }
  }, [registry])
  return { scene, setScene, warning, ready, revisions }
}
