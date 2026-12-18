// The weather page's NEXRAD site scan: a change of product and of time (a new Level 3 file, decoded in a worker,
// drawn as one image) and of site. The scan on show stays until the next is coloured.
//   --url 'http://127.0.0.1:42320/dev/weather' --center -122.5,48.2 --zoom 6.3 --journey none
//   --layer weather-nexrad --host unidata-nexrad-level3
const pick = async (page, label, name) => {
  await page.getByRole('combobox', { name: label }).click()
  const list = page.getByRole('listbox').last()
  await list.waitFor()
  await list.getByRole('option', { name }).click()
  await list.waitFor({ state: 'hidden' })
}
const previousFrame = (page) => page.getByRole('button', { name: 'Previous frame' }).first().click()

export async function setup({ page }) {
  await page.getByRole('button', { name: 'Show NEXRAD site scan' }).click()
  await page.getByText('Volume pattern').waitFor({ timeout: 60_000 })
}

export const actions = [
  { name: 'velocity', run: ({ page }) => pick(page, 'NEXRAD product', 'Radial velocity (m/s)'), holdMs: 5000 },
  { name: 'cc', run: ({ page }) => pick(page, 'NEXRAD product', 'Correlation coefficient'), holdMs: 5000 },
  { name: 'frame-back', run: ({ page }) => previousFrame(page), holdMs: 5000 },
  { name: 'frame-back-2', run: ({ page }) => previousFrame(page), holdMs: 5000 },
  {
    name: 'site-langley',
    run: ({ page }) => pick(page, 'NEXRAD site', 'KLGX · Langley Hill, Washington'),
    holdMs: 6000,
  },
]
