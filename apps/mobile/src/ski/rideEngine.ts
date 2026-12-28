import { chooseEngine, failedReason, type EnginePlan } from '@/lib/engines/chooseEngine'
import { SITE_CONFIG } from '@/lib/siteConfig'
import { RIDE_ENGINES } from '@/pages/dev-ski-hills/rideEngines'

export type RideDisplay = { label: string; reason?: string }

// The device choice comes from native code. Expo runs the ride itself on the web platform.
// Explicit preference lets Field try the first ride engine even on a touch screen.
// A development server's plain http address hides WebGPU from the ride (`npm run start:https`).
export function fieldRidePlan(ios: boolean, webGpu: boolean, online: boolean, secureContext = true): EnginePlan {
  const plan = chooseEngine({
    engines: RIDE_ENGINES,
    preference: ios ? RIDE_ENGINES[0] : 'own',
    device: { webGpu, coarsePointer: true, secureContext },
    env: { BASE_URL: SITE_CONFIG.origin },
  })
  if (!plan.engine || online) return plan
  return { engine: null, label: null, url: null, reason: `${plan.label} needs a connection to start.` }
}

/** Worker entry points must be local to the document. Import the catalogue's HTTPS
 * module from a local entry so its relative model, shader and WASM URLs stay intact. */
export function localWorkerEntry(plan: EnginePlan, lifetime: AbortSignal): EnginePlan {
  if (!plan.engine) return plan
  try {
    const url = URL.createObjectURL(new Blob(['import ' + JSON.stringify(plan.url)], { type: 'text/javascript' }))
    lifetime.addEventListener('abort', () => URL.revokeObjectURL(url), { once: true })
    return { ...plan, url }
  } catch {
    return { engine: null, label: null, url: null, reason: `${plan.label} could not start its graphics worker.` }
  }
}

type GpuProbe = { requestAdapter(): Promise<unknown> }

/** WebGPU can be there with no adapter behind it (the iOS Simulator, a virtual machine). The engine finds that out only
 * after its worker, shaders and forest are loaded, some seconds in; asked here first, the ride starts on Three.js at
 * once. An answer that fails or takes over a second leaves the plan alone, as the engine has its own fallback. */
export async function planWithAdapter(plan: EnginePlan, gpu: GpuProbe | undefined): Promise<EnginePlan> {
  if (!plan.engine || !gpu) return plan
  const slow = new Promise<true>((resolve) => setTimeout(() => resolve(true), 1000))
  const adapter = await Promise.race([gpu.requestAdapter(), slow]).catch(() => true)
  if (adapter) return plan
  return { engine: null, label: null, url: null, reason: failedReason(plan.label, 'WebGPU found no adapters') }
}
