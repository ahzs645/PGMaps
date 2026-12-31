// Open /dev/michael-simulator?view=photos&t=1140. The public place index is
// enough to exercise the map. No film or saved photo matches are read.
export async function setup({ page }) {
  // The frame panel centres its mark when both the style and map load.
  // Wait for that first selection before placing the measurement camera.
  await page.locator('.mf-geo .mf-pin').first().waitFor()
  await page.waitForFunction(() => globalThis.__m.loaded() && globalThis.__m.getLayer('terrain'))
  // The toolkit's style-load callback is deferred even for an offline map.
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    globalThis.__tripRoads = globalThis.__m.getSource('nevada-roads')
    globalThis.__m.jumpTo({ center: [-117.238, 38.072], zoom: 14.5 })
  })
  await page.waitForFunction(() => globalThis.__m.loaded() && globalThis.__m.getZoom() === 14.5)
}

export const actions = [
  {
    name: 'adjacent-frame',
    run: async ({ page }) => {
      const back = page.getByRole('button', { name: 'Previous matched frame' })
      await back.click()
      await page.getByRole('heading', { name: 'Cabinet in the lobby' }).waitFor()
      await back.click()
      await page.getByRole('heading', { name: 'Old Tonopah Cemetery' }).waitFor()
      await page.waitForFunction(() => globalThis.__m.loaded())
      const stable = await page.evaluate(() => globalThis.__m.getSource('nevada-roads') === globalThis.__tripRoads)
      if (!stable) throw Error('A change of frame replaced the reference road source.')
    },
  },
]
