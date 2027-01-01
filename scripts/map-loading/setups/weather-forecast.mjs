// The weather page's Forecast group: GeoMet model rasters through the shared hand-off. Each action is a change of
// source: the next forecast hour (warmed beforehand), another model of the same field, and another field.
//   --url 'http://127.0.0.1:42311/dev/weather'
//   --layer weather-forecast --layer weather-forecast-handoff --host geo.weather.gc.ca
const section = (page) => page.locator('[data-testid="forecast-section"]')
const nextHour = (page) => section(page).getByRole('button', { name: 'Next frame' }).click()
const model = (page, name) => section(page).getByRole('button', { name, exact: true }).click()
const field = async (page, name) => {
  await section(page).locator('[aria-label="Forecast field"]').click()
  const list = page.getByRole('listbox').last()
  await list.waitFor()
  await list.getByRole('option', { name, exact: true }).click()
  await list.waitFor({ state: 'hidden' })
}

export async function setup({ page }) {
  await page.getByRole('button', { name: 'Show Temperature' }).click({ timeout: 60_000 })
  await section(page).getByRole('button', { name: 'Next frame' }).waitFor({ timeout: 60_000 })
  // The hour label replaces "Reading the forecast hours…" once the field's capabilities are read.
  await section(page)
    .getByText(/ run, \+/)
    .waitFor({ timeout: 60_000 })
}

export const actions = [
  { name: 'next-hour-1', run: ({ page }) => nextHour(page), holdMs: 4500 },
  { name: 'next-hour-2', run: ({ page }) => nextHour(page), holdMs: 4500 },
  { name: 'model-rdps', run: ({ page }) => model(page, 'RDPS'), holdMs: 6000 },
  { name: 'model-gdps', run: ({ page }) => model(page, 'GDPS'), holdMs: 6000 },
  { name: 'field-wind', run: ({ page }) => field(page, 'Wind speed'), holdMs: 6000 },
]
