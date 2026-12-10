import { useEffect } from 'react'
import { appRegistry } from '@/lib/state/web/appRegistry'
import { portalConnectionAtom } from '../state/portalSession'
import { usePortalSessionState } from '../state/web'

/**
 * What the portal connection allows now (`state/portalSession.ts`, one read for every caller), and
 * `onSessionChange` called on each connection change, in the same event that drops the capabilities.
 */
export function usePortalSession(onSessionChange?: () => void) {
  const state = usePortalSessionState()
  useEffect(() => {
    if (!onSessionChange) return
    return appRegistry.get(portalConnectionAtom).onChange(() => onSessionChange())
  }, [onSessionChange])
  return state
}
