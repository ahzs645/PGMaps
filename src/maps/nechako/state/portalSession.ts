/**
 * What the portal connection allows now (`docs/state-atoms.md`, **`useSyncExternalStore` stores**).
 * Portable.
 *
 * One read of the gateway's status for every panel that asks, rather than one each: the workspace
 * hook, Administration, Connection, Projects and the submission readers all read `portalStatusAtom`,
 * and `portalSessionAtom` is what it allows. A connection change drops logged-in, write and admin at
 * once, before the gateway answers, and bumps `revision` so private panels remount; a change made
 * while the session is changing hands reads nothing until the next change. Peeks (focus,
 * visibility, a hosted gateway's poll, a panel joining) read again without bumping it. A newer read
 * aborts the one still going, and an aborted read's answer is never taken. The read is a plain
 * promise, not an Effect fiber: its answer lands in the same microtask the hook's did, which the
 * panels' tests (and a status that answers at once) rely on.
 *
 * Each read is numbered (`asked`), and the state says which read its answer came from (`answerOf`),
 * so a panel that mounts can ignore every answer asked before it (`state/web.tsx`,
 * `usePortalStatus`), as its own read on mount did.
 *
 * The connection itself (the gateway's status read, its window event, focus and visibility) is
 * given by the web bindings (`state/web.tsx`), so this module names no browser global.
 */
import { Atom } from 'effect/reactivity'

/** The gateway's answer (`PortalConnectionStatus`). */
export interface PortalStatus {
  readonly available?: boolean
  readonly loggedIn?: boolean
  readonly readOnly?: boolean
  readonly canWrite?: boolean
  readonly isAdmin?: boolean
  readonly expiresAfterIdleSeconds?: number
}

export interface PortalConnection {
  /** The gateway's status (`getPortalConnectionStatus`). */
  readonly status: (signal: AbortSignal) => Promise<PortalStatus>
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

export interface PortalStatusState {
  /** The last answer, with logged-in, write and admin dropped since a change; none after a failed read. */
  readonly status: PortalStatus | undefined
  /** Whether the portal was reached through the gateway when that answer came. */
  readonly throughGateway: boolean
  /** The last read's failure, as the read gave it. */
  readonly failure: unknown
  /** Reads asked so far: the read now going (or last asked) is number `asked`. */
  readonly asked: number
  /** Which read `status` (or `failure`) answered, 0 before any. A change keeps it: what it drops is still that answer. */
  readonly answerOf: number
  /** Bumped on each connection change, so panels holding private state remount. */
  readonly revision: number
  /** Reads the status again now (Check connection); resolves with its failure, if it failed. */
  readonly check: () => Promise<unknown>
}

const SIGNED_OUT = { loggedIn: false, canWrite: false, isAdmin: false } as const

/** Read while some panel reads it: the listeners and any read still going end when the last goes. */
export const portalStatusAtom = Atom.make((get): PortalStatusState => {
  const connection = get(portalConnectionAtom)
  let reading: AbortController | undefined
  let current: PortalStatusState
  const set = (next: Partial<PortalStatusState>) => {
    current = { ...current, ...next }
    get.setSelf(current)
  }
  const stopReading = () => {
    reading?.abort()
    reading = undefined
  }
  const read = (changed: boolean): Promise<unknown> => {
    stopReading()
    const controller = new AbortController()
    reading = controller
    // Numbered without telling the panels: only an answer changes what they show.
    const asked = current.asked + 1
    current = { ...current, asked }
    const bump = changed ? 1 : 0
    return connection.status(controller.signal).then(
      (status) => {
        if (controller.signal.aborted) return
        set({
          status,
          throughGateway: connection.throughGateway(),
          failure: undefined,
          answerOf: asked,
          // First discovery has no previous identity to discard: remounting would lose typing.
          revision: current.revision + bump,
        })
      },
      (failure) => {
        if (controller.signal.aborted) return
        set({ status: undefined, failure, answerOf: asked, revision: current.revision + bump })
        return failure
      },
    )
  }
  current = {
    status: undefined,
    throughGateway: false,
    failure: undefined,
    asked: 0,
    answerOf: 0,
    revision: 0,
    check: () => read(false),
  }
  get.addFinalizer(
    connection.onChange((detail) => {
      // Drop logged-in, write and admin before waiting for the gateway: a slow read must not keep the
      // old identity. Whether the gateway is there at all is not the identity's, so it stays.
      set({ status: current.status && { ...current.status, ...SIGNED_OUT }, revision: current.revision + 1 })
      stopReading()
      // While the session changes hands, its status may still describe the previous identity.
      if (detail.reason === 'session-changing' || detail.sourceReason === 'session-changing') return
      void read(true)
    }),
  )
  get.addFinalizer(connection.onPeek(() => void read(false)))
  get.addFinalizer(stopReading)
  void read(false)
  return current
}).pipe(Atom.withLabel('nechako:portal-status'))

export interface PortalSession {
  canWrite: boolean
  isAdmin: boolean
  /** Bumped on each connection change, so panels holding private state remount. */
  revision: number
}

const sameSession = (a: PortalSession, b: PortalSession) =>
  a.canWrite === b.canWrite && a.isAdmin === b.isAdmin && a.revision === b.revision

/** What the connection allows: writes only through the gateway. Changes only when one of the three does. */
export const portalSessionAtom = Atom.make((get): PortalSession => {
  const { status, throughGateway, revision } = get(portalStatusAtom)
  return { canWrite: throughGateway && !!status?.canWrite, isAdmin: !!status?.isAdmin, revision }
}).pipe(Atom.withEquality(sameSession), Atom.withLabel('nechako:portal-session'))
