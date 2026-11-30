/**
 * Where a job runs: this browser or a render server (docs/forestry-visual-quality.md, **Running a run off the
 * page**). A pure rule over what the page knows: the job, `renderEstimate`'s time for it, what this device offers
 * (`DeviceProbe`, gathered by the page) and whether a server is configured and allowed. No DOM or network access.
 *
 * - The live road view always draws here: it answers the reviewer's hands.
 * - A sightline run stays here unless it is long (`RUN_LONG_MS`) or a batch, and a server may take it: it is seconds
 *   of CPU, and the scene stays on this computer.
 * - An engine's final render goes to the server when this device cannot draw it (no WebGPU adapter for an engine that
 *   needs one, a software adapter, a phone or tablet, too little memory), when it would take longer than
 *   `RENDER_LONG_MS` here, or for a batch of renders; otherwise here.
 * - The reviewer's choice (`policy`) wins: `local-only` never sends anything, `server-preferred` sends whatever a server
 *   may take.
 */
import type { RenderEngineId } from './renderEstimate'

export type RenderSite = 'local' | 'server'

export type SiteJob =
  | { kind: 'live-view' }
  | { kind: 'sightline-run'; estimateMs: number; batch?: number }
  | { kind: 'engine-render'; engine: RenderEngineId; needsWebGpu: boolean; estimateMs: number; batch?: number }

/** What the page can tell about this device. */
export type DeviceProbe = {
  /** `navigator.gpu.requestAdapter()` gave an adapter. */
  webgpuAdapter: boolean
  /** The adapter says it is a fallback (software) adapter, or WebGL reports a software renderer (SwiftShader). */
  softwareGpu: boolean
  /** `navigator.deviceMemory`, GB, where the browser gives it. */
  deviceMemoryGb: number | null
  /** A coarse pointer and no hover: a phone or tablet. */
  touchOnly: boolean
}

export type SitePolicy = 'local-only' | 'auto' | 'server-preferred'

/** A sightline run longer than this goes to a server when one may take it. */
export const RUN_LONG_MS = 60_000
/** An engine render longer than this here goes to a server when one may take it. */
export const RENDER_LONG_MS = 120_000
/** Below this much memory an engine's final render (a stand of about 1.4 M stems, hundreds of MB) goes to a server. */
export const RENDER_MIN_MEMORY_GB = 8
/** A batch of at least this many jobs goes to a server when one may take it. */
export const BATCH_TO_SERVER = 4

export type SiteChoice = { site: RenderSite; reason: string }

export function chooseRenderSite(
  job: SiteJob,
  probe: DeviceProbe,
  server: { available: boolean; allowed: boolean },
  policy: SitePolicy = 'auto',
): SiteChoice {
  if (job.kind === 'live-view') return { site: 'local', reason: 'The road view draws on this computer.' }
  const canSend = server.available && server.allowed && policy !== 'local-only'
  if (!canSend)
    return {
      site: 'local',
      reason:
        policy === 'local-only'
          ? 'Set to run on this computer only.'
          : !server.allowed
            ? 'This project may not be sent to a render server.'
            : 'No render server is set up.',
    }
  if (policy === 'server-preferred') return { site: 'server', reason: 'Set to prefer the render server.' }
  const batch = job.batch ?? 1
  if (job.kind === 'sightline-run') {
    if (job.estimateMs > RUN_LONG_MS) return { site: 'server', reason: 'A long run: the server keeps this page free.' }
    if (batch >= BATCH_TO_SERVER) return { site: 'server', reason: `A batch of ${batch} runs.` }
    return { site: 'local', reason: 'A short run: it stays on this computer.' }
  }
  if (job.needsWebGpu && !probe.webgpuAdapter)
    return { site: 'server', reason: 'This browser has no WebGPU adapter for this engine.' }
  if (probe.softwareGpu) return { site: 'server', reason: 'This browser draws without a graphics card.' }
  if (probe.touchOnly) return { site: 'server', reason: 'A phone or tablet: the final render is sent to the server.' }
  if (probe.deviceMemoryGb !== null && probe.deviceMemoryGb < RENDER_MIN_MEMORY_GB)
    return { site: 'server', reason: `This device reports ${probe.deviceMemoryGb} GB of memory.` }
  if (job.estimateMs > RENDER_LONG_MS) return { site: 'server', reason: 'It would take over 2 min here.' }
  if (batch >= BATCH_TO_SERVER) return { site: 'server', reason: `A batch of ${batch} renders.` }
  return { site: 'local', reason: 'This computer can draw it.' }
}
