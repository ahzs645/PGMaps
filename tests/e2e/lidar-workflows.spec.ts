import { expect, test, type Page, type Response } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'

test.use({
  serviceWorkers: 'block',
  viewport: { width: 1440, height: 1000 },
  launchOptions: {
    executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-gpu-sandbox',
      '--enable-blink-features=WebMCP',
    ],
  },
})
test.setTimeout(150_000)
const dir = resolve('tests/fixtures/regional-copc')
const west = 'synthetic-512000-5971500.copc.laz'
const east = 'synthetic-512500-5971500.copc.laz'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
function monitor(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (m) => {
    if (m.text().includes('Failed to setup coordinate transformation')) errors.push(m.text())
    if (m.type() === 'error' && /luma\.gl|deck\.gl|multiple versions|tile3d/i.test(m.text())) errors.push(m.text())
  })
  page.on('request', (r) => {
    if (new URL(r.url()).hostname === 'tiles.invalid') errors.push('Local GLB leaked to the network.')
  })
  return errors
}
async function download(page: Page, name: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, name).click()])
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) }
}

test('exports the selection and the full scene, displays local 3D Tiles and restores the single mesh', async ({
  page,
}) => {
  const errors = monitor(page)
  await page.goto('/dev/lidar/buildings/')
  await expect(button(page, 'Download GLB')).toBeVisible({ timeout: 60000 })
  const one = await download(page, 'Download GLB')
  expect(one.name).toMatch(/^PGMaps-roof-\d+\.glb$/)
  const scene = (bytes: Buffer) => JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
  expect(scene(one.bytes).extras.featureCount).toBe(1)
  await page.getByLabel('Blender export').click()
  await page.getByRole('option', { name: 'All 178 patches' }).click()
  const all = await download(page, 'Download GLB')
  expect(all.name).toBe('PGMaps-roof-candidates.glb')
  expect(scene(all.bytes).extras).toMatchObject({
    featureCount: 178,
    verified: false,
    origin: scene(one.bytes).extras.origin,
  })
  await button(page, 'Preview 3D Tiles').click()
  const tiles = page.getByText('Show all patches as 3D Tiles', { exact: true })
  await expect(page.getByText(/19,120 triangles · [1-9]\d* of 15 tiles viewed/)).toBeVisible({ timeout: 45000 })
  await page.getByRole('tab', { name: 'Map', exact: true }).click()
  await page.getByRole('tab', { name: 'Analyze', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Show all patches as 3D Tiles' })).toBeChecked()
  const archive = await download(page, 'Download tiles ZIP')
  const zip = unzipSync(archive.bytes)
  expect(JSON.parse(strFromU8(zip['tileset.json'])).asset.version).toBe('1.1')
  expect(Object.keys(zip)).toHaveLength(16)
  await tiles.click()
  await expect(page.getByRole('checkbox', { name: /Show selected LoD2.2 mesh/ })).toBeChecked()
  await tiles.click()
  await expect(page.getByRole('checkbox', { name: /Show selected LoD2.2 mesh/ })).not.toBeChecked()
  expect(errors).toEqual([])
})

test('distinguishes ground classes and recovers the source-cell inspector after a raster failure', async ({ page }) => {
  const errors = monitor(page)
  await page.goto('/dev/lidar/buildings/')
  await expect(button(page, 'Download GLB')).toBeVisible({ timeout: 60000 })
  await page.route('**/ground-confidence.tif', (route) => route.fulfill({ status: 503 }), { times: 1 })
  await page.getByRole('tab', { name: 'Data', exact: true }).click()
  await expect(page.getByText(/63.28%.*1,446,262 cells/)).toBeVisible()
  await expect(page.getByText(/36.48%.*833,618 cells/)).toBeVisible()
  await expect(page.getByText(/0.24%.*5,556 cells/)).toBeVisible()
  await button(page, 'Map ground classes').click()
  await expect(page.getByText('Missing', { exact: true })).toHaveCount(2)
  const canvas = page.locator('[data-lidar-map] .maplibregl-canvas').first()
  await canvas.click()
  await expect(page.getByText('Ground grid unavailable. Click to retry.').first()).toBeVisible({ timeout: 20000 })
  await canvas.click()
  await expect(page.getByText(/(Measured|Interpolated|Missing) ground · 1 m source cell/).first()).toBeVisible({
    timeout: 20000,
  })
  await button(page, 'Support distance').click()
  await expect(page.getByText('Missing', { exact: true })).toHaveCount(1)
  await canvas.click()
  await expect(page.getByText(/m to nearest ground cell · 1 m source grid/).first()).toBeVisible({ timeout: 20000 })
  expect(errors).toEqual([])
})

test('refuses stale CityJSON bytes, then recovers on a clean download', async ({ page }) => {
  await page.goto('/dev/lidar/buildings/')
  await expect(button(page, 'Download GLB')).toBeVisible({ timeout: 60000 })
  await page.route(/\.city\.jsonl(?:\?.*)?$/, (r) => r.fulfill({ body: '{}' }), { times: 1 })
  await button(page, 'Download GLB').click()
  await expect(page.getByText(/CityJSON checksum does not match/)).toBeVisible()
  expect((await download(page, 'Download GLB')).bytes.toString('ascii', 0, 4)).toBe('glTF')
})

test('streams each local block on demand, without reading a complete File into a buffer', async ({ page }) => {
  const errors = monitor(page)
  const decoders: Response[] = []
  await page.route('https://unpkg.com/**', (route) => route.abort())
  page.on('response', (response) => {
    const url = new URL(response.url())
    if (
      /\/laz-perf[^/]*\.wasm$/.test(url.pathname) &&
      response.headers()['content-type']?.startsWith('application/wasm')
    )
      decoders.push(response)
  })
  await page.addInitScript(() => {
    const full = File.prototype.arrayBuffer
    const slice = File.prototype.slice
    const reads: { file: string; full: boolean }[] = []
    Object.assign(window, { copcReads: reads })
    File.prototype.arrayBuffer = function () {
      if (this.name.endsWith('.copc.laz')) reads.push({ file: this.name, full: true })
      return full.call(this)
    }
    File.prototype.slice = function (...args) {
      if (this.name.endsWith('.copc.laz')) reads.push({ file: this.name, full: false })
      return slice.apply(this, args)
    }
  })
  const reads = () =>
    page.evaluate(() => (window as unknown as Window & { copcReads: { file: string; full: boolean }[] }).copcReads)
  await page.goto('/dev/lidar/data/')
  await page.locator('input[webkitdirectory]').setInputFiles(dir, { timeout: 60000 })
  await expect(page.getByText('2 of 2', { exact: true })).toBeVisible()
  expect(await reads()).toHaveLength(0)
  await button(page, 'Stream selected block').click()
  await expect(page.getByText(/272 loaded points/)).toBeVisible({ timeout: 45000 })
  expect(decoders).toHaveLength(1)
  expect(new URL(decoders[0].url()).origin).toBe(new URL(page.url()).origin)
  const pinnedWasm = await readFile(new URL(import.meta.resolve('laz-perf/lib/web/laz-perf.wasm')))
  expect((await decoders[0].body()).equals(pinnedWasm)).toBe(true)
  expect((await reads()).map((r) => r.file)).not.toContain(east)
  await page.getByLabel('COPC block').click()
  await page.getByRole('option', { name: east }).click()
  await button(page, 'Stream selected block').click()
  await expect(page.getByText(/240 loaded points/)).toBeVisible({ timeout: 45000 })
  const requests = await reads()
  expect(new Set(requests.map((r) => r.file))).toEqual(new Set([west, east]))
  expect(requests.some((r) => r.full)).toBe(false)
  await button(page, 'Close index').click()
  await expect(page.getByText('Stream selected block')).toHaveCount(0)
  expect(errors).toEqual([])
})

/** The point-click handler reads attributes from the renderer, after decompression and upload. */
async function rowStorage(page: Page) {
  return page.evaluate(() => {
    const container = document.querySelector('.maplibregl-map')
    const key = container && Object.keys(container).find((k) => k.startsWith('__reactFiber$'))
    if (!key) return
    type Map = import('maplibre-gl').Map
    type Control = import('maplibre-gl-lidar').LidarControl
    type Hook = { memoizedState?: { current?: Map } | Map; next?: Hook }
    type Fiber = { memoizedState?: Hook; return?: Fiber }
    let fiber = (container as unknown as Record<string, Fiber>)[key]
    for (let d = 0; fiber && d < 200; d++, fiber = fiber.return!)
      for (let h = fiber.memoizedState, n = 0; h && n < 40; h = h.next, n++) {
        const v = h.memoizedState
        const map = v && typeof v === 'object' && 'current' in v ? v.current : (v as Map | undefined)
        const control = map?._controls?.find((c): c is Control => 'getPointCloudData' in c)
        const id = control?.getPointClouds()[0]?.id
        if (id) return control?.getPointCloudData(id)?.extraAttributes?.original_row?.constructor.name
      }
  })
}

test('renders a Rust COPC with a compound WKT2 in the original survey area', async ({ page }) => {
  const errors = monitor(page)
  await page.goto('/dev/lidar/data/')
  await page
    .getByLabel('Import LiDAR or processed layers')
    .setInputFiles(resolve(dir, '../compound-wkt2.copc.laz'), { timeout: 60000 })
  await expect(page.getByText(/512 loaded points/)).toBeVisible({ timeout: 45000 })
  await expect.poll(() => rowStorage(page)).toBe('Uint32Array')
  // The footprint is centred at 512470 E, 5971712.5 N in EPSG:3157, away from the default view.
  await expect(page.getByText(/53\.8937\d° N, 122\.8102\d° W/).first()).toBeVisible({ timeout: 15000 })
  expect(errors).toEqual([])
})

async function serveSurvey(page: Page, block: string, refuse?: 'prefix' | 'hierarchy' | 'node') {
  const ranges: string[] = []
  const bytes = await readFile(resolve(dir, block))
  // The loader's first 64 KiB range spans this tiny file. Metadata reads use smaller ranges.
  // One hierarchy page, one point node. The first COPC VLR gives the root page's offset.
  const root = Number(bytes.readBigUInt64LE(375 + 54 + 40))
  const node = Number(bytes.readBigUInt64LE(root + 16))
  const expectedRanges = {
    prefix: `bytes=0-${bytes.length - 1}`,
    hierarchy: `bytes=${root}-${root + 31}`,
    node: `bytes=${node}-${node + bytes.readInt32LE(root + 24) - 1}`,
  }
  const refusedRange = refuse && expectedRanges[refuse]
  await page.route('https://lidar.example.org/**', async (route) => {
    const request = route.request()
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'range',
      'access-control-expose-headers': 'Content-Range',
    }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (request.url().endsWith('/index.json'))
      return route.fulfill({ path: resolve(dir, 'index.json'), contentType: 'application/json', headers })
    expect(request.url()).toBe('https://lidar.example.org/sample/' + block)
    const range = request.headers().range ?? ''
    ranges.push(range)
    if (!range || range === refusedRange) return route.fulfill({ status: 200, headers, body: 'No range support' })
    expect(range).toMatch(/^bytes=\d+-\d+$/)
    const [start, end] = range.slice(6).split('-').map(Number)
    expect(end).toBeLessThan(bytes.length)
    return route.fulfill({
      status: 206,
      headers: { ...headers, 'content-range': 'bytes ' + start + '-' + end + '/' + bytes.length },
      body: bytes.subarray(start, end + 1),
    })
  })
  await page.goto('/dev/lidar/data/')
  await page.getByLabel('Streaming COPC or EPT URL').fill('https://lidar.example.org/sample/index.json')
  await button(page, 'Connect stream').click()
  return { ranges, refusedRange }
}

test('chooses a block on the map and uses byte ranges throughout an HTTPS stream', async ({ page }) => {
  const errors = monitor(page)
  const { ranges } = await serveSurvey(page, east)
  const selected = page.getByLabel('COPC block')
  await expect(selected).toHaveAttribute('data-value', west, { timeout: 45000 })
  const canvas = page.locator('[aria-label="Imported data map"] .maplibregl-canvas').first()
  const box = (await canvas.boundingBox())!
  // The two adjacent cells fill the fitted map. The eastern one is right of the centre.
  await expect(async () => {
    await canvas.click({ position: { x: box.width * 0.7, y: box.height / 2 } })
    await expect(selected).toHaveAttribute('data-value', east, { timeout: 1000 })
  }).toPass({ timeout: 20000 })
  expect(ranges).toHaveLength(0)
  await button(page, 'Stream selected block').click()
  await expect(page.getByText(/240 loaded points/)).toBeVisible({ timeout: 45000 })
  await expect.poll(() => rowStorage(page)).toBe('Uint32Array')
  expect(ranges[0]).toBe('bytes=0-374')
  expect(ranges.length).toBeGreaterThan(2)
  expect(ranges).not.toContain('')
  expect(errors).toEqual([])
})

for (const stage of ['prefix', 'hierarchy', 'node'] as const) {
  test(`reports a failed COPC ${stage} range without attempting a full download`, async ({ page }) => {
    const errors = monitor(page)
    const { ranges, refusedRange } = await serveSurvey(page, west, stage)
    await button(page, 'Stream selected block').click()
    await expect(page.getByText(/^COPC needs HTTP 206/)).toBeVisible({ timeout: 45000 })
    expect(ranges).toContain(refusedRange)
    expect(ranges).not.toContain('')
    expect(errors).toEqual([])
  })
}

test('requires ranges on a standalone COPC link and reuses the prefix when the server recovers', async ({ page }) => {
  const errors = monitor(page)
  const target = 'https://lidar.example.org/' + west + '?token=example'
  const bytes = await readFile(resolve(dir, west))
  const reads: (string | undefined)[] = []
  let ranges = false
  await page.route('https://lidar.example.org/**', async (route) => {
    const request = route.request()
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'range' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    expect(request.url()).toBe(target)
    reads.push(request.headers().range)
    if (!ranges) return route.fulfill({ status: 200, headers, body: 'No byte ranges' })
    // This small file fits in the prefix. CORS permits the read but hides Content-Range.
    return route.fulfill({
      status: 206,
      headers: { ...headers, 'content-range': 'bytes 0-' + (bytes.length - 1) + '/' + bytes.length },
      body: bytes,
    })
  })
  await page.goto('/dev/lidar/data/')
  await page.getByLabel('Streaming COPC or EPT URL').fill(target, { timeout: 60000 })
  await button(page, 'Connect stream').click()
  await expect(page.getByText(/^COPC needs HTTP 206/)).toBeVisible({ timeout: 45000 })
  expect(reads).toEqual(['bytes=0-65535'])
  ranges = true
  await button(page, 'Connect stream').click()
  await expect(page.getByText(/272 loaded points/)).toBeVisible({ timeout: 45000 })
  await expect(page.getByText('LAS version', { exact: true })).toBeVisible()
  await expect(page.getByText('EPSG:3157', { exact: true })).toBeVisible()
  expect(reads).toEqual(['bytes=0-65535', 'bytes=0-65535'])
  expect(errors).toEqual([])
})

test.describe('regional COPC on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  test('keeps the panel open on failure and reveals the cloud when points arrive', async ({ page }) => {
    const errors = monitor(page)
    await page.goto('/dev/lidar/data/')
    const open = button(page, 'Show panel')
    await open.click({ timeout: 60000 })
    await page.getByLabel('Drag to resize sheet').press('End')
    await page.getByLabel('Streaming COPC or EPT URL').fill('https://lidar.example.org/sample/index.json')
    await page.route('https://lidar.example.org/**', (r) =>
      r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' } }),
    )
    await button(page, 'Connect stream').click()
    await expect(page.getByText(/Cannot open the index/)).toBeVisible()
    await expect(open).toHaveCount(0)
    await page.locator('input[webkitdirectory]').setInputFiles(dir)
    await button(page, 'Stream selected block').click()
    await expect(page.getByText(/272 loaded points/)).toBeInViewport({ timeout: 45000 })
    await expect(open).toBeVisible()
    const styles = button(page, 'GeoLibre · imported LiDAR')
    await styles.click()
    await expect(page.locator('.lidar-control-panel.expanded')).toBeVisible()
    await styles.click()
    await button(page, 'Top view').click()
    await expect(button(page, '3D view')).toBeVisible()
    await open.click()
    await page.getByLabel('Drag to resize sheet').press('End')
    await button(page, 'Fit index').click()
    await expect(open).toBeVisible()
    expect(errors).toEqual([])
  })
})

