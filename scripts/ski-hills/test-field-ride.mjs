// Pass an Expo export folder. Simulate only the Expo native message bridge, with the network disabled.
// The HTML, JavaScript, styles, parser, renderer, controls and hill data are the shipped ones.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'
import { tsImport } from 'tsx/esm/api'

const root = resolve(import.meta.dirname, '../..')
const output = resolve(process.argv[2] ?? 'apps/mobile/dist')
const bundle = join(output, 'www.bundle')
const files = readdirSync(bundle)
const script = files.find((f) => f.endsWith('.js') && readFileSync(join(bundle, f), 'utf8').includes('ride-canvas'))
const pageFile = files.find((f) => f.endsWith('.html') && readFileSync(join(bundle, f), 'utf8').includes(script))
assert(script && pageFile, 'Missing exported ski ride')
const pin = JSON.parse(readFileSync(join(root, 'apps/mobile/src/ski/packages.json'), 'utf8'))
const shared = (file) => tsImport(join(root, 'src/pages/dev-ski-hills', file), import.meta.url)
const { skiDestinations } = await shared('skiDestinations.ts')
const { skiHillPlace } = await shared('skiHill.ts')
const { RIDE_DEFAULT_CONDITIONS } = await shared('rideEngines.ts')
const registry = JSON.parse(readFileSync(join(root, 'scripts/ski-hills/hills.json'), 'utf8'))
const hills = Object.values(skiDestinations).map(({ id, ride }) => [id, ride.package])
// Read the bytes from the release export so a missing Metro require or
// an unshipped binary fails even when a developer has the vendor checkout.
const { fileMetadata } = JSON.parse(readFileSync(join(output, 'metadata.json'), 'utf8'))
const shipped = new Map()
for (const [platform, { assets }] of Object.entries(fileMetadata)) {
  if (!['ios', 'android'].includes(platform)) continue
  const elevation = assets.filter((a) => a.ext === 'pmtiles')
  assert.equal(elevation.length, hills.length, platform + ' requires an elevation archive for each hill')
  for (const asset of elevation)
    assert.equal(readFileSync(join(output, asset.path)).subarray(0, 7).toString(), 'PMTiles')
  const files = new Map(
    assets
      .filter((a) => a.ext === 'ski')
      .map((a) => {
        const bytes = readFileSync(join(output, a.path))
        return [createHash('sha256').update(bytes).digest('hex'), bytes]
      }),
  )
  for (const data of Object.values(pin.packages))
    for (const [name, file] of Object.entries(data)) {
      assert(files.has(file.sha256), platform + ' lacks verified ' + name)
      shipped.set(file.sha256, files.get(file.sha256))
    }
}
assert(shipped.size, 'No hill packages in export')
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
try {
  for (const [id, folder] of hills) {
    const hill = JSON.parse(readFileSync(join(root, 'src/pages/dev-ski-hills/data', id + '.json'), 'utf8'))
    // At a shared lift station the readout names the lift. Choose a start clear of it.
    const run = hill.runs.find((r) => r.id === registry[id].sampleRun)
    assert(run?.name, 'Missing test run for ' + id)
    const page = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 390, height: 844 },
      offline: true,
    })
    const seen = [],
      requests = [],
      errors = []
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) requests.push(r.url())
    })
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message.slice(0, 200))
    })
    await page.exposeFunction('readLocal', (name) => {
      const file = pin.packages[folder][name]
      assert(file && file.sha256)
      const bytes = process.argv[3] ? readFileSync(join(process.argv[3], folder, name)) : shipped.get(file.sha256)
      assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256)
      seen.push(name)
      return bytes.toString('base64')
    })
    await page.addInitScript(
      ({ id, run, place, conditions }) => {
        // The native controls can work even when the ride silently falls back to synthesis.
        const decode = AudioContext.prototype.decodeAudioData
        AudioContext.prototype.decodeAudioData = async function (...args) {
          const buffer = await decode.apply(this, args)
          window.decodedSnow = buffer.numberOfChannels === 2 && buffer.duration > 0
          return buffer
        }
        const initialProps = {
          names: ['read', 'report', 'controls', 'display', 'pause', 'picture'],
          props: {
            id,
            run,
            place,
            conditions,
            active: true,
            preferEngine: false,
            nativeThumbs: true,
            insets: { top: 59, right: 0, bottom: 34, left: 0 },
          },
        }
        window.updateGame = (changes) => {
          Object.assign(initialProps.props, changes)
          window.dispatchEvent(
            new CustomEvent('$$dom_event', { detail: { type: '$$props', data: structuredClone(initialProps) } }),
          )
        }
        window.ReactNativeWebView = {
          injectedObjectJson: () => JSON.stringify({ EXPO_DOM_HOST_OS: 'ios', initialProps }),
          async postMessage(message) {
            const { type, data } = JSON.parse(message)
            if (type === '$$register_dom_imperative_handle_props') window.registered = data
            if (type !== '$$native_action') return
            const { actionId, uid, args } = data
            let result
            if (actionId === 'read') result = await window.readLocal(args[0])
            else if (actionId === 'controls') window.controls = args[0]
            else if (actionId === 'pause') window.paused = args[0]
            else if (actionId === 'report') window.lastReport = args
            window.dispatchEvent(
              new CustomEvent('$$dom_event', {
                detail: { type: '$$native_action_result', data: { actionId, uid, result } },
              }),
            )
          },
        }
      },
      { id, run: run.id, place: skiHillPlace(hill), conditions: RIDE_DEFAULT_CONDITIONS },
    )
    // Hold the sun at local midday so the reference views are readable on night runs.
    await page.clock.setFixedTime(new Date('2026-12-17T20:05:00Z'))
    await page.goto(pathToFileURL(join(bundle, pageFile)).href)
    await page.waitForFunction(() => ['ready', 'failed'].includes(window.lastReport?.[0]), null, { timeout: 30000 })
    const report = await page.evaluate(() => window.lastReport)
    assert.equal(report[0], 'ready', report[1])
    assert.deepEqual(seen.sort(), Object.keys(pin.packages[folder]).sort())
    await page.waitForSelector('.ride-root .ride-canvas')
    const name = await page.locator('.hud-run-value').innerText()
    assert.equal(name.toLowerCase(), run.name.toLowerCase())
    assert.deepEqual(await page.evaluate(() => window.registered), ['command', 'startRun'])
    const command = (...args) => page.evaluate((args) => window._domRefProxy.command(...args), args)
    await page.waitForFunction(() => window.controls?.visible)
    for (const selector of [
      '.hud-map-btn',
      '.hud-pause-btn',
      '.hud-respawn-btn',
      '.ride-hud-attribution',
      '.touch-buttons',
      '.ability-btn-wing',
    ]) {
      assert(await page.locator(selector).isHidden(), selector)
    }
    assert(await page.locator('.touch-zone').isVisible())
    await page.evaluate(() => window.updateGame({ active: false }))
    // Simulate rotation with and without a camera cutout. Only the controls use the safe area.
    const canvas = await page.locator('.ride-canvas').elementHandle()
    for (const [width, height, top, right, bottom, left] of [
      [320, 568, 0, 0, 0, 0],
      [568, 320, 0, 0, 0, 0],
      [740, 320, 0, 0, 0, 0],
      [852, 393, 0, 59, 21, 59],
      [402, 874, 62, 0, 34, 0],
      [390, 844, 59, 0, 34, 0],
    ]) {
      const insets = { top, right, bottom, left }
      await page.setViewportSize({ width, height })
      await page.evaluate((insets) => window.updateGame({ insets }), insets)
      await page.waitForFunction(
        ({ top, right, bottom, left }) => {
          const bounds = document.querySelector('.ride-root').getBoundingClientRect()
          return (
            bounds.left === left &&
            bounds.top === top &&
            bounds.right === innerWidth - right &&
            bounds.bottom === innerHeight - bottom
          )
        },
        insets,
        { timeout: 5000 },
      )
      assert.deepEqual(
        await canvas.boundingBox(),
        { x: 0, y: 0, width, height },
        'scene fills the same canvas after rotation',
      )
      const overlap = await page.evaluate(({ top, right, bottom, left }) => {
        const toolbar = { left: left + 10, top: top + 8, right: left + 214, bottom: top + 56 }
        const thumbs = {
          left: innerWidth - right - 160,
          top: innerHeight - bottom - 162,
          right: innerWidth - right - 12,
          bottom: innerHeight - bottom - 14,
        }
        const bounds = (selector) => document.querySelector(selector).getBoundingClientRect()
        const safe = { left, top, right: innerWidth - right, bottom: innerHeight - bottom }
        function checkReadout(extra = []) {
          const panel = bounds('.ride-hud-bottom-left')
          const stats = ['.ride-hud-run', '.hud-timer-value', '.hud-speed-card', ...extra]
          const controls = ['.ride-hud-bottom-left', '.ride-school', '.ride-minimap-card', '.touch-stick']
          for (const [items, area, boxes] of [
            [stats, panel, []],
            [controls, safe, [toolbar, thumbs]],
          ]) {
            for (const selector of items) {
              const rect = bounds(selector)
              if (
                !rect.width ||
                rect.left < area.left ||
                rect.top < area.top ||
                rect.right > area.right ||
                rect.bottom > area.bottom
              )
                return selector + ' outside'
              if (
                boxes.some(
                  (b) => rect.left < b.right && rect.right > b.left && rect.top < b.bottom && rect.bottom > b.top,
                )
              )
                return selector
              boxes.push(rect)
            }
          }
          return null
        }
        const initial = checkReadout()
        if (initial) return initial
        // Exercise a busy timed run without waiting for a trick, a personal best and a long trail.
        const values = {
          '.hud-run-value': 'A very long trail name on the mountain',
          '.hud-speed-value': '108',
          '.hud-timer-value': '12:34.5',
          '.hud-run-time': 'Run 10:15.2  −12.8',
          '.hud-score-value': '123456',
        }
        const original = Object.entries(values).map(([selector, text]) => {
          const element = document.querySelector(selector)
          const previous = element.textContent
          element.textContent = text
          return [element, previous]
        })
        const extra = ['.hud-run-time', '.hud-score-card']
        const hidden = extra.map((selector) => document.querySelector(selector)).filter((item) => item.hidden)
        for (const item of hidden) item.hidden = false
        const busy = checkReadout(extra)
        for (const item of hidden) item.hidden = true
        for (const [element, text] of original) element.textContent = text
        return busy
      }, insets)
      assert.equal(overlap, null, width + 'px collision on ' + overlap)
    }
    await page.waitForTimeout(180)
    const timer = await page.locator('.hud-timer-value').innerText()
    const before = await page.evaluate(() => window.controls)
    await page.keyboard.press('Tab')
    for (const action of ['gear', 'camera', 'wind', 'sound', 'lamp', 'falls']) {
      await command(action)
      const key = action === 'gear' ? 'skis' : action
      await page.waitForFunction(({ key, value }) => window.controls[key] !== value, { key, value: before[key] })
      if (action === 'wind') assert.equal(await page.evaluate(() => window.controls.sound), before.sound)
      await command(action)
    }
    await page.waitForFunction(() => window.decodedSnow)
    assert.equal(await page.locator('.hud-timer-value').innerText(), timer)
    await page.evaluate(() => window.updateGame({ active: true }))
    await page.waitForTimeout(160)
    await command('respawn')
    await command('boost', 'down')
    await page.waitForFunction(() => window.controls.boost < 100)
    await command('boost', 'up')
    await command('respawn')
    await command('jump', 'down')
    await page.waitForFunction(() => window.controls.charge > 15)
    await command('jump', 'cancel')
    await page.waitForFunction(() => window.controls.charge === 0)
    await command('jump', 'down')
    await page.waitForFunction(() => window.controls.charge > 30)
    await command('jump', 'up')
    await page.waitForFunction(() => window.controls.grab)
    await command('grab', 'down')
    await command('grab', 'up')
    await command('wing')
    await page.waitForFunction(() => window.controls.flying)
    await page.waitForTimeout(750)
    await page.screenshot({ path: join(bundle, '..', id + '-offline.png') })
    await command('wing')
    await page.waitForFunction(() => !window.controls.flying)
    await command('pause')
    await page.waitForFunction(() => window.paused)
    assert.equal(await page.evaluate(() => window.controls.visible), false)
    await command('resume')
    await page.waitForFunction(() => window.controls.visible)
    await page.evaluate(() => window.updateGame({ nativeThumbs: false }))
    await page.waitForSelector('.touch-buttons')
    assert(await page.locator('.ability-btn-wing').isVisible())
    assert(await page.locator('.ride-hud-attribution').isHidden())
    await command('map')
    await page.waitForFunction(() => window.lastReport[0] === 'close')
    assert.deepEqual(requests, [])
    assert.deepEqual(errors, [])
    console.log(
      id,
      name,
      seen.length,
      'local files, full-screen canvas, safe controls, offline snow, wind, options, pause, jump, wing, fallback, map return, zero HTTP requests',
    )
    await page.close()
  }
} finally {
  await browser.close()
}
