import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {},
        layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eef2f5' } }],
      },
    }),
  )
})

test('transit map draws, picks a route, fits, filters, and restores the network', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/pgdata?tab=transit')
  const canvas = page.locator('canvas[data-transit-network]')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(page.getByText('17 of 17 routes shown')).toBeVisible()
  await expect(canvas).toBeVisible()
  // Pick a visible pink route 15 pixel in the centre of its stroke. This
  // exercises hit testing on the actual projected rendering, not the list.
  const pink = () =>
    canvas.evaluate((element: HTMLCanvasElement) => {
      const { width, height } = element
      const pixels = element.getContext('2d')!.getImageData(0, 0, width, height).data
      for (let y = 100; y < height - 60; y++)
        for (let x = 80; x < width - 80; x++) {
          const i = (y * width + x) * 4
          if (pixels[i] === 229 && pixels[i + 1] === 0 && pixels[i + 2] === 128 && pixels[i + 3] === 255) {
            const rect = element.getBoundingClientRect()
            return { x: rect.left + ((x + 0.5) * rect.width) / width, y: rect.top + ((y + 0.5) * rect.height) / height }
          }
        }
      return null
    })
  await expect.poll(pink).not.toBeNull()
  const point = (await pink())!
  await page.mouse.click(point.x, point.y)
  await expect(button('Focus route 15 Downtown / UNBC')).toHaveAttribute('aria-pressed', 'true')
  await button('Fit route').click()
  await button('Clear route focus').click()
  await button('Hide route 15').click()
  await expect.poll(pink).toBeNull()
  await button('None').click()
  await expect(page.getByText('0 of 17 routes shown')).toBeVisible()
  await button('All').click()
  await button('Fit city network').click()
  await expect.poll(pink).not.toBeNull()
  for (const label of ['Streets', 'Diagram', 'Auto']) {
    await button(label).click()
    await expect(button(label)).toHaveAttribute('aria-pressed', 'true')
  }
  await page.getByRole('tab', { name: 'Exchanges' }).click()
  await page.getByRole('button', { name: /Downtown Exchange/ }).click()
  await expect(page.getByText('Bay A', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /^Bay A/ }).click()
  await expect(page.getByText('Stop 105002')).toBeVisible()
  await button('Highlight route 15').click()
  await page.getByRole('tab', { name: 'Stops' }).click()
  await page.getByRole('textbox', { name: 'Search stops' }).fill('105002')
  await expect(page.getByText('1 stop', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /105002/ }).click()
  await expect(button('Close details')).toBeVisible()
  await button('Close details').click()
  await button('Clear route focus').click()
  await page.getByRole('button', { name: 'Crime', exact: true }).click()
  await expect(canvas).toHaveCount(0)
  expect(errors).toEqual([])
})

test('mobile transit controls stay reachable and stop selection collapses the sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/pgdata?tab=transit')
  await expect(page.locator('canvas[data-transit-network]')).toBeVisible()
  await page.getByRole('button', { name: 'Diagram', exact: true }).click()
  await page.getByRole('button', { name: 'Fit city network' }).click()
  await page.locator('[data-map-mobile-sheet-handle]').click()
  await page.getByRole('tab', { name: 'Stops' }).click()
  await page.getByRole('textbox', { name: 'Search stops' }).fill('105002')
  await page.getByRole('button', { name: /105002/ }).click()
  await expect(page.getByRole('button', { name: 'Close feature card' })).toBeInViewport()
  await page.getByRole('button', { name: 'Highlight route 15' }).click()
  await expect(page.getByRole('button', { name: 'Clear route focus' })).toBeInViewport()
})

test('Spruceland opens from the shared junction after zooming back out', async ({ page }) => {
  await page.goto('/pgdata?tab=transit')
  const canvas = page.locator('canvas[data-transit-network]')
  await expect(canvas).toBeVisible()
  await page.getByRole('tab', { name: 'Exchanges' }).click()
  await page.getByRole('button', { name: /Spruceland Exchange/ }).click()
  await page.getByRole('button', { name: 'Close details' }).click()
  // The transfer symbol can be offset from the camera centre by the
  // docking controls and lane positions. Click the actual painted C.
  await page.evaluate(() => {
    const original = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...args) {
      if (text === 'C' && this.canvas.hasAttribute('data-transit-network')) {
        const rect = this.canvas.getBoundingClientRect()
        this.canvas.dataset.spruceland = JSON.stringify([x + rect.x, y + rect.y])
      }
      original.call(this, text, x, y, ...args)
    }
  })
  const out = page.getByRole('button', { name: 'Zoom out', exact: true })
  await out.click()
  await out.click()
  await expect(canvas).toHaveAttribute('data-spruceland', /./)
  const [x, y] = JSON.parse((await canvas.getAttribute('data-spruceland'))!) as [number, number]
  await page.mouse.click(x, y)
  await expect(page.getByText('Exchange C', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Highlight route/ })).toHaveCount(10)
})

test('a transit table link opens a stop and picks up its bay assignments on retry', async ({ page }) => {
  let unavailable = true
  await page.route('**/bc_transit_pg_stops.geojson', (route) =>
    unavailable ? route.fulfill({ status: 503 }) : route.continue(),
  )
  await page.goto('/pgdata?tab=transit&table=stops&row=105002')
  await expect(page.locator('[data-panel="data-table-panel"]')).toBeVisible()
  await expect(page.getByText('17 of 17 routes shown')).toBeVisible()
  const retry = page.getByRole('button', { name: 'Retry assignments' })
  await expect(retry).toBeVisible()
  unavailable = false
  await retry.click()
  await expect(page.getByText('Stop 105002', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Highlight route 15' })).toBeVisible()
  await expect(retry).toHaveCount(0)
})

test('route numbers redraw after a canvas reset and remain selectable after zooming', async ({ page }) => {
  await page.goto('/pgdata?tab=transit')
  const canvas = page.locator('canvas[data-transit-network]')
  await expect(page.getByText('17 of 17 routes shown')).toBeVisible()
  await expect(canvas).toBeVisible()
  await canvas.evaluate((surface: HTMLCanvasElement) => {
    const context = surface.getContext('2d')!
    const fillText = context.fillText.bind(context)
    context.fillText = (text, x, y, ...args) => {
      if (text === '15') {
        const rect = surface.getBoundingClientRect()
        surface.dataset.fifteen = JSON.stringify([x + rect.x, y + rect.y])
      }
      fillText(text, x, y, ...args)
    }
    // Emulate the blank backing store Chrome returns on context restoration.
    surface.width = surface.width
    surface.dispatchEvent(new Event('contextrestored'))
  })
  await expect(canvas).toHaveAttribute('data-fifteen', /./)
  await canvas.evaluate((surface: HTMLCanvasElement) => delete surface.dataset.fifteen)
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await expect(canvas).toHaveAttribute('data-fifteen', /./)
  const [x, y] = JSON.parse((await canvas.getAttribute('data-fifteen'))!) as [number, number]
  await page.mouse.click(x, y)
  await expect(page.getByRole('button', { name: 'Focus route 15 Downtown / UNBC' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})
