import { useEffect } from 'react'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import { portalConnectionAtom } from '../state/portalSession'
import { usePortalSessionState } from '../state/web'

/**
 * What the portal connection allows now (`state/portalSession.ts`, one read for every caller), and
 * `onSessionChange` called on each connection change, in the same event that drops the capabilities.
 */
export function usePortalSession(onSessionChange?: () => void) {
  const registry = useToolRegistry()
  const state = usePortalSessionState()
  useEffect(() => {
    if (!onSessionChange) return
    return registry.get(portalConnectionAtom).onChange(() => onSessionChange())
  }, [onSessionChange, registry])
  return state
}
