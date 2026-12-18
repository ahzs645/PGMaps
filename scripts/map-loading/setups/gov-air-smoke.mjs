// The air-quality dashboard's PM2.5 forecast (ECCC GeoMet, RAQDPS.SFC_PM2.5): an hourly WMS raster
// that steps through its hours through the shared hand-off, with the neighbouring hours warmed.
//   --url 'http://127.0.0.1:5291/dev/gov/air?view=pm25' --setup scripts/map-loading/setups/gov-air-smoke.mjs
//   --layer gov-air-smoke --layer gov-air-smoke-handoff --host geo.weather.gc.ca
const step = (page) =>
  page.getByRole('group', { name: 'Smoke forecast hour' }).getByRole('button', { name: 'Next frame' }).click()

export async function setup({ page }) {
  await page.getByRole('button', { name: 'Layers' }).click()
  await page.getByRole('button', { name: /^Show PM2.5 forecast/ }).click()
  await page.keyboard.press('Escape')
  await page
    .getByText(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), /)
    .first()
    .waitFor({ timeout: 60_000 })
}

export const actions = [
  { name: 'hour-next-1', run: ({ page }) => step(page), holdMs: 5000 },
  { name: 'hour-next-2', run: ({ page }) => step(page), holdMs: 5000 },
  { name: 'hour-next-3', run: ({ page }) => step(page), holdMs: 5000 },
]
