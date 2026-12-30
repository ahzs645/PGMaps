import * as Effect from 'effect/Effect'
import { readFailure, readFamily } from '@/lib/state/reads'

/** A capability probe only. requestSession requires its own explicit user action. */
export const canPresentVR = readFamily('corridor:city:vr', (_: null) =>
  Effect.tryPromise({
    try: async () =>
      Boolean(
        window.isSecureContext &&
        typeof navigator.xr?.requestSession === 'function' &&
        (await navigator.xr.isSessionSupported('immersive-vr')),
      ),
    catch: readFailure,
  }),
)
