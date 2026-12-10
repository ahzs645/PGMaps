/**
 * The BC EnviroScreen release's web binding (`docs/state-atoms.md`, **Portable atoms and their
 * bindings**): the browser's reader of the release files, given through `ToolState`, and the hook
 * the score builder reads the release with. The read itself is `bcEnviroScreenReadAtom`
 * (`state/reads.ts`).
 */
import { useAtomValue } from '@effect/atom-react'
import * as Cause from 'effect/Cause'
import { AsyncResult, Atom } from 'effect/reactivity'
import {
  validateBcEnviroScreenRelease,
  type BcEnviroScreenLhaRow,
  type BcEnviroScreenManifest,
  type BcEnviroScreenReleaseDocument,
} from '../lib/bcEnviroScreenRelease'
import { withBase } from '@/lib/dataUrl'
import {
  bcEnviroScreenReadAtom,
  bcEnviroScreenReaderAtom,
  keptBcEnviroScreenReleaseAtom,
  type BcEnviroScreenReadFailure,
  type BcEnviroScreenReader,
  type BcEnviroScreenRelease,
} from '../state/reads'

const DEFAULT_BASE_URL = 'https://data.map.ahmad.sh/environmental-burden/bc-enviro-screen'
const BASE_URL = (import.meta.env.VITE_BC_ENVIRO_SCREEN_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '')
const LOCAL_RELEASE_BASE_URL = '/data/environmental-burden/bc-enviro-screen/release'

interface LatestPointer {
  schemaVersion: number
  releaseId: string
  manifestUrl: string
  files: Record<string, string>
}

interface ReleaseBoundDocument {
  schemaVersion: number
  releaseId: string
}

let lastValidRelease: BcEnviroScreenRelease | null = null
const EMPTY_ROWS = new Map<string, BcEnviroScreenLhaRow>()

async function fetchJson<T>(url: string, cache: RequestCache, signal: AbortSignal): Promise<T> {
  const response = await fetch(withBase(url), { cache, signal })
  if (!response.ok) throw new Error(`BC EnviroScreen request failed (${response.status}): ${url}`)
  return response.json() as Promise<T>
}

async function loadReleaseFromBase(
  baseUrl: string,
  signal: AbortSignal,
  usePointerUrls: boolean,
): Promise<BcEnviroScreenRelease> {
  const latestResponse = await fetch(withBase(`${baseUrl}/latest.json`), { cache: 'no-cache', signal })
  if (!latestResponse.ok) throw new Error(`BC EnviroScreen latest pointer failed (${latestResponse.status}).`)
  const latest = (await latestResponse.json()) as LatestPointer
  if (latest.schemaVersion !== 1 || !latest.releaseId || !latest.manifestUrl) {
    throw new Error('BC EnviroScreen latest pointer is invalid.')
  }
  const localReleaseBase = `${baseUrl}/${latest.releaseId}`
  const manifestUrl = usePointerUrls ? latest.manifestUrl : `${localReleaseBase}/manifest.json`
  const indicatorUrl = usePointerUrls ? latest.files?.['lha-indicators'] : `${localReleaseBase}/lha-indicators.json`
  const definitionsUrl = usePointerUrls
    ? latest.files?.['indicator-definitions']
    : `${localReleaseBase}/indicator-definitions.json`
  const scoresUrl = usePointerUrls ? latest.files?.['lha-scores'] : `${localReleaseBase}/lha-scores.json`
  if (!indicatorUrl || !definitionsUrl || !scoresUrl) {
    throw new Error('BC EnviroScreen latest pointer is missing calculation-ready release files.')
  }
  const [manifest, indicators, definitions, scores] = await Promise.all([
    fetchJson<BcEnviroScreenManifest>(manifestUrl, 'force-cache', signal),
    fetchJson<BcEnviroScreenReleaseDocument>(indicatorUrl, 'force-cache', signal),
    fetchJson<ReleaseBoundDocument>(definitionsUrl, 'force-cache', signal),
    fetchJson<ReleaseBoundDocument>(scoresUrl, 'force-cache', signal),
  ])
  if (manifest.releaseId !== latest.releaseId)
    throw new Error('BC EnviroScreen latest pointer targets mismatched files.')
  if (definitions.releaseId !== latest.releaseId || scores.releaseId !== latest.releaseId) {
    throw new Error('BC EnviroScreen release files do not share one release ID.')
  }
  return {
    releaseId: latest.releaseId,
    manifest,
    rowsByLhaCode: validateBcEnviroScreenRelease(manifest, indicators),
  }
}

async function loadRelease(signal: AbortSignal): Promise<BcEnviroScreenRelease> {
  try {
    return await loadReleaseFromBase(BASE_URL, signal, true)
  } catch (remoteError) {
    if (signal.aborted) throw remoteError
    try {
      return await loadReleaseFromBase(LOCAL_RELEASE_BASE_URL, signal, false)
    } catch (localError) {
      const remoteMessage = remoteError instanceof Error ? remoteError.message : 'remote release unavailable'
      const localMessage = localError instanceof Error ? localError.message : 'local release unavailable'
      throw new Error(`BC EnviroScreen release unavailable. Remote: ${remoteMessage} Local: ${localMessage}`)
    }
  }
}

const browserReader: BcEnviroScreenReader = {
  read: async (signal) => {
    const release = await loadRelease(signal)
    lastValidRelease = release
    return release
  },
}

/** The browser's release reader and the last release this visit read, as `ToolState`'s initial values. */
export function bcEnviroScreenBindings() {
  return [
    [bcEnviroScreenReaderAtom, browserReader],
    [keptBcEnviroScreenReleaseAtom, lastValidRelease],
  ] as const
}

const notAskedAtom: Atom.Atom<AsyncResult.AsyncResult<BcEnviroScreenRelease, BcEnviroScreenReadFailure>> = Atom.make(
  AsyncResult.initial<BcEnviroScreenRelease, BcEnviroScreenReadFailure>(),
).pipe(Atom.withLabel('scorebuilder:bc-enviro-screen-not-asked'))

const failureMessage = (cause: Cause.Cause<unknown>): string => {
  const error = Cause.squash(cause)
  return error instanceof Error ? error.message : 'Unable to load BC EnviroScreen release.'
}

/**
 * The release while `enabled`: the last valid one (kept through a failed read, which reports its
 * error beside it), whether it is still being read, and why it could not be. Off, nothing is read.
 */
export function useBcEnviroScreenData(enabled: boolean) {
  const result = useAtomValue(enabled ? bcEnviroScreenReadAtom : notAskedAtom)
  const release = useAtomValue(keptBcEnviroScreenReleaseAtom)
  const error = enabled && AsyncResult.isFailure(result) && !result.waiting ? failureMessage(result.cause) : null

  return {
    releaseId: enabled ? (release?.releaseId ?? null) : null,
    manifest: enabled ? (release?.manifest ?? null) : null,
    rowsByLhaCode: enabled ? (release?.rowsByLhaCode ?? EMPTY_ROWS) : EMPTY_ROWS,
    loading: enabled && !release && !error,
    error,
    usingCachedRelease: Boolean(enabled && error && release),
  }
}
