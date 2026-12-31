/**
 * The data import's session (`docs/state-atoms.md`, **`useSyncExternalStore` stores**): the layers and
 * point source imported, kept while the LiDAR workspace is open, so moving to another tool and back
 * finds them. It holds `File`s, so it is a web binding where it is, not a portable state module.
 *
 * It is an atom of the workspace's registry (`LidarWorkspace`'s `ToolState`): leaving `/dev/lidar`
 * lets it go with the registry, where the module-level store kept it until the page was reloaded.
 * Every session is checked (`checkSession`) before it is kept, as before.
 */
import { useAtomValue } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { useMemo } from 'react'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import { checkSession } from './files'
import { emptySession, type ImportSession } from './types'

export const importSessionAtom = Atom.make<ImportSession>(emptySession()).pipe(
  Atom.keepAlive,
  Atom.withLabel('lidar:import-session'),
)

/** The session as it stands. */
export const useImportSession = () => useAtomValue(importSessionAtom)

/**
 * The session's reader and writers for handlers, which read it as it stands when they run (an import
 * that finishes after another one reads the other's layers too). `set` refuses a session that does
 * not fit the limits, throwing before anything is kept.
 */
export function useImportSessionStore() {
  const registry = useToolRegistry()
  return useMemo(() => {
    const set = (next: ImportSession) => {
      checkSession(next)
      registry.set(importSessionAtom, next)
    }
    return { get: () => registry.get(importSessionAtom), set, reset: () => set(emptySession()) }
  }, [registry])
}
