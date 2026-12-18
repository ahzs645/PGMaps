// The weather page's radar: timeline steps (a source swap each) and a change of colour table (the same tiles,
// recoloured in the browser: the first palette fetches the bin tiles, later ones none).
//   --url 'http://127.0.0.1:42320/dev/weather'
//   --layer weather-radar --layer weather-radar-handoff --host geo.weather.gc.ca
const table = (page) => page.locator('[aria-label="Radar colour table"]').first()
const pickTable = async (page, name) => {
  await table(page).click()
  const list = page.getByRole('listbox').last()
  await list.waitFor()
  await list.getByRole('option', { name }).click()
  await list.waitFor({ state: 'hidden' })
}
const previousFrame = (page) => page.getByRole('button', { name: 'Previous frame' }).first().click()

export async function setup({ page }) {
  await table(page).waitFor({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Previous frame' }).first().waitFor({ timeout: 60_000 })
}

export const actions = [
  { name: 'frame-back-1', run: ({ page }) => previousFrame(page), holdMs: 4500 },
  { name: 'frame-back-2', run: ({ page }) => previousFrame(page), holdMs: 4500 },
  { name: 'table-bens-br', run: ({ page }) => pickTable(page, "wxtools: Ben's BR"), holdMs: 6000 },
  { name: 'table-awips', run: ({ page }) => pickTable(page, 'wxtools: AWIPS'), holdMs: 4500 },
  { name: 'frame-back-3', run: ({ page }) => previousFrame(page), holdMs: 4500 },
]
