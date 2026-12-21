import { readFile } from 'node:fs/promises'
import { expect, test, type Locator } from '@playwright/test'

// Find the middle of a projected patch in the rendered canvas. This fails
// if the shader doesn't draw, even if all the UI controls still respond.
async function projectedWall(plan: Locator) {
  const screenshot = await plan.screenshot({ scale: 'css' })
  return plan.evaluate(async (_, png) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + png
    await image.decode()
    const canvas = document.createElement('canvas')
    const width = (canvas.width = image.width)
    const height = (canvas.height = image.height)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const { data } = ctx.getImageData(0, 0, width, height)
    const magenta = (x: number, y: number) => {
      const i = 4 * (x + y * width)
      return data[i] > 210 && data[i + 1] < 45 && data[i + 2] > 210
    }
    for (let y = 6; y < height - 6; y++)
      for (let x = 6; x < width - 6; x++)
        if (magenta(x, y) && magenta(x - 5, y) && magenta(x + 5, y) && magenta(x, y - 5) && magenta(x, y + 5))
          return { x, y }
    return null
  }, screenshot.toString('base64'))
}

test('campus photo pins, projection and visibility queries share the same camera', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 })
  await page.goto('/dev/indoor-maps?view=photo')
  const choose = page.getByLabel('Open campus photos')
  await expect(choose).toBeAttached()
  const buffer = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 240
      canvas.height = 180
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ff00ff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      return canvas.toDataURL().split(',')[1]
    }),
    'base64',
  )
  const photos = ['one.png', 'two.png', 'three.png'].map((name) => ({ name, mimeType: 'image/png', buffer }))
  await choose.setInputFiles(photos)
  const plan = page.getByLabel('Campus landmarks')
  await expect(page.getByText(/Choose a starting point/)).toBeVisible()
  // Place a synthetic camera on the middle terrace. Round-trip its estimate
  // so the three cameras coincide exactly, without a coordinate fixture.
  const { width, height } = (await plan.boundingBox())!
  await plan.click({ position: { x: width * 0.5, y: height * 0.58 } })
  await expect(page.getByText(/No reliable outline/)).toBeVisible()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const [download] = await Promise.all([page.waitForEvent('download'), button('Save cameras').click()])
  const { pose } = JSON.parse(await readFile(await download.path(), 'utf8'))
  const cameras = {
    format: 'pgmaps-photo-cameras-v1',
    cases: photos.map(({ name: photo }, i) => ({
      photo,
      pose: { ...pose, bearing: i === 2 ? 180 : 0, pitch: 0, roll: 0, hfov: 75 },
    })),
  }
  await choose.setInputFiles([
    ...photos,
    { name: 'shots.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(cameras)) },
  ])
  const pin = (n: number) => button(`Select camera ${n}`)
  await expect(pin(3)).toBeVisible()
  await button('Compare windows').click()
  const comparison = page.getByRole('dialog', { name: 'Compare windows' })
  await expect(comparison).toBeVisible()
  await expect(comparison.getByText(/No common window IDs/).or(button('Save comparisons'))).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(comparison).toHaveCount(0)
  await button('All cameras').click()
  for (const n of [3, 1, 2]) {
    await pin(n).click()
    await expect(button(`Photo ${n}`)).toHaveAttribute('aria-pressed', 'true')
  }
  // The projection covers the model alone. The rest of the reference
  // remains magenta even with the model at full opacity.
  await page.getByText('Blend', { exact: true }).click()
  const overlay = page.getByLabel('Building overlay')
  await expect(overlay.locator('clipPath path')).toHaveAttribute('d', /^M/)
  await expect(button('Buildings only')).toHaveAttribute('aria-pressed', 'true')
  await button('Walls only').click()
  await expect(button('Walls only')).toHaveAttribute('aria-pressed', 'true')
  await button('Walls only').click()
  await button('Outlines').click()
  await expect(overlay.locator('g')).toHaveCount(0)
  const reference = page.getByAltText('Campus reference')
  await page.getByRole('slider', { name: 'Model opacity' }).press('End')
  expect(await projectedWall(reference)).not.toBeNull()
  await button('Buildings only').click()
  await expect(overlay).toHaveCount(0)
  await expect.poll(() => projectedWall(reference)).toBeNull()
  await button('Buildings only').click()
  await expect.poll(() => projectedWall(reference)).not.toBeNull()
  const review = button('I checked the alignment')
  await expect(button('Project onto walls')).toBeDisabled()
  await review.click()
  await button('Project onto walls').click()
  await expect(button('Find photos')).toHaveAttribute('aria-pressed', 'true')
  const wall = await projectedWall(plan)
  expect(wall).not.toBeNull()
  await plan.click({ position: wall! })
  await expect(button('View photo 1')).toBeVisible()
  await expect(button('View photo 2')).toBeVisible()
  await expect(button('View photo 3')).toHaveCount(0)
  await button('Clear point').click()
  await page.getByRole('slider', { name: 'Heading' }).press('ArrowRight')
  await expect(review).toHaveAttribute('aria-pressed', 'false')
  await expect(button('Project onto walls')).toBeDisabled()
  expect(await projectedWall(plan)).toBeNull()
})
