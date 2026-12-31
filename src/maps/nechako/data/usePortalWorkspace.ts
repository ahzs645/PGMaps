import { useAtomMount, useAtomSet, useAtomValue } from '@effect/atom-react'
import { useCallback } from 'react'
import { errorText } from '@/lib/nechakoPortal'
import { workspaceAtom, workspaceGuardAtom } from '../state/workspace'
import { applyLocalDefaultStyle } from './styleLibrary'
import { usePortalSession } from './usePortalSession'
import type { VectorData } from './workspace'

/**
 * Both portal interfaces use the same workspace lifetime, independent of their navigation: the
 * route's `workspaceAtom` (`state/workspace.ts`), cleared of session-bound data on each connection
 * change while the page holds it.
 */
export function usePortalWorkspace() {
  const workspace = useAtomValue(workspaceAtom)
  const setWorkspace = useAtomSet(workspaceAtom)
  useAtomMount(workspaceGuardAtom)
  const session = usePortalSession()
  const addLocalVectors = useCallback(
    async (vectors: VectorData[]) => {
      const warnings: string[] = []
      const styled = await Promise.all(
        vectors.map(async (vector) => {
          try {
            return await applyLocalDefaultStyle(vector)
          } catch (reason) {
            warnings.push(`Default style unavailable for ${vector.name}: ${errorText(reason)}`)
            return vector
          }
        }),
      )
      setWorkspace((current) => ({
        ...current,
        vectors: [...current.vectors, ...styled],
        warnings: [...(current.warnings ?? []), ...warnings],
      }))
    },
    [setWorkspace],
  )
  return { workspace, setWorkspace, session, addLocalVectors }
}
