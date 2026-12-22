/**
 * The engines PGMaps can hand a picture to, and where each is (`docs/engine-live-scenes.md`): one catalogue for the road
 * view (`src/pages/dev-forestry/externalRenderers.ts` re-exports it unchanged) and for any page drawing a live scene
 * (`chooseEngine.ts`). An engine is built from its submodule into `public/engines/<id>/` by `npm run engines:build`.
 *
 * DOM-free and network-free.
 */

/**
 * PGMaps' own drawing, then the engines. The road view reads these under its own names (`RoadRendererId`,
 * `ROAD_RENDERERS`, `roadRendererUrl` in `externalRenderers.ts`); its figure renderers are `FigureRendererId` there.
 */
export type RendererId = 'pgmaps' | 'worldgen' | 'nanite' | 'smartimposter'

export type RendererInfo = {
  id: RendererId
  label: string
  /** One line for the explanation beside the road view's option, the first page to list them. */
  summary: string
  /** Licence of the engine itself, as its LICENSE file states. */
  licence: string
  needsWebGpu: boolean
  /**
   * Automatic selection skips this engine on touch devices. A manual choice
   * still tries the worker when WebGPU is available.
   */
  desktopOnly?: boolean
  /**
   * Runs as a worker PGMaps starts: its script under the site's base, built from its submodule by
   * `npm run engines:build` (`scripts/build-engines.mjs`). Absent only for PGMaps' own drawing.
   */
  workerPath?: string
  /** Environment variable that, when set, names a page to run in a frame instead of the worker. */
  urlVariable?: string
}

export const RENDERERS: readonly RendererInfo[] = [
  {
    id: 'pgmaps',
    label: 'PGMaps',
    summary: 'The road view’s own drawing (MapLibre): the one the figures, saved views and images are made from.',
    licence: 'MIT',
    needsWebGpu: false,
  },
  {
    id: 'worldgen',
    label: 'threejs-worldgen',
    summary:
      'three.js trees grown from worldgen’s presets, placed at PGMaps’ stems with their own heights and crown widths. WebGPU, or WebGL2 where WebGPU is missing.',
    licence: 'Apache-2.0',
    needsWebGpu: false,
    workerPath: 'engines/worldgen/pgmaps-engine.js',
    urlVariable: 'VITE_FORESTRY_WORLDGEN_URL',
  },
  {
    id: 'nanite',
    label: 'Nanite Forest',
    summary:
      'GPU-driven cluster levels of detail (three.js, WebGPU), with separate component shapes for measured stems. Recorded dimensions are kept; procedural crown shapes remain approximations.',
    licence: 'MIT',
    needsWebGpu: true,
    workerPath: 'engines/nanite/pgmaps-engine.js',
    urlVariable: 'VITE_FORESTRY_NANITE_URL',
  },
  {
    id: 'smartimposter',
    label: 'SmartImposter',
    summary:
      'WebGPU road preview with PGMaps tree meshes, depth impostors, and traced tree shadows. Supports uncompressed textures.',
    licence: 'MIT',
    needsWebGpu: true,
    desktopOnly: true,
    workerPath: 'engines/smartimposter/pgmaps-engine.js',
  },
]

export function rendererInfo(id: RendererId): RendererInfo {
  return RENDERERS.find((entry) => entry.id === id) ?? RENDERERS[0]
}

/** How the engine at `url` runs: a script is a worker PGMaps starts, anything else a page in a frame. */
export function engineKindOf(url: string): 'worker' | 'frame' {
  return /\.m?js$/i.test(new URL(url, 'http://pgmaps.invalid/').pathname) ? 'worker' : 'frame'
}

/**
 * Names the build of an engine to load instead of its usual one, for local work: `id=address`, several joined by
 * commas, e.g. `smartimposter=engines/smartimposter-ride-preview/pgmaps-engine.js`. An address without a scheme or a
 * leading slash is read under the site's base, like the engines' own. Read here, so every page honours it.
 */
export const ENGINE_PREVIEW_VARIABLE = 'VITE_ENGINE_PREVIEW'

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

/**
 * Where an engine is, from the build's environment: its preview build when `VITE_ENGINE_PREVIEW` names one, else the
 * page its variable names when set, else its worker's script under the site's base (`BASE_URL`). Null for PGMaps' own
 * drawing.
 */
export function rendererUrl(
  id: RendererId,
  env: { BASE_URL?: unknown; [key: string]: unknown },
  browser: EngineBrowserOptions = DEFAULT_ENGINE_BROWSER_OPTIONS,
): string | null {
  const info = rendererInfo(id)
  if (!info.workerPath) return null
  const base = typeof env.BASE_URL === 'string' && env.BASE_URL ? env.BASE_URL.replace(/\/?$/, '/') : '/'
  const preview = previewAddresses(env[ENGINE_PREVIEW_VARIABLE]).get(id)
  if (preview)
    return withBrowserOptions(id, /^[a-z][a-z0-9+.-]*:|^\//i.test(preview) ? preview : `${base}${preview}`, browser)
  const named = info.urlVariable ? env[info.urlVariable] : undefined
  if (typeof named === 'string' && named.trim()) return withBrowserOptions(id, named.trim(), browser)
  return withBrowserOptions(id, `${base}${info.workerPath}?embed`, browser)
}

/**
 * What a person chose for the engines in this browser (View options), kept in the browser and never in a scene:
 * it is about this computer, not the assessment.
 */
export interface EngineBrowserOptions {
  /**
   * Nanite Forest keeps the tree types it grows in this browser's storage, so its page starts about a second
   * sooner the next time. About 120 MB for one scene's types and at most about 300 MB; off, the engine deletes
   * what it kept the next time its page starts.
   */
  keepGrownTrees: boolean
}

export const DEFAULT_ENGINE_BROWSER_OPTIONS: EngineBrowserOptions = { keepGrownTrees: false }

/** Stored engine choices read back: anything missing or of the wrong type is the default. */
export function parseEngineBrowserOptions(raw: unknown): EngineBrowserOptions {
  const value = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return { keepGrownTrees: value.keepGrownTrees === true }
}

/** The engine's address with this browser's choices on it (Nanite Forest's `treecache=1`). */
function withBrowserOptions(id: RendererId, url: string, browser: EngineBrowserOptions): string {
  if (id !== 'nanite' || !browser.keepGrownTrees || /[?&]treecache=/.test(url)) return url
  const hashAt = url.indexOf('#')
  const address = hashAt < 0 ? url : url.slice(0, hashAt)
  const hash = hashAt < 0 ? '' : url.slice(hashAt)
  return `${address}${address.includes('?') ? '&' : '?'}treecache=1${hash}`
}
