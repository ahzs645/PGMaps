import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
const html = await readFile(new URL('../dist/index.html', import.meta.url))
const host = createServer((req, res) => res.writeHead(200, { 'Content-Type': 'text/html' }).end(html))
await new Promise((resolve) => host.listen(0, '127.0.0.1', resolve))
const url = process.env.ATLAS_URL || 'http://127.0.0.1:' + host.address().port + '/'
const runs = Number(process.env.ATLAS_RUNS || 1)
assert.ok(Number.isInteger(runs) && runs >= 1, 'ATLAS_RUNS must be a positive integer')
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium', headless: true })
const issues = []
console.log({ version: browser.version(), bytes: html.length, gzip: gzipSync(html).length })
const button = (p, name) => p.getByRole('button', { name, exact: true })
const synced = async (p) => {
  const positions = await p.getByTestId('laser').evaluateAll((els) => els.map((n) => n.style.transform))
  assert.ok(positions.length > 0 && positions[0].includes('translate'))
  assert.equal(new Set(positions).size, 1)
  return positions[0]
}
async function open(width, height, hasTouch = false) {
  const p = await browser.newPage({ viewport: { width, height }, hasTouch, deviceScaleFactor: hasTouch ? 2 : 1 })
  p.setDefaultTimeout(30000)
  p.on('pageerror', (e) => issues.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') issues.push(m.text().slice(0, 130))
  })
  await p.addInitScript(() => {
    window.paints = 0
    document.addEventListener(
      'pointerdown',
      (e) => {
        window.touchId = e.pointerId
      },
      true,
    )
    const fill = CanvasRenderingContext2D.prototype.putImageData
    CanvasRenderingContext2D.prototype.putImageData = function (...args) {
      if (this.canvas.hasAttribute('data-map')) window.paints++
      return fill.apply(this, args)
    }
  })
  await p.goto(url)
  await p.locator('canvas[data-map]').first().waitFor()
  await p.evaluate(() => document.fonts.ready)
  await p.waitForTimeout(240)
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  const box = await p.getByTestId('atlas').boundingBox()
  assert.ok(box.y + box.height <= height + 1)
  await synced(p)
  return p
}
async function bench(p, type) {
  const result = await p.evaluate(async (type) => {
    const el = document.querySelector('[role=application]')
    const r = el.getBoundingClientRect()
    const initial = window.paints
    const laser = document.querySelector('[data-testid=laser]')
    const positions = new Set()
    const fire = (i, kind = 'pointermove') => {
      el.dispatchEvent(
        new PointerEvent(kind, {
          pointerId: window.touchId || 1,
          bubbles: true,
          pointerType: type === 'touch' ? 'touch' : 'mouse',
          clientX: r.x + r.width * (0.48 + Math.sin(i / 12) * 0.31),
          clientY: r.y + r.height * (0.5 + Math.sin(i / 8) * 0.26),
        }),
      )
    }
    const frames = []
    // Touch events use the ID of a real emulated contact to retain pointer capture.
    const start = performance.now()
    await new Promise((resolve) => {
      function frame(t) {
        frames.push(t)
        positions.add(laser.style.transform)
        if (t - start >= 2500) return resolve()
        fire(frames.length)
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
    const dt = frames
      .slice(1)
      .map((t, i) => t - frames[i])
      .sort((a, b) => a - b)
    return {
      fps: +((1000 * dt.length) / (frames.at(-1) - frames[0])).toFixed(1),
      p95ms: +dt[Math.floor(dt.length * 0.95)].toFixed(1),
      samples: dt.length,
      positions: positions.size,
      fills: window.paints - initial,
    }
  }, type)
  console.log(type, result)
  assert.ok(result.positions > 10)
  assert.equal(result.fills, 0)
  await synced(p)
}
async function pan(p) {
  const r = await p.getByTestId('card-0').boundingBox()
  const x = r.x + r.width * 0.3,
    y = r.y + r.height * 0.65
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.evaluate(() => {
    window.times = []
    const frame = (t) => {
      window.times.push(t)
      window.frameId = requestAnimationFrame(frame)
    }
    window.frameId = requestAnimationFrame(frame)
  })
  await p.mouse.move(x + r.width * 0.55, y - 20, { steps: 70 })
  await p.mouse.move(x, y, { steps: 70 })
  await p.mouse.up()
  const times = await p.evaluate(() => {
    cancelAnimationFrame(window.frameId)
    return window.times
  })
  const dt = times
    .slice(1)
    .map((v, i) => v - times[i])
    .sort((a, b) => a - b)
  console.log('pan', {
    fps: +((1000 * dt.length) / (times.at(-1) - times[0])).toFixed(1),
    p95ms: +dt[Math.floor(0.95 * dt.length)].toFixed(1),
    maxMs: +dt.at(-1).toFixed(1),
    samples: dt.length,
  })
  await p.waitForTimeout(300)
  await synced(p)
}
async function choose(p, touch = false) {
  const click = (locator) => (touch ? locator.tap() : locator.click())
  const chooseButton = p.getByTestId('datasets'),
    apply = p.getByTestId('apply')
  const dataset = (id) => p.getByTestId('dataset-' + id)
  await click(chooseButton)
  await dataset('income').waitFor()
  assert.equal(await dataset('population').isDisabled(), true)
  await click(dataset('income'))
  await click(dataset('population'))
  assert.equal(await dataset('income').isDisabled(), true)
  await click(button(p, 'Cancel selection'))
  assert.equal(await p.getByTestId('card-0').count(), 1)
  await click(chooseButton)
  await click(button(p, 'Clear selection'))
  assert.equal(await apply.isDisabled(), true)
  const search = p.getByRole('textbox', { name: 'Search datasets' })
  await search.fill('does-not-exist')
  await p.getByText('No matches. Try a different search.').waitFor()
  await search.fill('Population')
  await click(dataset('population'))
  await click(button(p, 'Clear search'))
  const topic = (name) => button(p, name).or(p.getByRole('tab', { name, exact: true }))
  await click(topic('Filter Education'))
  assert.equal(await dataset('age').count(), 0)
  await click(dataset('degree'))
  await click(topic('Filter Selected'))
  assert.equal(await p.locator('[data-testid^="dataset-"]').count(), 2)
  await click(apply)
  await p.getByTestId('card-16').waitFor()
  assert.equal(await p.getByTestId('laser').count(), 2)
  await synced(p)
  assert.equal(new URL(p.url()).searchParams.get('datasets'), 'population,degree')
  await p.reload()
  await p.getByTestId('card-16').waitFor()
  assert.equal(await p.getByTestId('laser').count(), 2)
  assert.match(await p.getByTestId('card-16').innerText(), /503/)
  await click(chooseButton)
  await click(button(p, 'Restore default maps'))
  await click(apply)
  await p.getByTestId('card-0').waitFor()
  assert.equal(new URL(p.url()).searchParams.get('datasets'), null)
}
try {
  const p = await open(1440, 900)
  assert.equal(await p.getByTestId('laser').count(), 16)
  assert.match(await p.getByTestId('card-0').innerText(), /65,000/)
  const old = await synced(p)
  const r = await p.getByTestId('card-11').boundingBox()
  await p.mouse.move(r.x + r.width * 0.8, r.y + r.height * 0.46)
  await p.waitForTimeout(100)
  const next = await synced(p)
  assert.notEqual(next, old)
  assert.doesNotMatch(await p.getByTestId('card-0').innerText(), /65,000/)
  await p.mouse.down()
  await p.mouse.up()
  await button(p, 'Unpin selection').waitFor()
  await p.mouse.move(r.x + 45, r.y + 20)
  await p.waitForTimeout(80)
  assert.equal(next, await synced(p))
  await button(p, 'Unpin selection').click()
  await p.mouse.move(r.x + 125, r.y + 60)
  await p.mouse.wheel(0, -130)
  await p.waitForTimeout(300)
  assert.ok(await p.getByText('126%', { exact: true }).isVisible())
  await button(p, 'Reset view').click()
  await p.waitForTimeout(270)
  await button(p, 'Expand Average age').click()
  await button(p, 'Return to grid').waitFor()
  assert.equal(await p.getByTestId('laser').count(), 1)
  await button(p, 'Next maps').click()
  await p.getByText('CA21 6', { exact: false }).waitFor()
  await button(p, 'Return to grid').click()
  await button(p, 'Change grid').click()
  await button(p, '2 by 2').click()
  await p.waitForTimeout(180)
  assert.equal(await p.getByTestId('laser').count(), 4)
  await button(p, 'Next maps').click()
  await p.getByTestId('card-4').waitFor()
  await button(p, 'Previous maps').click()
  await button(p, 'Change grid').click()
  await button(p, '4 by 4').click()
  await button(p, 'Go to a place').click()
  await button(p, 'Downtown').click()
  await p.waitForTimeout(300)
  assert.match(await p.getByTestId('location').innerText(), /59530059/)
  await button(p, 'How to use and data sources').click()
  await p.getByText('About the estimates').waitFor()
  await button(p, 'Close').click()
  await button(p, 'Reset view').click()
  await p.waitForTimeout(350)
  await p.getByRole('application').first().focus()
  const before = await synced(p)
  await p.keyboard.press('ArrowRight')
  await p.waitForTimeout(80)
  assert.notEqual(await synced(p), before)
  await p.keyboard.press('Enter')
  await button(p, 'Unpin selection').waitFor()
  await p.keyboard.press('Escape')
  await button(p, 'Unpin selection').waitFor({ state: 'detached' })
  for (let run = 0; run < runs; run++) {
    await bench(p, 'hover')
    await pan(p)
  }
  await choose(p)
  await p.close()
  const m = await open(390, 844, true)
  assert.equal(await m.getByTestId('laser').count(), 4)
  const first = await synced(m)
  const rect = await m.getByTestId('card-0').boundingBox()
  await m.touchscreen.tap(rect.x + 40, rect.y + 120)
  await m.waitForTimeout(120)
  const second = await synced(m)
  assert.notEqual(first, second)
  for (let i = 1; i <= 3; i++) {
    await button(m, 'Next maps').tap()
    await m.getByTestId('card-' + 4 * i).waitFor()
    assert.equal(await synced(m), second)
  }
  await button(m, 'Next maps').tap()
  const client = await m.context().newCDPSession(m)
  const touches = (type, pts) =>
    client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: pts.map(([x, y], id) => ({ x: rect.x + x, y: rect.y + y, id })),
    })
  await touches('touchStart', [
    [70, 150],
    [100, 150],
  ])
  for (let i = 1; i <= 8; i++)
    await touches('touchMove', [
      [70 - i * 3, 150],
      [100 + i * 3, 150],
    ])
  await touches('touchEnd', [])
  await m.waitForTimeout(300)
  assert.match(await m.locator('body').innerText(), /2[0-9][0-9]%/)
  await button(m, 'Reset view').tap()
  await m.waitForTimeout(400)
  for (let run = 0; run < runs; run++) {
    await touches('touchStart', [[84, 160]])
    await bench(m, 'touch')
    await touches('touchEnd', [])
  }
  await choose(m, true)
  await m.close()
  for (const [width, height] of [
    [320, 568],
    [844, 390],
    [768, 1024],
    [1024, 640],
    [1280, 720],
    [1920, 1080],
  ]) {
    const v = await open(width, height, width < 900)
    const boxes = await v
      .getByTestId('atlas')
      .locator('button, [role=button]')
      .evaluateAll((els) =>
        els.map((el) => {
          const { left, right, top, bottom } = el.getBoundingClientRect()
          return { left, right, top, bottom, label: el.ariaLabel }
        }),
      )
    assert.deepEqual(
      boxes.filter((b) => b.left < -0.1 || b.right > width + 0.1 || b.top < 0 || b.bottom > height + 0.1),
      [],
      width + 'x' + height,
    )
    await v.close()
  }
  assert.deepEqual(issues, [])
  console.log('All browser checks passed')
} finally {
  if (issues.length) console.error(issues)
  await browser.close()
  host.close()
}
