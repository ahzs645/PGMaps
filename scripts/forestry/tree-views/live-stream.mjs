/* global Buffer, Event, HTMLInputElement, URL, console, document, navigator, performance, process, requestAnimationFrame, setInterval, window */
/**
 * Real Chrome smoke and coverage probe for the bundled workers.
 * PGMAPS_TEST_URL=http://127.0.0.1:42320 node scripts/forestry/tree-views/live-stream.mjs nanite hill
 */
import { nativeDrive } from './native.mjs'
import { roadFixture } from './fixture.mjs'
import { chromium } from 'playwright'
import { expect } from '@playwright/test'
import { poseRendered, caughtUp, checkExposureFrames, transitionScore } from './transition.mjs'
import { decode } from 'fast-png'
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const [engine, terrain] = process.argv.slice(2)
const renderers = {
  pgmaps: 'PGMaps',
  worldgen: 'threejs-worldgen',
  nanite: 'Nanite Forest',
  smartimposter: 'SmartImposter',
}
if (!Object.hasOwn(renderers, engine) || !['hill', 'valley'].includes(terrain)) {
  throw new Error('Choose pgmaps, worldgen, nanite or smartimposter, and hill or valley.')
}
const fixture = process.env.PGMAPS_TREE_FIXTURE === '1'
// Software rasterizers can take seconds per submission. Keep the same sample
// requirements, visual limits and drive duration on both paths.
const slowGPU = fixture && process.env.PGMAPS_TREE_SLOW_GPU === '1'
const frameTimeout = slowGPU ? 480000 : 180000
const startupTimeout = slowGPU ? 1800000 : 900000
const hill = terrain === 'hill'
const folder = process.env.PGMAPS_TREE_PROBE_OUT ?? 'tmp/tree-streaming'
const name = `${engine}-${terrain}`
await mkdir(folder, { recursive: true })
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : { channel: process.env.PGMAPS_CHROME ?? 'chrome' }),
  args: [
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    ...JSON.parse(process.env.PGMAPS_CHROME_ARGS ?? '[]'),
  ],
})
const page = await browser.newPage({
  ...(fixture
    ? { viewport: { width: 1180, height: 800 }, deviceScaleFactor: 0.55 }
    : { viewport: { width: 1560, height: 1000 } }),
  serviceWorkers: 'block',
})
page.setDefaultTimeout(frameTimeout)
if (fixture) await roadFixture(page, hill)
const result = { engine, terrain, fixture, pageErrors: [], requests: {} }
page.on('console', (msg) => {
  // An exhausted WebGPU device can still acknowledge tiles and leave a
  // plausible old frame on screen. Keep the first failure, not the cascade.
  if (/GPU(?:OutOfMemory|Validation|Internal)Error|WebGPU device lost/i.test(msg.text())) {
    if (!result.pageErrors.length) result.pageErrors.push(msg.text().slice(0, 500))
    return
  }
  if (process.env.PGMAPS_TREE_DEBUG && ['warning', 'error'].includes(msg.type()))
    console.log('browser', msg.text().slice(0, 150))
})
page.on('pageerror', (error) => result.pageErrors.push(error.message))
let driving = false
const sceneReads = new Set()
page.on('request', (request) => {
  const url = new URL(request.url())
  if (/maps\.gov\.bc\.ca$/.test(url.hostname) && /\/wfs\/?$/i.test(url.pathname)) sceneReads.add(request)
  if (driving) {
    const host = url.hostname
    if (host) result.requests[host] = (result.requests[host] ?? 0) + 1
  }
})
page.on('requestfinished', (request) => sceneReads.delete(request))
page.on('requestfailed', (request) => sceneReads.delete(request))
await page.addInitScript((id) => {
  const WorkerClass = window.Worker
  const post = WorkerClass.prototype.postMessage
  const workers = new WeakSet()
  let cameraKey
  const probe = {
    lights: [],
    scenes: [],
    ready: [],
    sent: [],
    applied: [],
    stats: [],
    errors: [],
    defer: false,
    pending: [],
  }
  window.treeProbe = probe
  window.addEventListener('webglcontextlost', () => probe.errors.push('Road view lost its WebGL context'), true)
  window.Worker = new Proxy(WorkerClass, {
    construct(Target, args) {
      const worker = Reflect.construct(Target, args)
      if (!String(args[0]).includes(`/engines/${id}/pgmaps-engine`)) return worker
      workers.add(worker)
      worker.addEventListener('error', (event) => probe.errors.push(event.message))
      worker.addEventListener('message', ({ data }) => {
        if (data.type === 'pgmaps-engine-ready')
          probe.ready.push({ time: performance.now(), generation: data.generation })
        if (data.type === 'pgmaps-engine-error') probe.errors.push(data.message)
        if (data.type === 'pgmaps-engine-stats') probe.stats.push({ ...data, time: performance.now() })
        if (data.type === 'pgmaps-tree-tiles-applied') {
          probe.applied.push({ time: performance.now(), generation: data.generation })
          if (data.error) probe.errors.push(data.error)
        }
      })
      return worker
    },
  })
  WorkerClass.prototype.postMessage = function (data, ...args) {
    if (workers.has(this) && data?.type === 'pgmaps-camera' && data.position) {
      const key = JSON.stringify([data.position, data.bearingDegrees, data.pitchDegrees, data.verticalFovDegrees])
      if (key !== cameraKey) {
        probe.poseAt = performance.now()
        cameraKey = key
      }
    }
    if (workers.has(this) && data?.type === 'pgmaps-environment') probe.lights.push(data)
    if (workers.has(this) && data?.type === 'pgmaps-scene' && data.scene) {
      probe.scenes.push({
        time: performance.now(),
        region: data.scene.liveTreeTiles,
        origin: data.scene.origin,
        species: data.scene.trees.species,
      })
    }
    if (workers.has(this) && data?.type === 'pgmaps-tree-tiles') {
      probe.sent.push({
        time: performance.now(),
        generation: data.generation,
        more: data.more,
        added: data.add.map(({ x, y }) => [x, y]),
        removed: data.remove,
        bytes: data.add.reduce((sum, tile) => sum + tile.data.byteLength, 0),
      })
      if (probe.defer) {
        probe.pending.push(() => post.call(this, data, ...args))
        return
      }
    }
    return post.call(this, data, ...args)
  }
}, engine)

