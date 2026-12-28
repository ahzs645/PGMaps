// Run only on an offline report built by area_report.py from trusted inputs.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'

const [, , report, count] = process.argv
const n = Number(count)
assert(report && Number.isInteger(n) && n > 0, 'Provide a report file and expected tile count')
const url = pathToFileURL(report).href
const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
try {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/*', (route) => {
    if (route.request().url() === url) return route.continue()
    errors.push('Unexpected request for an external resource')
    return route.abort()
  })
  await page.goto(url)
  for (const id of ['lede', 'figs', 'files', 'filesnote', 'runfacts', 'revision', 'speedlede', 'splith']) {
    const el = page.locator('#' + id)
    assert(await el.isVisible(), id)
    const text = await el.innerText()
    assert(text.length && !/NaN|undefined/.test(text), id)
  }
  for (const id of ['by-s', 'by-r', 'by-d']) {
    const button = page.locator('#' + id)
    await button.click()
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
    assert.equal(await page.locator('#mapsvg rect[data-i]').count(), n)
  }
  for (const [group, image] of [
    ['layers', 'aimg'],
    ['tlayers', 'timg'],
  ]) {
    const controls = await page.locator('#' + group + ' button').all()
    assert.equal(controls.length, 4)
    for (const button of controls) {
      await button.click()
      assert.equal(await button.getAttribute('aria-pressed'), 'true')
      assert(
        await page.locator('#' + image).evaluate(async (img) => {
          await img.decode()
          return img.naturalWidth > 0 && img.src.startsWith('data:image/jpeg;base64,')
        }),
      )
    }
  }
  assert.deepEqual(errors, [])
  console.log('Verified offline report, %d tiles, three index modes and eight images', n)
} finally {
  await browser.close()
}
