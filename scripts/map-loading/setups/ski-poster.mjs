import { log } from 'node:console'

// Open a winter trail map with picture=poster or picture=sign. The image layer's id is assigned on mount.
let reads = 0

export async function setup({ page }) {
  await page.locator('[data-testid="ski-trail-map"][data-picture="poster"]').waitFor({ timeout: 90_000 })
  await page.waitForFunction(() => globalThis.__m.getStyle().layers.some((layer) => layer.type === 'raster'))
  const layers = await page.evaluate(() =>
    globalThis.__m
      .getStyle()
      .layers.filter((layer) => layer.type === 'raster')
      .map((layer) => layer.id),
  )
  // The window's resource timing entries omit requests made in a worker.
  page.on('request', (request) => {
    if (request.url().startsWith('https://tiles.mapterhorn.com/')) reads++
  })
  return { layers }
}

export const actions = [
  {
    name: 'change-sheet',
    run: async ({ page }) => {
      const map = page.getByTestId('ski-trail-map')
      log(`Mapterhorn requests since the first sheet was ready: ${reads}`)
      const layout = await map.getAttribute('data-layout')
      if (!layout) return // Before the square layout, the page had only one sheet.
      const sign = layout === 'sign'
      const start = reads
      await map.getByText(sign ? 'Poster' : 'Sign', { exact: true }).click()
      await page.locator(`[data-testid="ski-trail-map"][data-layout="${sign ? 'poster' : 'sign'}"]`).waitFor({
        timeout: 90_000,
      })
      log(`Mapterhorn requests to change the sheet: ${reads - start}`)
    },
  },
]
