import { test, expect } from '@playwright/test'

// Synthetic catalogues work without any local provider archives.
test.use({
  viewport: { width: 402, height: 874 },
  hasTouch: true,
  isMobile: true,
  serviceWorkers: 'block',
  reducedMotion: 'reduce',
})
const path = '/misc?tab=network'
const tiles = 'https://coverage.example.test'
test.beforeEach(async ({ page }) => {
  await page.route('**/__dev_network_data/catalog.json*', (route) => route.fulfill({ json: [] }))
})

test('unpublished discovery keeps CRTC and site controls usable without provider requests', async ({ page }) => {
  const requested: string[] = []
  await page.route('**/carrier-tiles.json', (route) =>
    route.fulfill({ status: 404, contentType: 'text/html', body: '<!doctype html>' }),
  )
  page.on('request', (request) => {
    if (/\/(telus|bell|rogers)\/output\//.test(request.url())) requested.push('carrier')
  })
  await page.goto(path)
  await expect(page.getByText(/Individual carrier maps haven’t been published/).first()).toBeVisible()
  await expect(page.getByText('CRTC LTE / 5G coverage', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Cell sites (ISED)' }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /Carrier tiles unavailable/ })).toHaveCount(0)
  expect(requested).toHaveLength(0)
})

for (const mixed of [false, true]) {
  test(
    'mobile honours ' + (mixed ? 'a subset of raster and vector providers' : 'a vector-only release'),
    async ({ page }) => {
      const providers = mixed ? ['telus', 'bell'] : ['telus']
      const requested = new Set<string>()
      await page.route('**/carrier-tiles.json', (route) => route.fulfill({ json: { service: tiles } }))
      await page.route(tiles + '/**', (route) => {
        const url = new URL(route.request().url())
        const headers = { 'access-control-allow-origin': '*' }
        if (url.pathname === '/catalog.json')
          return route.fulfill({ json: { providers, dates: { telus: '2026-06-24' } }, headers })
        requested.add(url.pathname.split('/')[1])
        if (url.pathname.endsWith('/manifest.json')) return route.fulfill({ json: { layers: [] }, headers })
        return route.fulfill({ status: 204, headers })
      })
      await page.goto(path)
      await expect(page.getByRole('button', { name: 'Hide TELUS', exact: true }).first()).toBeVisible()
      await expect(page.getByRole('button', { name: 'Hide Rogers', exact: true })).toHaveCount(0)
      if (mixed) {
        await page.getByRole('button', { name: 'Hide carrier coverage' }).first().click()
        await expect(page.getByRole('button', { name: 'Show Bell' }).first()).toBeVisible()
        await page.getByRole('button', { name: 'Show default coverage' }).first().click()
        await expect(page.getByRole('button', { name: 'Hide Bell' }).first()).toBeVisible()
      } else {
        await expect(page.getByText('Box grid', { exact: true })).toHaveCount(0)
        await page.getByRole('button', { name: 'Hide TELUS' }).first().click()
        await expect(page.getByRole('button', { name: 'Show TELUS' }).first()).toBeVisible()
      }
      await expect.poll(() => [...requested].sort()).toEqual([...providers].sort())
    },
  )
}
