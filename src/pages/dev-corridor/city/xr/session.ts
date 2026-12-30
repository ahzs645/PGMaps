export type VRStatus =
  | 'checking'
  | 'unsupported'
  | 'ready'
  | 'starting'
  | 'active'
  | 'ending'
  | 'denied'
  | 'failed'
  | 'ended'

export type Present = (
  session: XRSession,
  fail: () => void,
) => {
  ready: Promise<void>
  dispose(): void
}

interface Driver {
  request(): Promise<XRSession>
  load(): Promise<Present>
  resume(): void
}

const denied = (error: unknown) =>
  error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'SecurityError')

/** The browser can end a session at any time, including while Three prepares the GL context. */
export function vrSession(driver: Driver) {
  let current: { exit(): void; dispose(): void } | null = null
  let disposed = false
  function toggle(report: (status: VRStatus) => void) {
    if (disposed) return
    if (current) return current.exit()

    let session: XRSession | undefined
    let presentation: ReturnType<Present> | undefined
    let active = false
    let closing = false
    let result: 'ended' | 'failed' = 'ended'
    const live = () => current === attempt

    function finish(status: VRStatus) {
      if (!live()) return
      current = null
      session?.removeEventListener('end', ended)
      presentation?.dispose()
      if (!disposed) driver.resume()
      report(status)
    }
    function ended() {
      finish(result)
    }
    async function close(reason: 'ended' | 'failed') {
      if (!live() || !session || closing) return
      result = reason
      closing = true
      report('ending')
      try {
        // The end event lets Three restore the framebuffer. The promise can settle first.
        await session.end()
      } catch {
        finish('failed')
      }
    }

    const attempt = {
      exit() {
        if (active) void close('ended')
      },
      dispose() {
        finish('ended')
        if (!closing && session) void session.end().catch(() => {})
      },
    }
    current = attempt
    report('starting')
    async function enter() {
      try {
        // Keep the request in the click's activation, before any asynchronous work.
        const accepted = await driver.request()
        if (!live()) {
          await accepted.end()
          return
        }
        session = accepted
        session.addEventListener('end', ended)
        const connect = await driver.load()
        if (!live()) return
        presentation = connect(session, () => void close('failed'))
        // Three installs its own end handler synchronously in setSession. Restore the canvas
        // after that handler has released the XR framebuffer and reset its pixel ratio.
        session.removeEventListener('end', ended)
        session.addEventListener('end', ended)
        await presentation.ready
        if (!live() || closing) return
        active = true
        report('active')
      } catch (error) {
        if (session) void close('failed')
        else finish(denied(error) ? 'denied' : 'failed')
      }
    }
    void enter()
  }
  return {
    toggle,
    busy: () => current !== null,
    dispose() {
      disposed = true
      current?.dispose()
    },
  }
}
