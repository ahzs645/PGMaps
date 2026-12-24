// The magnetic field under the drillholes. The page draws only a package the person opens, so name one:
//   DRILLHOLE_PACKAGE=<bc-drillholes-package.zip> node scripts/map-loading/measure.mjs \
//     --url http://127.0.0.1:42320/dev/drillholes --setup scripts/map-loading/setups/drillhole-geophysics.mjs \
//     --layer drillhole-geophysics --host /data/geophysics/ --center -126.5,55.5 --zoom 6.5
import process from 'node:process'

export async function beforeMap({ page }) {
  const file = process.env.DRILLHOLE_PACKAGE
  if (!file) throw new Error('Set DRILLHOLE_PACKAGE to a drillhole data package.')
  const input = page.locator('input[aria-label="Drillhole data package files"]')
  await input.waitFor({ state: 'attached', timeout: 60_000 })
  await input.setInputFiles(file)
}

const panel = (page) => page.getByRole('dialog', { name: 'Geophysics' })
const open = async (page) => {
  if (!(await panel(page).isVisible())) await page.getByRole('button', { name: /^Geophysics/ }).click()
}

export async function setup({ page }) {
  await open(page)
  await panel(page).getByRole('button', { name: 'Show under the holes' }).click()
  await panel(page).getByText('What’s on screen').click()
  await page.keyboard.press('Escape')
}

const choose =
  (name) =>
  async ({ page }) => {
    await open(page)
    await panel(page).getByRole('combobox', { name: 'Data source' }).click()
    await page.getByRole('option', { name }).click()
    await page.keyboard.press('Escape')
  }

export const actions = [
  { name: 'gravity', run: choose(/^Gravity/), holdMs: 2500 },
  { name: 'magnetic', run: choose(/^Magnetic/), holdMs: 2500 },
]