test('shows unavailable cells and refuses a remote endpoint without byte ranges', async ({ page }) => {
  const errors = monitor(page)
  const index = resolve(dir, 'index.json')
  await page.goto('/dev/lidar/data/')
  await page
    .getByLabel('Import LiDAR or processed layers')
    .setInputFiles([index, resolve(dir, west)], { timeout: 60000 })
  await expect(page.getByText(/Grey cells have no local file/)).toBeVisible()
  await page.getByLabel('COPC block').click()
  await page.getByRole('option', { name: /missing/ }).click()
  await expect(button(page, 'Stream selected block')).toBeDisabled()
  const calls: string[] = []
  await page.route('https://lidar.example.org/**', async (r) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'range' }
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers })
    const name = new URL(r.request().url()).pathname.split('/').pop()!
    calls.push(name)
    if (name === 'index.json') return r.fulfill({ path: index, contentType: 'application/json', headers })
    return r.fulfill({ headers, body: 'Range refused' })
  })
  await page.getByLabel('Streaming COPC or EPT URL').fill('https://lidar.example.org/sample/index.json')
  await button(page, 'Connect stream').click()
  await expect(button(page, 'Stream selected block')).toBeEnabled()
  expect(calls).toEqual(['index.json'])
  await button(page, 'Stream selected block').click()
  await expect(page.getByText(/HTTP 206/)).toBeVisible()
  expect(calls).toEqual(['index.json', west])
  expect(errors).toEqual([])
})

