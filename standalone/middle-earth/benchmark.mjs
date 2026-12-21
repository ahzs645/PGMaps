/* global document, PerformanceObserver, MutationObserver, requestAnimationFrame, WheelEvent, performance, setTimeout */
// Run manually on an idle machine. Give a baseline HTML path as the first argument.
import { chromium } from 'playwright'
import { panZoom } from './panZoom.mjs'
import { readFile } from 'node:fs/promises'
import process from 'node:process'
import console from 'node:console'
import { URL } from 'node:url'

const browser = await chromium.launch({
  executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
  proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1' } : undefined,
  args: process.env.SOFTWARE_RENDERING
    ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-accelerated-2d-canvas']
    : [],
})
const navigate = process.env.PAN_ZOOM === '1'
const local = 'http://127.0.0.1/Middle-earth.html'
const reference = 'https://joshpuckett.me/middle-earth'
async function sample(name, file) {
  const page = await browser.newPage({
    viewport: navigate ? { width: 2093, height: 1323 } : { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
  })
  page.setDefaultTimeout(180000)
  if (file) {
    const body = await readFile(file)
    await page.route('**/*', (r) =>
      r.request().url() === local ? r.fulfill({ body, contentType: 'text/html' }) : r.abort(),
    )
  } else await page.route('**/_vercel/insights/**', (r) => r.abort())
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    const long = []
    new PerformanceObserver((list) =>
      long.push(...list.getEntries().map((e) => ({ start: e.startTime, ms: e.duration }))),
    ).observe({ type: 'longtask' })
    const marks = {}
    new MutationObserver(() => {
      if (!marks.reveal && document.querySelector('[data-phase="reveal"]')) marks.reveal = performance.now()
      if (!marks.ready && document.querySelector('a[data-shown=true], .player')) marks.ready = performance.now()
    }).observe(document, { attributes: true, childList: true, subtree: true })
    globalThis.bench = { long, marks }
  })
  await page.goto(file ? local : reference, { waitUntil: 'domcontentloaded' })
  await page.locator('a[data-shown=true], .player').first().waitFor()
  await page.waitForTimeout(650)
  const result = navigate ? await panZoom(page) : await zoomBursts(page, file)
  if (name === 'current') {
    await page.locator('.sheet[data-terrain="ready"]').waitFor()
    await page.locator('.annotations[data-letters="ready"]').waitFor()
  }
  if (errors.length) throw Error(errors.join(','))
  console.log(JSON.stringify({ name, ...result }, (_, v) => (typeof v === 'number' ? Math.round(100 * v) / 100 : v)))
  await page.close()
}
async function zoomBursts(page, file) {
  const session = await page.context().newCDPSession(page)
  const draws = []
  session.on('Tracing.dataCollected', ({ value }) => {
    for (const e of value) if (e.name === 'DrawFrame') draws.push(e.ts)
  })
  await session.send('Tracing.start', {
    categories: 'disabled-by-default-devtools.timeline.frame',
    transferMode: 'ReportEvents',
  })
  const result = await page.evaluate(async () => {
    const { long, marks } = globalThis.bench
    const frames = [],
      start = performance.now()
    const target = document.elementFromPoint(610, 336)
    const sheet = document.querySelector('.sheet')
    let count = 0,
      done = false,
      peak = 0
    const tick = (t) => {
      frames.push(t)
      peak = Math.max(peak, Number(sheet?.dataset.scale ?? 0))
      if (!done) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    // Rounded wall-clock gaps between the recording's first fifteen wheel
    // events. Pixel deltas and cursor location are fixed test inputs. Reverse
    // the gesture for a second pass to exercise the return to the overview.
    const gaps = [
      [70, 30, 90, 90, 650],
      [60, 80, 30, 160, 560],
      [50, 60, 80, 50, 700],
    ]
    for (const sign of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        for (let i = 0; i < 5; i++) {
          target.dispatchEvent(
            new WheelEvent('wheel', {
              clientX: 610,
              clientY: 336,
              deltaY: 80 * sign,
              bubbles: true,
              cancelable: true,
            }),
          )
          count++
          await new Promise((resolve) => setTimeout(resolve, gaps[k][i]))
        }
      }
    }
    done = true
    const ms = performance.now() - start
    const intervals = frames
      .slice(1)
      .map((t, i) => t - frames[i])
      .sort((a, b) => a - b)
    const stall = long.filter((e) => e.start >= start)
    const scale = sheet ? Number(sheet.dataset.scale) : undefined
    return {
      count,
      peak: sheet ? peak : undefined,
      frames: frames.length,
      elapsed: Math.round(ms),
      median: intervals[Math.floor(intervals.length * 0.5)],
      p95: intervals[Math.floor(intervals.length * 0.95)],
      over50: intervals.filter((n) => n > 50).length,
      longTasks: stall.length,
      blocked: stall.reduce((a, b) => a + b.ms - 50, 0),
      ready: marks.ready,
      revealMs: marks.ready - marks.reveal,
      scale,
    }
  })
  const collected = new Promise((resolve) => session.once('Tracing.tracingComplete', resolve))
  await session.send('Tracing.end')
  await collected
  draws.sort((a, b) => a - b)
  const gaps = draws
    .slice(1)
    .map((t, i) => (t - draws[i]) / 1000)
    .sort((a, b) => a - b)
  if (!gaps.length || result.frames < 3) throw Error('No frame timing data')
  result.drawMedian = gaps[Math.floor(gaps.length * 0.5)]
  result.drawP95 = gaps[Math.floor(gaps.length * 0.95)]
  if (file && (result.peak <= 1 || result.scale >= result.peak))
    throw Error('Wheel gestures failed to zoom in and back out')
  return result
}
try {
  if (process.argv[2]) await sample('baseline', process.argv[2])
  if (!navigate && !process.env.LOCAL_ONLY) await sample('reference')
  await sample('current', new URL('./dist/Middle-earth.html', import.meta.url))
} finally {
  await browser.close()
}