const output = page.getByTestId('road-view-engine').locator('canvas')
const screenshot = async (suffix) => {
  const clip = await output.boundingBox()
  if (!clip) throw new Error('Road view canvas is missing')
  return page.screenshot({ clip, path: `${folder}/${name}-${suffix}.png`, timeout: fixture ? 120000 : 30000 })
}
const readProbe = () =>
  page.evaluate(() => {
    const { pending, ...probe } = window.treeProbe
    return { ...probe, pending: pending.length, now: performance.now() }
  })
const state = async () => {
  const current = await readProbe()
  const errors = [...result.pageErrors, ...current.errors]
  if (errors.length) throw new Error(errors.join('\n'))
  return current
}

try {
  const gpuSession = await browser.newBrowserCDPSession()
  const { gpu } = await gpuSession.send('SystemInfo.getInfo')
  await gpuSession.detach()
  result.gpu = { devices: gpu.devices, renderer: gpu.auxAttributes?.glRenderer, webgpu: gpu.featureStatus?.webgpu }
  // The check drives the step sidebar, which the ribbon the page opens in by default keeps hidden.
  await page.goto(
    `${process.env.PGMAPS_TEST_URL ?? 'http://127.0.0.1:42320'}/dev/forestry/visual-quality?interface=guided`,
    { waitUntil: 'domcontentloaded' },
  )
  if (fixture) {
    const adapter = await page.evaluate(async () => {
      const gpu = await navigator.gpu?.requestAdapter()
      return gpu && [gpu.info.vendor, gpu.info.architecture]
    })
    console.log(name, result.gpu.renderer, adapter)
    result.gpu.adapter = adapter
  }
  await page.locator('[data-via-step=identify]').click()
  const sample = page.getByRole('button', { name: hill ? 'Tabor Mountain sample' : /Hwy 16 · Purden Lake/ })
  if (!(await sample.isVisible())) await page.getByText('Start from', { exact: true }).first().click()
  await sample.click()
  await page.getByRole('button', { name: 'Look from the road', exact: true }).click()
  const bar = page.getByRole('region', { name: 'Road view controls' })
  const panel = page.getByTestId('road-view-options')
  const select = async (control, value, keepOpen = false) => {
    if (!(await panel.isVisible())) {
      const expand = bar.getByRole('button', { name: 'Show options', exact: true })
      if (await expand.isVisible()) await expand.dispatchEvent('click')
      await bar.getByRole('button', { name: /^View options/ }).dispatchEvent('click')
      await expect(panel).toBeVisible({ timeout: 60000 })
    }
    await panel
      .getByRole('tab', { name: control === 'Where to look' ? 'General' : 'Trees', exact: true })
      .press('Enter')
    const combo = panel.getByRole('combobox', { name: control, exact: true })
    await combo.press('Enter')
    await page.getByRole('option', { name: value, exact: typeof value === 'string' }).press('Enter')
    await expect(combo).toHaveAttribute('aria-expanded', 'false', { timeout: 120000 })
    if (keepOpen) return
    if (await panel.isVisible()) await bar.getByRole('button', { name: /^View options/ }).dispatchEvent('click')
    await expect(panel).toBeHidden({ timeout: slowGPU ? frameTimeout : 120000 })
  }
  console.log('entered road')
  const helpers = await readFile(new URL('./views.js', import.meta.url), 'utf8')
  await page.evaluate((js) => {
    window.treeMap = new Function(
      js.replaceAll('export ', '') + '; return { findMap, seek, preparing, grab, timeFrames, median }',
    )()
  }, helpers)
  if (process.env.PGMAPS_TREE_DEBUG)
    setInterval(
      () =>
        page
          .evaluate(() => {
            const map = window.treeMap?.findMap()
            return [
              document.querySelector('[data-testid="visuals-road-view"]')?.innerText?.slice(0, 300),
              !!map,
              map?.loaded(),
              !!map?.getTerrain(),
              map?.getLayer('forestry-trees')?.implementation?.treeCount,
              [
                window.treeProbe?.stats?.at(-1)?.drawn,
                window.treeProbe?.stats?.at(-1)?.frameMs,
                window.treeProbe?.stats?.at(-1)?.queue?.completionLatencyMs,
              ],
              window.treeProbe?.sent?.length,
              window.treeProbe?.applied?.length,
              window.treeProbe?.errors,
            ]
          })
          .then((x) => console.log('debug', x))
          .catch(() => {}),
      8000,
    ).unref()
  const start = hill ? 1050 : 5000
  await expect(bar).toBeVisible({ timeout: 120000 })
  expect(await page.evaluate((m) => window.treeMap.seek(m), start)).toBe(true)
  await select('Where to look', hill ? /^Face Block A/ : /^Face /)
  console.log('pose ready')
  if (engine === 'pgmaps') {
    result.poses = await nativeDrive(page, start, folder + '/' + name)
  } else if (process.env.PGMAPS_TEST_MATERIALS === '1') {
    // Check the live controls at the worker boundary. The Tree Lab landscape
    // probe separately verifies pixels after a completed render.
    await select('Renderer', renderers[engine], true)
    await page.waitForFunction(() => window.treeProbe.lights.length > 0, undefined, {
      timeout: fixture ? startupTimeout : 120000,
    })
    console.log(name, 'environment received')
    const last = () => page.evaluate(() => window.treeProbe.lights.at(-1))
    const original = await last()
    const neutral = { canopyEV: 0, groundEV: 0, floor: null }
    expect(original.forestLight).toEqual(neutral)
    const floor = { litter: 0x67523a, moss: 0x49582e, cut: 0x835f3d }
    const check = async (control, value, light) => {
      console.log(name, control, value)
      await select(control, value, true)
      await expect.poll(last, { timeout: 60000 }).toMatchObject({
        forestLight: light,
        visibilityKm: original.visibilityKm,
        look: original.look,
        ground: original.ground,
      })
    }
    await check('Forest floor', 'BC forest', { ...neutral, floor })
    await check('Canopy light', '+1 EV', { canopyEV: 1, groundEV: 0, floor })
    await check('Ground light', '-0.5 EV', { canopyEV: 1, groundEV: -0.5, floor })
    await check('Canopy light', '0 EV', { ...neutral, groundEV: -0.5, floor })
    await check('Ground light', '0 EV', { ...neutral, floor })
    await check('Forest floor', 'Renderer default', neutral)
    result.materials = await readProbe()
    expect(result.materials.errors).toEqual([])
    console.log(name, 'forest material messages and reset passed')
  } else {
    await select('Renderer', renderers[engine])
    console.log(`${name} engine selected`)
    await page.waitForFunction(
      () => {
        const phase = document.querySelector('[data-testid=road-view-engine]')?.getAttribute('data-engine-phase')
        return phase === 'ready' || phase === 'error'
      },
      undefined,
      { timeout: fixture ? startupTimeout : 120000 },
    )
    await state()
    await expect(page.getByTestId('road-view-engine')).toHaveAttribute('data-engine-phase', 'ready')
    await expect
      .poll(
        async () => {
          const current = await state()
          const frame = current.stats.at(-1)
          const visible = current.stats.filter((s) => s.treeTiles?.count > 0 && s.drawn > 0)
          return (frame?.treeTiles?.count ?? 0) > 8 && (frame?.drawn ?? 0) > 0 && visible.length >= 3
        },
        { timeout: fixture ? 600000 : 90000 },
      )
      .toBe(true)
    await expect
      .poll(
        async () => {
          const p = await state()
          const generation = p.scenes.at(-1)?.region?.generation
          return sceneReads.size === 0 && caughtUp(p, generation, 0)
        },
        { timeout: fixture ? 600000 : 90000 },
      )
      .toBe(true)
    console.log(`${name} initial tiles ready`)
    await expect(page.getByTestId('road-view-engine')).toHaveAttribute('data-engine', engine)
    const camera = () =>
      page.evaluate(() => {
        const map = window.treeMap.findMap()
        return {
          terrain: !!map?.getTerrain(),
          pitch: map?.getPitch(),
          bearing: map?.getBearing(),
          distance: Number(
            document.querySelector('[data-testid=visuals-road-view] input[aria-label="Route position"]')?.value,
          ),
        }
      })
    result.start = await camera()
    expect(result.start.terrain).toBe(true)
    expect(result.start.distance).toBe(start)
    expect(result.start.pitch, 'expected the camera to face the stand').toBeGreaterThan(70)
    // Measure the rendered stand without the overlaid controls, status or attribution.
    const hideControls = () =>
      page.addStyleTag({
        content: `
    [data-testid="visuals-road-view"] * {visibility:hidden!important}
    [data-testid="visuals-road-view"] [data-testid="road-view-engine"] canvas {visibility:visible!important}`,
      })
    const mask = await hideControls()
    const warm = (await state()).stats.filter((s) => s.treeTiles?.count > 0 && s.drawn > 0)
    const timings = warm
      .map((s) => s.frameMs ?? s.queue?.completionLatencyMs)
      .filter((t) => t > 0 && Number.isFinite(t))
      .sort((a, b) => a - b)
    expect(timings.length, 'too few frame or GPU completion timings before recording').toBeGreaterThanOrEqual(3)
    result.performance = {
      metric: engine === 'smartimposter' ? 'frameMs' : 'completionLatencyMs',
      medianMs: timings[Math.floor(timings.length / 2)],
      samples: timings.length,
    }
    console.log(name, result.performance)
    await screenshot('start')
    const startImage = decode(await readFile(`${folder}/${name}-start.png`))
    const rgbRange = (channel) => {
      let lo = 255,
        hi = 0
      for (let i = channel; i < startImage.data.length; i += startImage.channels) {
        lo = Math.min(lo, startImage.data[i])
        hi = Math.max(hi, startImage.data[i])
      }
      return hi - lo
    }
    expect(
      [0, 1, 2].some((channel) => rgbRange(channel) > 30),
      'empty start frame',
    ).toBe(true)
    const before = await state()
    result.before = before

    const area = await output.boundingBox()
    const viewport = page.viewportSize()
    const cdp = await page.context().newCDPSession(page)
    const frames = []
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      frames.push({ data, time: metadata.timestamp })
      void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    })
    await cdp.send('Page.startScreencast', { format: 'png', maxWidth: 560, maxHeight: 420, everyNthFrame: 1 })
    await page.evaluate(() => {
      window.treeProbe.defer = true
    })
    driving = true
    // At 60 km/h a kilometre takes a minute. Let slower devices sample
    // that whole interval without reducing the frame or coverage checks.
    const elapsed = Number(process.env.PGMAPS_TREE_DRIVE_MS ?? (fixture ? 16000 : 8000))
    if (!Number.isFinite(elapsed) || elapsed <= 0) throw new Error('Invalid PGMAPS_TREE_DRIVE_MS')
    const trace = await page.evaluate(
      async ({ start, elapsed }) => {
        const range = document.querySelector('[data-testid=visuals-road-view] input[aria-label="Route position"]')
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
        const begin = performance.now()
        let previous = start
        const steps = []
        await new Promise((resolve) => {
          const tick = (now) => {
            const progress = Math.min(1, Math.max(0, (now - begin) / elapsed))
            const next = start + Math.round(progress * 20) * 50
            if (next !== previous) {
              setValue.call(range, String(next))
              range.dispatchEvent(new Event('input', { bubbles: true }))
              range.dispatchEvent(new Event('change', { bubbles: true }))
              previous = next
              steps.push({ m: next, t: now })
            }
            if (progress < 1) requestAnimationFrame(tick)
            else resolve()
          }
          requestAnimationFrame(tick)
        })
        return { steps, elapsed, final: Number(range.value) }
      },
      { start, elapsed },
    )
    const movementFrames = frames.length
    const waitForPose = async (since, startIndex) => {
      // A worker may accept the camera or acknowledge the last tile several
      // GPU frames before the compositor shows it. Wait for fresh samples
      // on both sides of the swap, even on a software adapter.
      await expect
        .poll(
          async () => {
            const probe = await state()
            return frames.length >= startIndex + 3 && (engine === 'smartimposter' || poseRendered(probe, since))
          },
          { timeout: fixture ? frameTimeout : 30000 },
        )
        .toBe(true)
    }
    // Hold the final pose past motion LOD changes before releasing detail.
    // A static view produces no screencast frames. A two-pixel heartbeat
    // lets the compositor sample the held pose even for demand-driven engines.
    await page.evaluate(() => {
      const dot = document.body.appendChild(document.createElement('div'))
      dot.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;z-index:2147483647;pointer-events:none'
      let bright = false
      setInterval(() => {
        bright = !bright
        dot.style.background = bright ? '#222' : '#ddd'
      }, 80)
    })
    await page.waitForFunction(() => window.treeProbe.pending.length > 0, undefined, { timeout: 15000 })
    await waitForPose((await state()).now, movementFrames)
    const slow = process.env.PGMAPS_TREE_SLOW_TILES === '1'
    if (slow) {
      await expect(page.getByTestId('visuals-road-view')).toContainText('Still preparing tree details', {
        timeout: 60000,
      })
    }
    await page.waitForTimeout(900)
    const pending = await state()
    const generation = pending.scenes.at(-1).region.generation
    expect(generation).toBeDefined()
    const prior = pending.applied.filter((a) => a.generation === generation).length
    const release = await page.evaluate(() => {
      const probe = window.treeProbe
      const time = (performance.timeOrigin + performance.now()) / 1000
      probe.defer = false
      for (const send of probe.pending.splice(0)) send()
      return time
    })
    await expect
      .poll(async () => caughtUp(await state(), generation, prior), { timeout: fixture ? 600000 : 60000 })
      .toBe(true)
    await waitForPose((await state()).now, frames.length)
    await page.waitForTimeout(2500)
    const end = await state()
    driving = false
    // A clipped Page.captureScreenshot during a screencast can insert a
    // differently sized frame. Only take the clip after the recording ends.
    await cdp.send('Page.stopScreencast')
    await cdp.detach()
    result.settled = await camera()
    expect(result.settled.distance).toBe(start + 1000)
    expect(result.settled.pitch, 'settled camera lost the stand').toBeGreaterThan(70)
    const settledFrame = await screenshot('settled')
    await mask.evaluate((style) => style.remove())
    const first = frames.findIndex((f) => f.time >= release)
    result.release = { generation, release, first, recorded: frames.length }
    expect(first, 'missing pre-release baseline or no tile release recorded').toBeGreaterThan(0)
    await writeFile(`${folder}/${name}-pending.png`, Buffer.from(frames[first - 1].data, 'base64'))
    expect(frames.length - first, 'insufficient samples across tile swap').toBeGreaterThan(1)
    const rect = {
      x: area.x / viewport.width,
      y: area.y / viewport.height,
      width: area.width / viewport.width,
      height: area.height / viewport.height,
    }
    const read = (i) => decode(Buffer.from(frames[i].data, 'base64'))
    const baseline = read(first - 1),
      settled = read(frames.length - 1)
    result.release.dimensions = [
      ...new Set(
        frames.map((_, i) => {
          const f = read(i)
          return [f.width, f.height, f.channels].join('x')
        }),
      ),
    ]
    const transition = frames.slice(first).map(({ time }, j) => ({
      frame: j + first,
      ms: (time - release) * 1000,
      ...transitionScore(baseline, read(j + first), settled, rect),
    }))
    const worst = transition.reduce((p, n) => (p.cellShare >= n.cellShare ? p : n))
    Object.assign(result.release, {
      transition,
      worst,
      maxFrameGapMs: Math.max(...transition.map((s, i) => s.ms - (transition[i - 1]?.ms ?? 0))),
    })
    for (const [tag, i] of Object.entries({ fallback: first - 1, first, worst: worst.frame, last: frames.length - 1 }))
      await writeFile(`${folder}/${name}-swap-${tag}.png`, Buffer.from(frames[i].data, 'base64'))
    const samples = frames.map(({ data, time }) => {
      const png = decode(Buffer.from(data, 'base64'))
      const { width, height, channels } = png
      let low = 255,
        high = 0
      for (let y = 1; y < 10; y++)
        for (let x = 1; x < 10; x++) {
          const col = Math.floor(((area.x + (x * area.width) / 10) * width) / viewport.width)
          const row = Math.floor(((area.y + (y * area.height) / 10) * height) / viewport.height)
          const index = (row * width + col) * channels
          const light = (png.data[index] + png.data[index + 1] + png.data[index + 2]) / 3
          low = Math.min(low, light)
          high = Math.max(high, light)
        }
      return { time, contrast: high - low }
    })
    Object.assign(result, { before, pending, end, trace, samples })
    expect(trace.final).toBe(start + 1000)
    expect(pending.pending).toBeGreaterThan(0)
    expect(end.scenes).toHaveLength(before.scenes.length)
    expect(end.ready).toEqual(before.ready)
    expect(end.errors).toEqual([])
    expect(caughtUp(end, generation, prior)).toBe(true)
    if (slow) {
      // Acknowledging the held message alone is insufficient. The bridge
      // must commit it and send another batch for the new camera position.
      expect(end.applied.filter((a) => a.generation === generation).length).toBeGreaterThan(prior + 1)
      await expect(page.getByTestId('visuals-road-view')).not.toContainText('Still preparing tree details')
      result.resumedAfterWarning = true
    }
    const times = samples
      .slice(0, movementFrames)
      .map(({ time }) => time)
      .sort((a, b) => a - b)
    const firstFrame = times[0],
      frameSpan = times.at(-1) - firstFrame
    expect(frameSpan).toBeGreaterThan(6)
    for (const section of [0, 1, 2]) {
      expect(
        times.filter((time) => Math.min(2, Math.floor((3 * (time - firstFrame)) / frameSpan)) === section).length,
      ).toBeGreaterThan(1)
    }
    const blank = samples.findIndex(({ contrast }) => !(contrast > 15))
    if (blank >= 0) await writeFile(`${folder}/${name}-blank.png`, Buffer.from(frames[blank].data, 'base64'))
    expect(blank).toBe(-1)
    // Large flashes fail immediately. Local crops remain available for review.
    expect(Math.max(...transition.map((s) => s.flashShare)), 'tile swap flash').toBeLessThan(
      Number(process.env.PGMAPS_FLASH_LIMIT ?? 0.1),
    )
    if (process.env.PGMAPS_TEST_EXPOSURE === '1') {
      const original = end.stats.at(-1).sun
      const stops = { worldgen: -0.1, nanite: 0.5, smartimposter: -0.5 }[engine]
      const images = { settled: decode(settledFrame) }
      const measureExposure = async (option, ev, tag) => {
        // Worldgen reports two decimal places. Both the starting and the resulting values are rounded.
        const factor = 2 ** ev
        const tolerance = (engine === 'worldgen' ? 0.005 : 0.0005) * (1 + factor) + 1e-6
        const expected = original.exposure * factor
        const first = (await state()).stats.length
        await select('Engine exposure', option)
        // A worker can report the new exposure while the old image is still in the GPU queue.
        await expect
          .poll(
            async () => {
              const readings = (await state()).stats
                .slice(first)
                .filter((s) => Math.abs(s.sun?.exposure - expected) <= tolerance)
              if (engine === 'smartimposter') return readings.length >= 3
              return readings.at(-1)?.queue?.completed - readings[0]?.queue?.completed >= 3
            },
            { timeout: fixture ? frameTimeout : 30000 },
          )
          .toBe(true)
        const current = await state()
        const sun = current.stats.at(-1).sun
        expect(current.lights.at(-1)).toEqual({ ...end.lights.at(-1), exposureStops: ev })
        expect(Math.abs(sun.exposure - expected)).toBeLessThanOrEqual(tolerance)
        expect(sun.drawnElevation).toBe(original.drawnElevation)
        expect(sun.drawnAzimuth).toBe(original.drawnAzimuth)
        expect(current.scenes).toEqual(end.scenes)
        expect(current.sent).toEqual(end.sent)
        expect(await camera()).toEqual(result.settled)
        const hidden = await hideControls()
        try {
          images[tag] = decode(await screenshot(tag))
        } finally {
          await hidden.evaluate((style) => style.remove())
        }
        return sun
      }
      result.exposure = {
        original,
        lab: await measureExposure(/^Tree Lab/, stops, 'tree-lab'),
        adjusted: await measureExposure('+1 stop', 1, 'plus-one-stop'),
        restored: await measureExposure('0 stops', 0, 'neutral'),
      }
      result.frameLuma = checkExposureFrames(
        {
          settled: images.settled,
          lab: images['tree-lab'],
          adjusted: images['plus-one-stop'],
          restored: images.neutral,
        },
        stops,
      )
    }
    console.log(
      `${name} ${samples.length} composited frames, ${end.sent.length} tile messages, ${end.scenes.length} scene builds`,
    )
  }
  expect(result.pageErrors).toEqual([])
} catch (error) {
  result.error = error instanceof Error ? error.stack : String(error)
  await page.screenshot({ path: `${folder}/${name}-failure.png`, timeout: 10000 }).catch(() => {})
  result.lastState = await readProbe().catch(() => null)
  throw error
} finally {
  await writeFile(`${folder}/${name}-trace.json`, JSON.stringify(result, null, 2))
  await browser.close()
}
