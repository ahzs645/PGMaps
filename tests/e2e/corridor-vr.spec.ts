import { test, expect, type Page } from '@playwright/test'

const city = '/dev/corridor?view=city&camera=41.4,351.1,0,0.1,450&layers=buildings'
const canvas = '.city-stage > canvas[data-ready="true"]'

async function openCity(page: Page, supported: boolean) {
  // Exercise the capability probe and an explicit browser rejection only. No headset frames
  // or successful XR sessions are simulated in the browser.
  await page.addInitScript((supported) => {
    const xr = Object.assign(new EventTarget(), {
      isSessionSupported: async (mode: string) => supported && mode === 'immersive-vr',
      requestSession: async (mode: string) => {
        const root = document.documentElement.dataset
        root.xrAttempts = String(Number(root.xrAttempts ?? 0) + 1)
        root.xrRequest = mode
        root.xrGesture = String(navigator.userActivation.isActive)
        throw new DOMException('Declined by user', 'NotAllowedError')
      },
    })
    Object.defineProperty(navigator, 'xr', { value: xr, configurable: true })
  }, supported)
  await page.route(
    /^https:\/\/(csv-parser\.api\.gov\.bc\.ca|services[26]\.arcgis\.com|earthquake\.usgs\.gov)\//,
    (route) => route.fulfill({ status: 503 }),
  )
  await page.goto(city)
  await expect(page.locator(canvas)).toBeVisible({ timeout: 75000 })
  const vr = page.locator('button[data-city-vr]')
  await expect(vr).toHaveAttribute('data-city-vr', supported ? 'ready' : 'unsupported')
  await expect(page.locator('html')).not.toHaveAttribute('data-xr-attempts', /.+/)
  return vr
}

test.describe('Prince George · VR handoff', () => {
  test.use({
    serviceWorkers: 'block',
    deviceScaleFactor: 0.6,
    viewport: { width: 1240, height: 784 },
    contextOptions: { reducedMotion: 'reduce' },
  })
  test.setTimeout(120000)
  test('an unsupported headset leaves the ordinary city available', async ({ page }) => {
    const vr = await openCity(page, false)
    await expect(vr).toBeDisabled()
    await expect(vr).toHaveAttribute('title', /compatible headset/)
    await page.locator(canvas).click()
    await expect(page.getByRole('complementary', { name: 'Selected feature' })).toContainText('City Hall')
  })
  test('permission requests need an explicit click and a declined request preserves the interactive map', async ({
    page,
  }) => {
    const vr = await openCity(page, true)
    await expect(vr).toBeEnabled()
    const document = page.locator('html')
    const map = page.locator(canvas)
    await map.evaluate((node) => node.setAttribute('data-vr-before', 'mounted'))
    await vr.click()
    await expect(document).toHaveAttribute('data-xr-attempts', '1')
    await expect(document).toHaveAttribute('data-xr-gesture', 'true')
    await expect(document).toHaveAttribute('data-xr-request', 'immersive-vr')
    await expect(vr).toHaveAttribute('data-city-vr', 'denied')
    await expect(page.locator('.city-vr-notice[role=status]')).toContainText('permission was declined')
    await expect(map).toHaveAttribute('data-vr-before', 'mounted')
    await page.getByRole('button', { name: 'Dismiss headset message' }).click()
    await map.click()
    await expect(page.getByRole('complementary', { name: 'Selected feature' })).toContainText('City Hall')
    await expect(document).toHaveAttribute('data-xr-attempts', '1')
    await page.getByRole('button', { name: 'Retry VR' }).click()
    await expect(document).toHaveAttribute('data-xr-attempts', '2')
  })
})
