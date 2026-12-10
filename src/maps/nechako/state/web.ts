/**
 * Nechako's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): the
 * browser's portal connection and local workbench, and the hooks the panels read them through.
 *
 * Nechako's two routes are mounted by `src/pages/DevNechako.tsx` and `DevNechakoPortal.tsx`, with no
 * tool registry above them, and what these atoms hold is this browser's (its IndexedDB, its portal
 * connection), so they live in the web app's registry and are read with `useAppAtomValue`. Neither is
 * `keepAlive`: the listeners and live query end when the last panel reading them goes.
 */
import * as Cause from 'effect/Cause'
import { AsyncResult } from 'effect/reactivity'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { appRegistry, useAppAtomValue } from '@/lib/state/web/appRegistry'
import { getPortalConnectionMode, getPortalConnectionStatus, PORTAL_CONNECTION_EVENT } from '@/lib/nechakoPortal'
import { isHostedPortalGateway } from '@/lib/nechakoConnection'
import {
  listLocalWorkbench,
  subscribeLocalWorkbench,
  type LocalWorkbenchKind,
  type LocalWorkbenchRecord,
} from '../data/localWorkbench'
import { localWorkbenchRecordsAtom, localWorkbenchStoreAtom } from './localWorkbench'
import { portalConnectionAtom, portalSessionAtom, type PortalConnection } from './portalSession'

/** GET status observes idle expiry without allocating sessions or extending their idle clock. */
const PEEK_EVERY_MS = 60000

/** Peeks asked by a panel joining a session another panel already holds (`usePortalSessionState`). */
const joinPeeks = new Set<() => void>()

const browserConnection: PortalConnection = {
  status: (signal) => getPortalConnectionStatus(signal),
  throughGateway: () => getPortalConnectionMode() === 'gateway',
  onChange: (listener) => {
    const changed = (event: Event) =>
      listener((event as CustomEvent<{ reason?: string; sourceReason?: string }>).detail ?? {})
    // Removed from the window it was added to: the registry lets go of a node after a render.
    const target = window
    target.addEventListener(PORTAL_CONNECTION_EVENT, changed)
    return () => target.removeEventListener(PORTAL_CONNECTION_EVENT, changed)
  },
  onPeek: (listener) => {
    const peekWhileVisible = () => {
      if (isHostedPortalGateway() && document.visibilityState !== 'hidden') listener()
    }
    joinPeeks.add(listener)
    const [target, page] = [window, document]
    const poll = isHostedPortalGateway() ? target.setInterval(peekWhileVisible, PEEK_EVERY_MS) : undefined
    target.addEventListener('focus', peekWhileVisible)
    page.addEventListener('visibilitychange', peekWhileVisible)
    return () => {
      if (poll !== undefined) target.clearInterval(poll)
      target.removeEventListener('focus', peekWhileVisible)
      page.removeEventListener('visibilitychange', peekWhileVisible)
      joinPeeks.delete(listener)
    }
  },
}

appRegistry.set(portalConnectionAtom, browserConnection)
appRegistry.set(localWorkbenchStoreAtom, { list: listLocalWorkbench, subscribe: subscribeLocalWorkbench })

/**
 * What the portal connection allows now, shared by every panel that asks. A panel that mounts while
 * another holds the session (or just after the last let go, before the registry drops it) peeks the
 * status again, so a new panel never keeps an answer it did not see asked, as each panel's own read
 * did before; the first panel's mount is the session's own read.
 */
export function usePortalSessionState() {
  const [joined] = useState(() => appRegistry.getNodes().has(portalSessionAtom))
  const session = useAppAtomValue(portalSessionAtom)
  useEffect(() => {
    if (joined) joinPeeks.forEach((peek) => peek())
  }, [joined])
  return session
}

const NO_RECORDS: LocalWorkbenchRecord[] = []

/** One kind of this device's local workbench (every kind without one), kept in step with its writes. */
export function useLocalWorkbenchList(kind?: LocalWorkbenchKind) {
  const atom = localWorkbenchRecordsAtom(kind ?? 'all')
  const result = useAppAtomValue(atom)
  const reload = useCallback(() => appRegistry.refresh(atom), [atom])
  return useMemo(() => {
    const loading = AsyncResult.isInitial(result) || result.waiting
    if (AsyncResult.isFailure(result)) {
      const reason = Cause.squash(result.cause)
      return {
        records: NO_RECORDS,
        loading,
        error: reason instanceof Error ? reason.message : String(reason),
        reload,
      }
    }
    const records = AsyncResult.isSuccess(result) ? (result.value as LocalWorkbenchRecord[]) : NO_RECORDS
    return { records, loading, error: '', reload }
  }, [reload, result])
}
