/** Run against an already running local Vite server. Never starts a build or writes screenshots. */
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { MAP_APPS } from '../packages/map-apps/src/catalogue'
import { availableCarriers, carrierTileUrl } from '../src/maps/networks/carrierTiles'
import { remediationResource } from '../src/maps/remediation/snapshot'
import { ASSESSMENT_HISTORY_START_YEAR } from '../src/lib/mapApps/assessmentHistory'

const base = new URL(process.env.PGMAPS_DEV_URL ?? 'http://127.0.0.1:5173/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a loopback Vite server.')
const url = (path: string) => new URL(path.replace(/^\//, ''), base).href

async function verifySources() {
  const get = async (path: string) => {
    const response = await fetch(url(path), { signal: AbortSignal.timeout(20000) })
    assert.equal(response.status, 200, path)
    assert.match(response.headers.get('content-type') ?? '', /json/, path)
    return response.json()
  }
  const edi = await get('__dev_early_learning/latest.json')
  if (edi.referenceOnly) assert.ok((await get('__dev_early_learning/districts.geojson')).features.length)
  else assert.ok(edi.datasets.length)
  const manifest = await get('__dev_remediation/map-manifest.json')
  remediationResource(manifest)
  const tiles = '__dev_network_data'
  const providers = availableCarriers(await get(tiles + '/catalog.json'))
  console.log('Carrier checks', providers.length ? providers.join(', ') : 'skipped (no local archives)')
  for (const provider of providers) {
    const vector = provider === 'telus'
    const path = carrierTileUrl(
      tiles,
      provider,
      vector ? 'telus-lte' : provider === 'bell' ? 'lte' : '4g5g-only',
      vector ? { z: 5, x: 5, y: 10 } : { z: 10, x: 162, y: 329 },
    )
    const r = await fetch(url(path), { signal: AbortSignal.timeout(5000) })
    assert.equal(r.status, 200, path)
    assert.match(r.headers.get('content-type') ?? '', vector ? /mapbox-vector-tile/ : /image\/png/, path)
    const bytes = new Uint8Array(await r.arrayBuffer())
    assert.ok(bytes.length > 8 && bytes[0] !== 60, path)
    if (!vector) assert.deepEqual([...bytes.slice(0, 4)], [137, 80, 78, 71])
  }
  return manifest.featureCount as number
}

async function main() {
  const count = await verifySources()
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
    headless: true,
  })
  const failures: string[] = []
  try {
    const context = await browser.newContext({
      viewport: { width: 402, height: 874 },
      hasTouch: true,
      isMobile: true,
      serviceWorkers: 'block',
      locale: 'en-CA',
    })
    const routes = new Map<string, string>(MAP_APPS.map((a) => [a.path, a.id]))
    for (const page of ['nechako', 'nechako/portal', 'early-learning', 'indoor-maps', 'ski-hills', 'outdoors'])
      routes.set('/dev/' + page, page)
    const todo = [...routes]
    async function visit() {
      while (todo.length) {
        const [path, id] = todo.shift()!
        const page = await context.newPage()
        const issues = new Set<string>()
        page.on('pageerror', (e) => issues.add(e.message.slice(0, 160)))
        page.on('response', (r) => {
          if (r.status() >= 400) issues.add(r.status() + ' ' + new URL(r.url()).pathname)
          if (r.url().includes('/__dev_network_data/') && r.headers()['content-type']?.includes('text/html'))
            issues.add('HTML returned for carrier data')
        })
        try {
          const result = await page.goto(url(path), { waitUntil: 'domcontentloaded' })
          assert.equal(result?.status(), 200)
          page.setDefaultTimeout(20000)
          if (id === 'nechako') {
            await page.getByRole('tab', { name: 'Layers', exact: true }).click()
          }
          if (id === 'projects')
            await page
              .getByText(/\d+ projects/i)
              .first()
              .waitFor()
          else await page.locator('canvas.maplibregl-canvas').first().waitFor()
          if (id === 'remediation')
            await page.getByText(count.toLocaleString('en-CA'), { exact: true }).first().waitFor()
          if (id === 'early-learning')
            await page
              .getByText(/School district boundaries|EDI source release/)
              .first()
              .waitFor()
          // Give asynchronous map sources a chance to answer before leaving the route.
          await page.waitForTimeout(2200)
          if (id === 'assessment') {
            assert.ok((await page.locator('body').innerText()).includes('Properties'))
            const year = String(ASSESSMENT_HISTORY_START_YEAR)
            await page.goto(url(path + '?assessmentYear=' + year), { waitUntil: 'domcontentloaded' })
            await page.getByText(year, { exact: false }).first().waitFor()
            // Legacy assessment links open the same year under the shared timeline URL.
            await page.waitForURL((current) => current.searchParams.get('date') === year)
            assert.equal(new URL(page.url()).searchParams.has('assessmentYear'), false)
          }
        } catch (error) {
          issues.add(String(error).slice(0, 200))
        } finally {
          await page.close()
        }
        if (issues.size) failures.push(path + ' ' + [...issues].join(', '))
        console.log(issues.size ? 'Failed' : 'Passed', id)
      }
    }
    await Promise.all([visit(), visit()])
    assert.equal(failures.length, 0, failures.join('\n'))
    console.log(routes.size + ' browser routes passed. Check the changed interaction in Field as well.')
  } finally {
    await browser.close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
