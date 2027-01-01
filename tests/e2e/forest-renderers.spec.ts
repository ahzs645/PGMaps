import { choose, expectSelected } from './styled-select'
import { expect, test } from '@playwright/test'
import { decode } from 'fast-png'
import { forestWebGPU } from './forestWebGPU'

test.use({ serviceWorkers: 'block', viewport: { width: 1110, height: 710 }, launchOptions: forestWebGPU })
// The two WebGPU tests need the survey build of SmartImposter (docs/lidar-change.md, **Local worker**), with the site
// pointed at it: VITE_ENGINE_PREVIEW=smartimposter=engines/smartimposter-survey/pgmaps-engine.js
const surveyBuild = 'Requires the optional survey build of SmartImposter and WebGPU'
const url = '/dev/lidar/change/?site=forest&left=2018-trees&right=2021-trees&dots=1'

test('TreeGen can inspect dryland variants without changing survey settings', async ({ page }) => {
  test.setTimeout(160000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  await page.locator('summary').filter({ hasText: 'TreeGen & mortality' }).click({ timeout: 60000 })
  const species = page.getByLabel('TreeGen species', { exact: true })
  await expectSelected(species, '')
  await page.getByText(/Browse [\d,]+ TreeGen entries/).click()
  const catalogue = page.getByLabel('Search TreeGen catalogue')
  await catalogue.fill('Artemisia tridentata')
  await page.getByRole('button', { name: 'Preview Big Sagebrush' }).click({ timeout: 35000 })
  await page.getByRole('button', { name: 'Next seed' }).click({ timeout: 35000 })
  await expect(page.getByText('2 / 4', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Live mesh' }).click()
  await page.getByRole('button', { name: 'Rotate model left' }).click()
  await page.getByRole('button', { name: 'Close preview' }).click()
  await expectSelected(species, '')
  await expect(page.locator('canvas.maplibregl-canvas').last()).toHaveAttribute('data-return-count', '71596', {
    timeout: 45000,
  })
  expect(errors).toEqual([])
})

test('native survey remains usable if the WebGPU worker is missing', async ({ page }) => {
  await page.route('**/engines/smartimposter/pgmaps-engine.js*', (route) => route.abort())
  await page.goto(url + '&renderer=compare')
  await expect(page.getByText(/WebGPU unavailable/)).toBeVisible({ timeout: 60000 })
  await expect(page.locator('canvas[data-renderer]')).toHaveCount(0)
  await expect(page.locator('canvas.maplibregl-canvas').last()).toHaveAttribute('data-return-count', '71596')
})

test('SmartImposter compares one survey, switches dates and independently toggles cover and returns', async ({
  page,
}) => {
  test.skip(process.env.PGMAPS_WEBGPU !== '1', surveyBuild)
  test.setTimeout(300000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  const scenario = page.locator('summary').filter({ hasText: 'TreeGen & mortality' })
  await scenario.click({ timeout: 30000 })
  await page.getByText(/Browse [\d,]+ TreeGen entries/).click()
  await page.getByLabel('Search TreeGen catalogue').fill('Picea engelmannii')
  await page.getByRole('button', { name: 'Use Engelmann Spruce' }).click()
  await expectSelected(page.getByLabel('TreeGen species', { exact: true }), 'engelmannSpruce')
  await page.getByText(/Browse [\d,]+ TreeGen entries/).click()
  await choose(page.getByLabel('Annual mortality', { exact: true }), '2')
  await expect(page.getByText(/Expected standing dead after 10 years · 18.3%/)).toBeVisible()
  await page.getByText('Use Sentinel-2 changes', { exact: true }).click()
  await expect(page.getByText(/80\/100 paired plots/)).toBeVisible()
  await expect(page.locator('canvas.maplibregl-canvas').last()).toHaveAttribute('data-snag-count', '108', {
    timeout: 45000,
  })
  await scenario.click()
  await page.getByRole('button', { name: 'Compare', exact: true }).click({ timeout: 30000 })
  const canvas = page.locator('canvas[data-renderer="smartimposter"]')
  await expect(canvas).toHaveAttribute('data-return-count', '88605', { timeout: 95000 })
  await expect(canvas).toHaveAttribute('data-instances', '380')
  const snags = await canvas.getAttribute('data-snag-count')
  expect(Number(snags)).toBeGreaterThan(0)
  expect(Number(snags)).toBeLessThan(380)
  await expect(page.locator('canvas.maplibregl-canvas').first()).toHaveAttribute('data-snag-count', snags!, {
    timeout: 30000,
  })
  await expectSelected(page.getByLabel('Right survey'), '0')
  const dots = async (name: string) => {
    const box = (await canvas.boundingBox())!
    const img = decode(await page.screenshot({ path: test.info().outputPath(name + '.png') }))
    let cyan = 0
    for (let y = Math.ceil(box.y + 65); y < img.height - 64; y++)
      for (let x = Math.ceil(box.x + box.width / 2 + 22); x < img.width - 56; x++) {
        const i = (y * img.width + x) * img.channels
        if (img.data[i] < 75 && img.data[i + 1] > 220 && img.data[i + 2] > 242) cyan++
      }
    return cyan
  }
  expect(await dots('compare')).toBeGreaterThan(1000)
  const toggle = page.getByText('Show LiDAR dots on trees', { exact: true })
  await toggle.click()
  await expect(canvas).toHaveAttribute('data-return-count', '0', { timeout: 60000 })
  expect(await dots('models')).toBeLessThan(50)
  await page.getByText('Generated grass and understory', { exact: true }).click()
  await expect
    .poll(async () => Number(await canvas.getAttribute('data-instances')), { timeout: 65000 })
    .toBeGreaterThan(380)
  // Living trees: the dead stand among the scene's treated stems.
  await expect(canvas).toHaveAttribute('data-stems', String(380 - Number(snags)))
  await choose(page.getByLabel('Right survey'), '1')
  await expect(canvas).toHaveAttribute('data-stems', '242', { timeout: 65000 })
  await toggle.click()
  await expect(canvas).toHaveAttribute('data-return-count', '71596', { timeout: 60000 })
  await expect(canvas).toHaveAttribute('data-survey', /2021-11-22/)
  await expect(canvas).toHaveAttribute('data-snag-count', '108')
  await page.getByRole('group', { name: 'Right crown model' }).getByRole('button', { name: 'Original peaks' }).click()
  await expect(canvas).toHaveAttribute('data-stems', '152', { timeout: 65000 })
  await expect(canvas).toHaveAttribute('data-snag-count', '70')
  await expect(canvas).toHaveAttribute('data-return-count', '71596')
  await expect(page.locator('canvas.maplibregl-canvas').first()).toHaveAttribute('data-return-count', '88605')
  expect(errors).toEqual([])
})

test('SmartImposter loads asymmetric live crowns and the original returns for the saved demo', async ({ page }) => {
  test.skip(process.env.PGMAPS_WEBGPU !== '1', surveyBuild)
  test.setTimeout(360000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/dev/lidar/change/?demo=crown-shape&renderer=compare&mortality=2&years=10&sentinel=1&dots=1')
  const worker = page.locator('canvas[data-renderer="smartimposter"]')
  await expect(worker).toHaveAttribute('data-profile-count', '242', { timeout: 95000 })
  await expect(worker).toHaveAttribute('data-stems', '242')
  await expect(worker).toHaveAttribute('data-snag-count', '108')
  await expect(worker).toHaveAttribute('data-return-count', '71596')
  const map = page.getByTestId('survey-comparison')
  await map.getByRole('button', { name: 'Stand here' }).click()
  await expect(map.getByText(/Ground view/)).toBeVisible()
  await expect(worker).toHaveAttribute('data-samples', /^[1-9]/, { timeout: 45000 })
  await page.screenshot({ path: test.info().outputPath('smart-branches.png') })
  await page.getByRole('group', { name: 'Right crown model' }).getByRole('button', { name: 'Fitted crowns' }).click()
  await expect(worker).toHaveAttribute('data-profile-count', '0', { timeout: 65000 })
  await expect(worker).toHaveAttribute('data-snag-count', '108')
  await expect(worker).toHaveAttribute('data-return-count', '71596')
  expect(errors).toEqual([])
})
