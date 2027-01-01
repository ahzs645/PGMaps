/**
 * Nechako's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): the
 * browser's portal connection, local workbench and bundled-file readers, given to the portable atoms through `ToolState`,
 * and the hooks the panels read them through.
 *
 * Each of Nechako's two routes (`src/pages/DevNechako.tsx`, `DevNechakoPortal.tsx`, both lazy) mounts
 * one registry (`NechakoState`), so the session and the workbench lists start afresh on each visit and
 * go with the page. Nothing outside Nechako reads them. Neither the session nor a list is `keepAlive`:
 * the listeners and live query end when the last panel reading them goes.
 */
import { useAtomValue } from '@effect/atom-react'
import type * as Cause from 'effect/Cause'
import { AsyncResult } from 'effect/reactivity'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { answeredSince } from '@/lib/state/numberedReads'
import { causeMessage } from '@/lib/state/results'
import { useJoinedRead, useRead } from '@/lib/state/web/hooks'
import { ToolState, useToolRegistry } from '@/lib/state/web/ToolState'
import {
  getPortalConnectionMode,
  getPortalConnectionStatus,
  PORTAL_CONNECTION_EVENT,
  type PortalSource,
  type WmsCapabilities,
  type WmsLayer,
} from '@/lib/nechakoPortal'
import type {
  PortalSource as WorkspacePortalSource,
  WmsCapabilities as WorkspaceWmsCapabilities,
  WmsLayer as WorkspaceWmsLayer,
} from '../data/portalTypes'
import { isHostedPortalGateway } from '@/lib/nechakoConnection'
import {
  listLocalWorkbench,
  subscribeLocalWorkbench,
  type LocalWorkbenchKind,
  type LocalWorkbenchRecord,
} from '../data/localWorkbench'
import { fetchJson } from '@/lib/fetchJson'
import { loadNechakoBoundary } from '../data/boundary'
import { loadSnapshotCapabilities, SHOWCASE_BASE } from '../data/showcase'
import { snapshotFileAtom, snapshotLayersAtom } from './catalogue'
import { localWorkbenchRecordsAtom, localWorkbenchStoreAtom } from './localWorkbench'
import {
  portalConnectionAtom,
  portalSessionAtom,
  portalStatusAtom,
  type PortalConnection,
  type PortalStatus,
} from './portalSession'
import { nechakoReadsAtom, type NechakoReads } from './workspace'

/** GET status observes idle expiry without allocating sessions or extending their idle clock. */
const PEEK_EVERY_MS = 60000

/** The browser's portal connection, one for each registry. */
function browserConnection(): PortalConnection {
  let requested = false
  return {
    // Both public routes work directly. Probe the optional local gateway only
    // for an explicit connection check or a person already using it.
    status: (signal, explicit) => {
      if (explicit) requested = true
      return requested || getPortalConnectionMode() === 'gateway' || isHostedPortalGateway()
        ? getPortalConnectionStatus(signal)
        : Promise.resolve({ available: false, loggedIn: false, readOnly: true })
    },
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
      const [target, page] = [window, document]
      const poll = isHostedPortalGateway() ? target.setInterval(peekWhileVisible, PEEK_EVERY_MS) : undefined
      target.addEventListener('focus', peekWhileVisible)
      page.addEventListener('visibilitychange', peekWhileVisible)
      return () => {
        if (poll !== undefined) target.clearInterval(poll)
        target.removeEventListener('focus', peekWhileVisible)
        page.removeEventListener('visibilitychange', peekWhileVisible)
      }
    },
  }
}

const browserWorkbench = { list: listLocalWorkbench, subscribe: subscribeLocalWorkbench }

const browserReads: NechakoReads = {
  showcaseBase: SHOWCASE_BASE,
  json: (path, signal) => fetchJson(path, signal),
  boundary: (signal) => loadNechakoBoundary(signal),
  capabilities: (source, signal) => loadSnapshotCapabilities(source, signal),
}

/** Nechako's registry, with the browser's connection and workbench. Each route mounts one. */
export function NechakoState({ children }: { children: ReactNode }) {
  const [bindings] = useState(
    () =>
      [
        [portalConnectionAtom, browserConnection()],
        [localWorkbenchStoreAtom, browserWorkbench],
        [nechakoReadsAtom, browserReads],
      ] as const,
  )
  return <ToolState initialValues={bindings}>{children}</ToolState>
}

/**
 * Joins the route's status read (`useJoinedRead`): a panel that mounts while another holds it reads
 * the status again, in this registry only. Returns the first read whose answer this panel may show.
 */
const useJoinedStatus = () =>
  useJoinedRead(portalStatusAtom, { asked: (state) => state.asked, peek: (state) => void state.check() })

/**
 * What the portal connection allows now, shared by every panel that asks. A panel joining a session
 * another holds peeks the status again, so a new panel never keeps an answer it did not see asked.
 */
export function usePortalSessionState() {
  useJoinedStatus()
  return useAtomValue(portalSessionAtom)
}

/**
 * The gateway's status as this panel may show it: nothing until a read asked since it mounted has
 * answered, as its own read on mount gave. After a change it is that answer signed out (logged-in,
 * write and admin dropped) until the next. `failure` is that read's failure; `check` reads again now
 * and resolves with its failure, if any.
 */
export function usePortalStatus(): {
  status: PortalStatus | undefined
  failure: unknown
  revision: number
  check: () => Promise<unknown>
} {
  const firstFresh = useJoinedStatus()
  const state = useAtomValue(portalStatusAtom)
  const fresh = answeredSince(state, firstFresh)
  return {
    status: fresh ? state.status : undefined,
    failure: fresh ? state.failure : undefined,
    revision: state.revision,
    check: () => state.check(true),
  }
}

const NO_RECORDS: LocalWorkbenchRecord[] = []

/** One kind of this device's local workbench (every kind without one), kept in step with its writes. */
export function useLocalWorkbenchList(kind?: LocalWorkbenchKind) {
  const registry = useToolRegistry()
  const atom = localWorkbenchRecordsAtom(kind ?? 'all')
  const result = useAtomValue(atom)
  const reload = useCallback(() => registry.refresh(atom), [atom, registry])
  return useMemo(() => {
    const loading = AsyncResult.isInitial(result) || result.waiting
    if (AsyncResult.isFailure(result))
      return { records: NO_RECORDS, loading, error: causeMessage(result.cause), reload }
    const records = AsyncResult.isSuccess(result) ? (result.value as LocalWorkbenchRecord[]) : NO_RECORDS
    return { records, loading, error: '', reload }
  }, [reload, result])
}

/** A failed first read's message, as the native portal prints it. */
export const portalStartMessage = (cause: Cause.Cause<unknown>) => causeMessage(cause)

/** The workspace's copies of the portal's source and layer types stay the portal's (`data/portalTypes.ts`). */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const portalTypesMatch: [
  Same<PortalSource, WorkspacePortalSource>,
  Same<WmsLayer, WorkspaceWmsLayer>,
  Same<WmsCapabilities, WorkspaceWmsCapabilities>,
] = [true, true, true]
void portalTypesMatch

/**
 * A bundled snapshot file (`state/catalogue.ts`), read once a visit for every panel. `T` is what the
 * panel expects the file to hold, unchecked, as `fetchJson<T>` was.
 */
export function useSnapshotFile<T>(name: string) {
  const read = useRead(snapshotFileAtom(name))
  return read as Omit<typeof read, 'data'> & { data: T | undefined }
}

/** Every snapshot service's layers, for Search (`snapshotLayersAtom`). */
export function useSnapshotLayers() {
  return useRead(snapshotLayersAtom)
}
