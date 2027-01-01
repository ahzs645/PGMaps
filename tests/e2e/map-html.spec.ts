import { pathToFileURL } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

type SavedWindow = Window & {
  savedMap?: {
    isStyleLoaded(): boolean
    getStyle(): { layers: { id: string; source?: string }[]; sources: Record<string, { type: string }> }
    queryRenderedFeatures(at: [number, number]): { layer: { id: string }; source: string }[]
    getContainer(): HTMLElement
  }
}

async function openMap(page: Page) {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/parks')
  await expect(page.locator('.maplibregl-canvas').first()).toBeVisible()
  await expect(page.getByTestId('map-status-save-html')).toBeVisible()
}

test('a map saves as one web page that opens from a disk with its layers and base map choices', async ({
  page,
  context,
}, info) => {
  test.setTimeout(120_000)
  await openMap(page)
  await page.getByTestId('map-status-save-html').click()
  const dialog = page.getByTestId('map-save-html')
  await expect(dialog).toBeVisible()
  // Opened while the page loads, the dialog waits for its layers.
  await expect(dialog.getByRole('textbox', { name: /^Name of/ }).first()).toBeVisible({ timeout: 30_000 })
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    dialog.getByRole('button', { name: 'Download' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.html$/)
  const file = info.outputPath('saved.html')
  await download.saveAs(file)

  const saved = await context.newPage()
  const errors: string[] = []
  saved.on('pageerror', (error) => errors.push(error.message))
  await saved.goto(pathToFileURL(file).href)
  await saved.waitForFunction(() => !!(window as SavedWindow).savedMap?.isStyleLoaded(), null, { timeout: 30_000 })

  const first = saved.locator('.layer input[type="checkbox"]').first()
  await expect(first).toBeChecked()
  const shown = () =>
    saved.evaluate(() => {
      const map = (window as SavedWindow).savedMap!
      const { width, height } = map.getContainer().getBoundingClientRect()
      const own = new Set(
        Object.entries(map.getStyle().sources)
          .filter(([, source]) => source.type === 'geojson')
          .map(([id]) => id),
      )
      for (let y = 40; y < height; y += 30)
        for (let x = 40; x < width; x += 30)
          if (map.queryRenderedFeatures([x, y]).some((feature) => own.has(feature.source))) return true
      return false
    })
  await expect.poll(shown, { timeout: 20_000 }).toBe(true)
  for (const box of await saved.locator('.layer input[type="checkbox"]').all()) await box.uncheck()
  await expect.poll(shown).toBe(false)

  await saved.getByText('None', { exact: true }).click()
  await expect(saved.getByRole('radio', { name: 'None' })).toBeChecked()
  expect(errors).toEqual([])
})

test('the map menu offers the web page too', async ({ page }) => {
  await openMap(page)
  const box = (await page.locator('.maplibregl-canvas').first().boundingBox())!
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.5, { button: 'right' })
  await page.getByRole('menuitem', { name: /Save as a web page/ }).click()
  await expect(page.getByTestId('map-save-html')).toBeVisible()
})
