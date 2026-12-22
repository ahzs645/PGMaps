import {
  parsePreference as parseStored,
  rendererOrder,
  type RendererPreference,
} from '@pgmaps/geo-toolkit/rendererPreference'
/**
 * Which engine draws a live scene (`docs/engine-live-scenes.md`, **Choosing**), and why not when the page draws for
 * itself.
 *
 * A page lists the engines it would use, in order, and the capabilities it cannot do without. The engines, their
 * addresses and what they need come from the one catalogue the road view uses (`RENDERERS`,
 * `rendererUrl` in `catalogue.ts`, which `src/pages/dev-forestry/externalRenderers.ts` re-exports under its own names). For local work one engine can be pointed at
 * another build by `VITE_ENGINE_PREVIEW` (`engineUrl`). The answer is an engine to try, or the page's own picture with
 * the reason in plain words; what the engine's hello and its running say later has its reasons here too.
 *
 * Nothing here knows what the page shows. DOM-free and network-free.
 */

import { rendererInfo, rendererUrl, type RendererId } from './catalogue'

/** An engine a page may list: any of the catalogue's but PGMaps' own drawing. */
export type LiveEngineId = Exclude<RendererId, 'pgmaps'>

/** What the person chose: whatever works (`auto`), the page's own picture, or one engine. */
export type EnginePreference = RendererPreference<LiveEngineId>

/** What the browser can do, read once by the page. */
export type EngineDevice = {
  /** `'gpu' in navigator`. */
  webGpu: boolean
  /** `matchMedia('(pointer: coarse)')`: a phone or tablet. */
  coarsePointer: boolean
  /** `isSecureContext`, where the page can be opened over plain http: browsers hide WebGPU there. */
  secureContext?: boolean
}

export type EnginePlan =
  | { engine: LiveEngineId; label: string; url: string; reason: null }
  | { engine: null; label: null; url: null; reason: string | null }

/**
 * Names the build of an engine to load instead of its usual one, for local work: `id=address`, several joined by
 * commas, e.g. `smartimposter=engines/smartimposter-ride-preview/pgmaps-engine.js`. An address without a scheme or a
 * leading slash is read under the site's base, like the engines' own.
 */
export const ENGINE_PREVIEW_VARIABLE = 'VITE_ENGINE_PREVIEW'

type Env = { BASE_URL?: unknown; [key: string]: unknown }

/** The preview addresses `VITE_ENGINE_PREVIEW` names, by engine id. */
export function previewAddresses(value: unknown): Map<string, string> {
  const out = new Map<string, string>()
  if (typeof value !== 'string') return out
  for (const part of value.split(',')) {
    const at = part.indexOf('=')
    const id = part.slice(0, at).trim()
    const address = part.slice(at + 1).trim()
    if (at > 0 && id && address) out.set(id, address)
  }
  return out
}

/** Where an engine's worker is: its preview build when `VITE_ENGINE_PREVIEW` names one, else the catalogue's address. */
export function engineUrl(id: LiveEngineId, env: Env): string | null {
  const preview = previewAddresses(env[ENGINE_PREVIEW_VARIABLE]).get(id)
  if (!preview) return rendererUrl(id, env)
  if (/^[a-z][a-z0-9+.-]*:|^\//i.test(preview)) return preview
  const base = typeof env.BASE_URL === 'string' && env.BASE_URL ? env.BASE_URL.replace(/\/?$/, '/') : '/'
  return `${base}${preview}`
}

/** Why an engine cannot be tried here, or null when it can. `chosen`: the person asked for it by name. */
function unavailable(id: LiveEngineId, url: string | null, device: EngineDevice, chosen: boolean): string | null {
  const { label, needsWebGpu, desktopOnly } = rendererInfo(id)
  if (!url) return `${label} is not set up on this site.`
  if (needsWebGpu && !device.webGpu && device.secureContext === false)
    return `${label} needs WebGPU, which only works over https://. This page was loaded over http://.`
  if (needsWebGpu && !device.webGpu) return `${label} needs WebGPU, which this browser does not offer.`
  if (desktopOnly && device.coarsePointer && !chosen)
    return `Automatic skips ${label} on a phone or tablet. You can select it manually to try it here.`
  return null
}

/**
 * The engine to try, in the page's order, or the page's own picture and why. The person's choice of one engine is
 * tried even on a phone; their choice of the page's own picture has no reason to give.
 */
export function chooseEngine({
  engines,
  preference,
  device,
  env,
}: {
  engines: readonly LiveEngineId[]
  preference: EnginePreference
  device: EngineDevice
  env: Env
}): EnginePlan {
  if (preference === 'own' || !engines.length) return { engine: null, label: null, url: null, reason: null }
  const order = rendererOrder(engines, preference)
  let first: string | null = null
  for (const id of order) {
    const url = engineUrl(id, env)
    const reason = unavailable(id, url, device, preference !== 'auto')
    if (!reason && url) return { engine: id, label: rendererInfo(id).label, url, reason: null }
    first ??= reason
  }
  return { engine: null, label: null, url: null, reason: first }
}

/** A stored choice read back: anything not one of the page's engines, `auto` or `own` is `auto`. */
export const parsePreference = parseStored<LiveEngineId>

/** The capabilities in `needs` an engine's hello did not list. */
export function missingCapabilities(accepts: unknown, needs: readonly string[]): string[] {
  const listed = Array.isArray(accepts) ? accepts : []
  return needs.filter((need) => !listed.includes(need))
}

/** Why an engine that answered is not used: what its hello lacked. */
export function helloReason(label: string, missing: readonly string[]): string {
  return `This build of ${label} cannot draw a live scene (it lacks ${missing.join(' and ')}).`
}

/** Why an engine that never answered is not used. */
export function silentReason(label: string, waitedMs: number): string {
  return `${label} did not start within ${Math.round(waitedMs / 1000)} s.`
}

/** Why an engine that failed is not used, from its own message. */
export function failedReason(label: string, message: string | null | undefined): string {
  const said = (message ?? '').trim().replace(/\.$/, '')
  // Some WebViews expose WebGPU but cannot supply an adapter. The graphics
  // library's list of backends for other operating systems is not actionable.
  if (/no suitable graphics adapter found|webgpu found no adapters/i.test(said))
    return `${label} couldn’t find a compatible graphics adapter on this device.`
  return said ? `${label} stopped: ${said}.` : `${label} stopped.`
}
