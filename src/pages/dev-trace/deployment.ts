/**
 * Where this deployment of Trace lives, read from the build's `VITE_TRACE_*` variables (guide
 * docs/trace.md#standalone-build-and-export). PGMaps sets none of them, so every default is PGMaps'
 * own; the standalone build (`standalone/trace/.env`) sets them for a site of its own. A page reads a
 * deployment's address from here, never a literal. Keep this file free of DOM and network access.
 */

export type TraceDeployment = {
  /**
   * Where the header's back arrow goes: a route of this site, an https URL, or null for no arrow.
   * PGMaps' Dev Library (`/dev`) unless the build says otherwise.
   */
  back: string | null
}

type Env = Readonly<Record<string, string | boolean | undefined>>

/** Reads the variables, refusing a value that would send the page somewhere wrong. */
export function readTraceDeployment(env: Env): TraceDeployment {
  const raw = env.VITE_TRACE_BACK_URL
  // Unset means PGMaps' Dev Library; set but empty means no back arrow.
  const back = typeof raw === 'string' ? raw.trim() : '/dev'
  if (back && !back.startsWith('/') && !/^https:\/\//.test(back))
    throw new Error(`VITE_TRACE_BACK_URL must be a route, an https URL, or empty for none; got "${back}".`)
  return { back: back || null }
}

export const TRACE_DEPLOYMENT = readTraceDeployment(import.meta.env ?? {})
