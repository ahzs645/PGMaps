/**
 * What the portal connection allows now (`docs/state-atoms.md`, **`useSyncExternalStore` stores**).
 * Portable.
 *
 * One read of the gateway's status for every panel that asks, rather than one each: the workspace
 * hook and Administration read the same atom. A connection change drops the write and admin
 * capabilities at once, before the gateway answers, and bumps `revision` so private panels remount;
 * a change made while the session is changing hands reads nothing until the next change. Peeks
 * (focus, visibility, a hosted gateway's poll) read again without bumping it. A newer read
 * aborts the one still going, and an aborted read's answer is never taken. The read is a plain
 * promise, not an Effect fiber: its answer lands in the same microtask the hook's did, which the
 * panels' tests (and a status that answers at once) rely on.
 *
 * The connection itself (the gateway's status read, its window event, focus and visibility) is
 * given by the web bindings (`state/web.ts`), so this module names no browser global.
 */
import { Atom } from 'effect/reactivity'

export interface PortalConnection {
  /** The gateway's status (`getPortalConnectionStatus`). */
  readonly status: (signal: AbortSignal) => Promise<{ canWrite?: boolean; isAdmin?: boolean }>
  /** Whether the portal is reached through the gateway now (`getPortalConnectionMode() === 'gateway'`). */
  readonly throughGateway: () => boolean
  /** Calls back on each connection change with its reasons. Returns the unsubscribe. */
  readonly onChange: (listener: (detail: { reason?: string; sourceReason?: string }) => void) => () => void
  /** Calls back when the status should be peeked again. Returns the unsubscribe. */
  readonly onPeek: (listener: () => void) => () => void
}

const noConnection: PortalConnection = {
  status: () => Promise.reject(Error('No portal connection was given.')),
  throughGateway: () => false,
  onChange: () => () => {},
  onPeek: () => () => {},
}

export const portalConnectionAtom = Atom.make<PortalConnection>(noConnection).pipe(
  Atom.keepAlive,
  Atom.withLabel('nechako:portal-connection'),
)

export interface PortalSession {
  canWrite: boolean
  isAdmin: boolean
  /** Bumped on each connection change, so panels holding private state remount. */
  revision: number
}

const CLOSED: PortalSession = { canWrite: false, isAdmin: false, revision: 0 }

/** Read while some panel reads it: the listeners and any read still going end when the last goes. */
export const portalSessionAtom = Atom.make((get): PortalSession => {
  const connection = get(portalConnectionAtom)
  let current = CLOSED
  let reading: AbortController | undefined
  const set = (next: PortalSession) => {
    current = next
    get.setSelf(next)
  }
  const stopReading = () => {
    reading?.abort()
    reading = undefined
  }
  const read = (changed: boolean) => {
    stopReading()
    const controller = new AbortController()
    reading = controller
    const bump = changed ? 1 : 0
    connection.status(controller.signal).then(
      (status) => {
        if (controller.signal.aborted) return
        set({
          canWrite: connection.throughGateway() && !!status.canWrite,
          isAdmin: !!status.isAdmin,
          // First discovery has no previous identity to discard: remounting would lose typing.
          revision: current.revision + bump,
        })
      },
      () => {
        if (controller.signal.aborted) return
        set({ ...current, canWrite: false, isAdmin: false, revision: current.revision + bump })
      },
    )
  }
  get.addFinalizer(
    connection.onChange((detail) => {
      // Drop write and admin before waiting for the gateway: a slow read must not keep the old identity.
      set({ canWrite: false, isAdmin: false, revision: current.revision + 1 })
      stopReading()
      // While the session changes hands, its status may still describe the previous identity.
      if (detail.reason === 'session-changing' || detail.sourceReason === 'session-changing') return
      read(true)
    }),
  )
  get.addFinalizer(connection.onPeek(() => read(false)))
  get.addFinalizer(stopReading)
  read(false)
  return current
}).pipe(Atom.withLabel('nechako:portal-session'))