// The desktop Chromium build also exposes the experimental WebMCP DevTools domain.
// Ask it what the browser sees, including after a consent change or a new selection.
async function toolsFor(page: Page) {
  type Answer = { invocationId: string; status: string; output?: unknown }
  const client = await page.context().newCDPSession(page)
  const session = client as unknown as {
    on(event: 'WebMCP.toolsAdded', handler: (event: { tools: { name: string; frameId: string }[] }) => void): void
    on(event: 'WebMCP.toolResponded', handler: (answer: Answer) => void): void
    send(event: 'WebMCP.enable'): Promise<void>
    send(
      event: 'WebMCP.invokeTool',
      params: { frameId: string; toolName: string; input: Record<string, unknown> },
    ): Promise<{ invocationId: string }>
  }
  const tools = new Map<string, string>()
  const answers = new Map<string, Answer>()
  session.on('WebMCP.toolsAdded', ({ tools: added }) => added.forEach((t) => tools.set(t.name, t.frameId)))
  session.on('WebMCP.toolResponded', (answer) => answers.set(answer.invocationId, answer))
  await session.send('WebMCP.enable')
  await expect.poll(() => tools.has('list_map_experiences')).toBe(true)
  return {
    tools,
    async invoke(toolName: string, input: Record<string, unknown> = {}) {
      await expect.poll(() => tools.has(toolName)).toBe(true)
      const { invocationId } = await session.send('WebMCP.invokeTool', {
        frameId: tools.get(toolName)!,
        toolName,
        input,
      })
      await expect.poll(() => answers.has(invocationId)).toBe(true)
      const answer = answers.get(invocationId)!
      expect(answer.status, JSON.stringify(answer)).toBe('Completed')
      return answer.output
    },
    close: () => client.detach(),
  }
}
test('native WebMCP sees the published sample, requires consent for a local index and forgets it on selection', async ({
  page,
}) => {
  test.skip(!process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH, 'Requires a browser with the WebMCP domain.')
  const errors = monitor(page)
  await page.goto('/dev/lidar/buildings/')
  await expect(button(page, 'Download GLB')).toBeVisible({ timeout: 60000 })
  const inspect = 'inspect_lidar_survey',
    plan = 'recommend_lidar_processing'
  const published = await toolsFor(page)
  expect(await published.invoke(inspect)).toMatchObject({
    scope: 'published',
    evidence: { points: 84608005, coverage: { missing: { cells: 5556 } } },
  })
  expect(await published.invoke(plan, { goal: 'buildings' })).toMatchObject({
    goal: 'buildings',
    checks: expect.arrayContaining([expect.stringMatching(/No building class/)]),
  })
  await published.close()
  const source = 'https://synthetic.invalid/private.copc.laz?key=redacted'
  await page.goto('/dev/lidar/data/?copc=' + encodeURIComponent(source))
  await expect(page.getByLabel('Streaming COPC or EPT URL')).toHaveValue(source, { timeout: 60000 })
  await page.locator('input[webkitdirectory]').setInputFiles(dir, { timeout: 60000 })
  const consent = page.getByRole('checkbox', { name: 'Allow WebMCP survey inspection' })
  await expect(consent).not.toBeChecked()
  const local = await toolsFor(page)
  expect(await local.invoke('list_map_experiences', { query: 'LiDAR' })).toMatchObject({
    currentPath: '/dev/lidar/data/',
    experiences: expect.arrayContaining([expect.objectContaining({ id: 'lidar', active: true })]),
  })
  expect(local.tools.has(inspect)).toBe(false)
  expect(local.tools.has(plan)).toBe(false)
  await consent.click()
  const result = await local.invoke(inspect)
  expect(result).toMatchObject({
    scope: 'index',
    region: { blocks: 2, available: 2, writer: 'pdal' },
    evidence: { points: 512 },
  })
  expect(JSON.stringify(result)).not.toMatch(/synthetic|\.laz|\.json|PROJCRS|bounds|filename|https?:/i)
  await local.close()
  await page.getByLabel('COPC block').click()
  await page.getByRole('option', { name: east }).click()
  await expect(consent).not.toBeChecked()
  const next = await toolsFor(page)
  expect(next.tools.has(inspect)).toBe(false)
  expect(next.tools.has(plan)).toBe(false)
  await next.close()
  expect(errors).toEqual([])
})
