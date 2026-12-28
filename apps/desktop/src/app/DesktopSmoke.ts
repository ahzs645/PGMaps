/**
 * `--smoke-test`: drives the real window and checks the page mounted, the bridge answers, the
 * app's scheme serves the site and the tile cache with the right CORS, and a direct route loads.
 * `--smoke-atlas` adds the tree atlas in a utility process; `--smoke-network` fetches one real
 * LidarBC tile through the bridge, reads it back by range, and measures one whole catchment. It
 * fails unless the page's renderer runs in the operating system's sandbox.
 */
import type { BrowserWindow } from 'electron'
import type { RendererSandbox } from './rendererSandbox.ts'

/** A 1:2,500 bare-earth tile at Prince George, about 7 MB. */
const SMOKE_TILE =
  'https://nrs.objectstore.gov.bc.ca/gdwuts/093/093g/2024/dem/bc_093g087_3_4_1_xli1m_utm10_20240713_20240713.tif'
/** A PSCIS culvert near Prince George whose MRDEM catchment was about 400 ha. */
const SMOKE_CROSSING: [number, number] = [-121.54607791, 53.86802509]

const run = <T>(win: BrowserWindow, script: string) => win.webContents.executeJavaScript(script) as Promise<T>

export async function runSmoke(
  win: BrowserWindow,
  {
    origin,
    atlas,
    network,
    verifyAtlas,
    sandbox,
  }: {
    origin: string
    atlas: boolean
    network: boolean
    verifyAtlas: () => Promise<void>
    /** The page renderer's OS sandbox, read from the process (`rendererSandbox.ts`). */
    sandbox: () => Promise<RendererSandbox>
  },
) {
  const mounted = await run<{ mounted: boolean; webgpu: boolean; secure: boolean; bridge: number }>(
    win,
    `new Promise((resolve, reject) => { let n = 0; const t = setInterval(() => {
      if (document.querySelector('#root')?.childElementCount && window.pgmapsDesktop?.version === 2) {
        clearInterval(t); resolve({ mounted: true, webgpu: !!navigator.gpu, secure: isSecureContext, bridge: window.pgmapsDesktop.version })
      } else if (++n > 120) { clearInterval(t); reject(Error('React mount/bridge timed out')) } }, 250) })`,
  )
  if (!mounted.mounted || !mounted.secure || mounted.bridge !== 2)
    throw Error(`Desktop smoke failed: ${JSON.stringify(mounted)}`)
  // The page holds the bridge to downloads and local files: the smoke fails without the OS sandbox,
  // so a run that needed --no-sandbox (Chromium as root) cannot pass as a check of the shipped app.
  const renderer = await sandbox()
  if (!renderer.sandboxed) throw Error(`The page renderer is not in the OS sandbox: ${renderer.evidence}`)
  const info = await run<{ electron?: string; gpuFeatureStatus?: unknown }>(
    win,
    'window.pgmapsDesktop.getDiagnostics()',
  )
  if (!info.electron) throw Error('Desktop diagnostics IPC did not return an Electron version')
  // The local protocol in Chromium itself, not only through the Node handler.
  const asset = await run<{ ok: boolean; json: boolean; type: string | null }>(
    win,
    "fetch('/manifest.json').then(async r => ({ ok: r.ok, json: !!(await r.json()), type: r.headers.get('content-type') }))",
  )
  if (!asset.ok || !asset.json || !asset.type?.includes('json')) throw Error('Desktop manifest fetch failed')
  // Another host of the scheme: a CORS failure would throw here rather than give a 404.
  const missing = await run<number>(win, `fetch('pgmaps://lidarbc-cache/${'0'.repeat(64)}.tif').then(r => r.status)`)
  if (missing !== 404) throw Error(`Tile cache answered ${missing} for a missing tile`)
  const cache = await run<{ files: number }>(win, 'window.pgmapsDesktop.lidarBc.cacheSummary()')
  if (typeof cache.files !== 'number') throw Error('Tile cache summary failed')
  let tile: unknown = null
  let whole: unknown = null
  if (network) {
    tile = await run(
      win,
      `(async () => {
        const events = []
        const off = window.pgmapsDesktop.lidarBc.onProgress(p => events.push(p.state))
        const [first] = await window.pgmapsDesktop.lidarBc.fetch({ requestId: 'smoke1', urls: [${JSON.stringify(SMOKE_TILE)}] })
        const [again] = await window.pgmapsDesktop.lidarBc.fetch({ requestId: 'smoke2', urls: [${JSON.stringify(SMOKE_TILE)}] })
        off()
        const r = await fetch(first.cacheUrl, { headers: { Range: 'bytes=0-3' } })
        const head = Array.from(new Uint8Array(await r.arrayBuffer()))
        return { bytes: first.bytes, fromCache: again.fromCache, status: r.status, range: r.headers.get('content-range'), head, events }
      })()`,
    )
    const t = tile as { status: number; head: number[]; fromCache: boolean; bytes: number }
    if (t.status !== 206 || t.head[0] !== 0x49 || !t.fromCache || !(t.bytes > 1e5))
      throw Error(`LidarBC tile fetch failed: ${JSON.stringify(tile)}`)
    whole = await run(
      win,
      `window.pgmapsDesktop.wholeCatchments.measure({ requestId: 'smoke3', anchor: ${JSON.stringify(SMOKE_CROSSING)},
        points: [{ id: 'smoke', coordinate: ${JSON.stringify(SMOKE_CROSSING)} }] })`,
    )
    const w = whole as { catchments: { areaHa: number }[]; marginM: number }
    if (!(w.catchments[0]?.areaHa > 0)) throw Error(`Whole catchment failed: ${JSON.stringify(whole)}`)
  }
  await win.loadURL(`${origin}/dev/forestry/visual-quality`)
  const deepRoute = await run<boolean>(win, "location.pathname === '/dev/forestry/visual-quality'")
  if (!deepRoute) throw Error('Desktop direct route failed')
  if (atlas) await verifyAtlas()
  console.log(
    'PGMaps desktop smoke:',
    JSON.stringify({
      ...mounted,
      sandbox: renderer.evidence,
      deepRoute,
      atlas,
      gpuFeatureStatus: info.gpuFeatureStatus,
      tile,
      whole,
    }),
  )
}
