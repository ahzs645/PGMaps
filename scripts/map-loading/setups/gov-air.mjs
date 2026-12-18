// The air-quality dashboard (/dev/gov/air). Station and AQHI points are GeoJSON read once; a change of map
// view or AQHI period repaints the same sources in place. Follow the station circles through the camera
// journey, then through view and period changes.
//   --url 'http://127.0.0.1:5291/dev/gov/air?view=pm25' --setup scripts/map-loading/setups/gov-air.mjs
const pickView = async (page, label) => {
  await page.locator('[aria-label="Map"][data-select-trigger]').first().click()
  const list = page.getByRole('listbox').last()
  await list.waitFor()
  await list.getByRole('option', { name: label, exact: true }).click()
  await list.waitFor({ state: 'hidden' })
}

export async function setup({ page }) {
  await page.waitForFunction(
    () =>
      !document.querySelector('[aria-label="Refresh readings"]')?.disabled &&
      document.querySelector('[aria-label="Air quality readings"]'),
    undefined,
    { timeout: 60_000 },
  )
  return {
    layers: await page.evaluate(() => {
      const map = window.__m
      return map
        .getStyle()
        .layers.filter(({ id, source }) => {
          if (!/^circle-layer-/.test(id)) return false
          const id0 = map.getStyle().sources[source]?.data?.features?.[0]?.properties?.id
          return typeof id0 === 'string' && !id0.startsWith('AQHI-')
        })
        .map(({ id }) => id)
    }),
  }
}

export const actions = [
  { name: 'view-pm25-24h', run: ({ page }) => pickView(page, 'PM2.5 (24 h)'), holdMs: 2500 },
  { name: 'view-no2', run: ({ page }) => pickView(page, 'NO₂'), holdMs: 2500 },
  { name: 'view-all-stations', run: ({ page }) => pickView(page, 'All stations'), holdMs: 2500 },
]
