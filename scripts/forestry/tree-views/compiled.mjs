/* global URL, process, console, performance, crypto */
// Verify the browser's offline and incremental paths against the same build.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const root = process.env.PGMAPS_TEST_URL ?? 'http://127.0.0.1:5173'
const manifest = JSON.parse(await readFile('src/pages/dev-forestry/treeCards.generated/index.json', 'utf8'))
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : { channel: process.env.PGMAPS_CHROME ?? 'chrome' }),
})
try {
  for (const fallback of [false, true]) {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    let count = 0
    await page.route('**/treeCards.generated/*.bin*', async (route) => {
      if (route.request().resourceType() !== 'fetch') return route.continue()
      count++
      assert.ok(new URL(route.request().url()).pathname.endsWith('/' + manifest.file))
      if (fallback) await route.fulfill({ body: 'corrupt' })
      else await route.continue()
    })
    await page.goto(new URL('/@vite/client', root).href, { timeout: 180000 })
    const result = await page.evaluate(async () => {
      const { loadTreeCards } = await import('/src/pages/dev-forestry/compiledTreeCards.ts')
      const t = performance.now()
      const [a, b] = await Promise.all([loadTreeCards(), loadTreeCards()])
      const ms = performance.now() - t
      const bytes = new Uint8Array(a.image.data.length * 2)
      bytes.set(a.image.data)
      bytes.set(a.surface.data, a.image.data.length)
      const hash = await crypto.subtle.digest('SHA-256', bytes)
      return {
        ms,
        shared: a === b,
        sha256: Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join(''),
      }
    })
    console.log({ fallback, count, ...result })
    assert.equal(count, 1)
    assert.ok(result.shared)
    assert.equal(result.sha256, manifest.rawSha256)
    await page.close()
  }
} finally {
  await browser.close()
}
