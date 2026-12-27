// Measure the packaged terrain overlay over the same hill as ski-avalanche.mjs.
export async function setup({ page, findMap }) {
  await findMap()
  await page.getByTestId('ski-conditions-toggle').click()
  await page.waitForFunction(() => !!window.__m?.getLayer('ski-conditions'), null, { timeout: 60000 })
  const collapse = page.locator('button[aria-label="Collapse legend"]')
  if (await collapse.count()) await collapse.first().click()
}

export const actions = [
  {
    name: 'hours-of-sun',
    run: async ({ page }) => {
      await page.getByRole('group', { name: 'Sun exposure' }).getByRole('button', { name: 'Day' }).click()
    },
  },
]
