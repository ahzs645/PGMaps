#!/usr/bin/env node
/* global process, console, window, document, PerformanceObserver, requestAnimationFrame */
/**
 * Measures a station scrub in the road designer: a press on the profile dragged along the road in
 * `--steps` moves, waiting two frames after each. Reports, per step, the React commits, the
 * components that rendered and their render time (the root's `actualDuration`, so run it against
 * the dev server, whose React build records it), the components where rendering started (each one
 * subscribes to the station or holds state of its own), and the page's long animation frames.
 *
 *   npx vite --port 5199 &   # the dev server (`npm run dev` prepares data first)
 *   node scripts/road-design/measure-station-scrub.mjs --base http://localhost:5199 --steps 60
 *
 * `--chromium <path>` launches that browser, for a machine whose browsers are another Playwright's.
 *
 * Results: `docs/forestry-road-design/station-scrub-2026-12-09.md`.
 */
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : fallback
}
const BASE = option('base', 'http://localhost:5199')
const STEPS = Number(option('steps', '60'))
const CHROMIUM = option('chromium', undefined)

/** A stand-in for React DevTools' hook: React reports every commit to it. */
function installHook() {
  const NAMED = new Set([0, 1, 11, 14, 15]) // function, class, forwardRef, memo, simple memo
  const stats = { on: false, commits: 0, emptyCommits: 0, rendered: 0, renderMs: 0, starts: {} }
  window.__scrub = stats
  const nameOf = (type) => {
    if (!type) return '?'
    if (typeof type === 'function') return type.displayName || type.name || 'anonymous'
    if (type.render) return type.displayName || type.render.displayName || type.render.name || 'forwardRef'
    if (type.type) return type.displayName || nameOf(type.type)
    return '?'
  }
  // A fiber rendered in this commit when it is new or performed work; a subtree whose child list
  // is the previous commit's was not visited at all.
  const walk = (fiber, parentRendered, count) => {
    const previous = fiber.alternate
    let rendered = parentRendered
    if (NAMED.has(fiber.tag)) {
      rendered = previous === null || (fiber.flags & 1) === 1
      if (rendered) {
        count.n++
        if (!parentRendered) stats.starts[nameOf(fiber.type)] = (stats.starts[nameOf(fiber.type)] || 0) + 1
      }
    }
    if (previous && fiber.child === previous.child) return
    for (let child = fiber.child; child; child = child.sibling) walk(child, rendered, count)
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers: new Map(),
    supportsFiber: true,
    inject(renderer) {
      this.renderers.set(this.renderers.size + 1, renderer)
      return this.renderers.size
    },
    onScheduleFiberRoot() {},
    onCommitFiberRoot(_id, root) {
      if (!stats.on) return
      const count = { n: 0 }
      walk(root.current, false, count)
      stats.commits++
      if (count.n === 0) stats.emptyCommits++
      stats.rendered += count.n
      stats.renderMs += root.current.actualDuration || 0
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  }
}

const browser = await chromium.launch(CHROMIUM ? { executablePath: CHROMIUM } : {})
try {
  const page = await browser.newPage({ viewport: { width: 1512, height: 982 }, deviceScaleFactor: 1 })
  await page.addInitScript(installHook)
  // No basemap: its tiles are not what is measured.
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto(`${BASE}/dev/forestry/road-design?example=training&interface=workbench`)
  await page.waitForFunction(
    () => document.querySelector('[data-testid="road-map-ready"]')?.getAttribute('data-ready') === 'true',
    null,
    { timeout: 120_000 },
  )
  await page.waitForFunction(
    () => document.querySelector('[data-testid="road-profile-chart"] path[stroke="#a07845"]')?.getAttribute('d'),
    null,
    { timeout: 120_000 },
  )
  await page.waitForTimeout(3000)
  const chart = page.getByTestId('road-profile-chart')
  await chart.scrollIntoViewIfNeeded()
  const box = await chart.boundingBox()
  const y = box.y + box.height * 0.45
  const from = box.x + box.width * 0.15
  const to = box.x + box.width * 0.85
  await page.mouse.move(from, y)
  await page.mouse.down()
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    window.__frames = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__frames.push(entry.duration)
    }).observe({ type: 'long-animation-frame' })
    window.__scrub.on = true
  })
  for (let step = 1; step <= STEPS; step++) {
    await page.mouse.move(from + ((to - from) * step) / STEPS, y)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
  await page.waitForTimeout(500)
  const result = await page.evaluate(() => {
    const s = window.__scrub
    s.on = false
    return { ...s, frames: window.__frames }
  })
  await page.mouse.up()
  const per = (value) => Math.round((value / STEPS) * 10) / 10
  console.log(
    JSON.stringify(
      {
        steps: STEPS,
        station: await chart.getAttribute('data-station'),
        perStep: {
          commits: per(result.commits),
          commitsWithWork: per(result.commits - result.emptyCommits),
          components: per(result.rendered),
          renderMs: per(result.renderMs),
        },
        longFrames: result.frames.length,
        longFrameMs: Math.round(result.frames.reduce((a, b) => a + b, 0)),
        worstFrameMs: Math.round(Math.max(0, ...result.frames)),
        renderingStartedAt: Object.fromEntries(
          Object.entries(result.starts)
            .sort((a, b) => b[1] - a[1])
            .map(([name, count]) => [name, per(count)]),
        ),
      },
      null,
      2,
    ),
  )
} finally {
  await browser.close()
}
