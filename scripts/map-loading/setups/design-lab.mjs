// /dev/design --layer lab-shading --host elevation-tiles-prod --host cartocdn.com
export async function setup({ page }) {
  await page.getByRole('button', { name: 'Classic', exact: true }).click()
  await page.getByRole('button', { name: 'Style', exact: true }).click()
  await page.getByText('Terrain & lighting', { exact: true }).click()
  await page.getByRole('slider', { name: 'Hillshade' }).press('End')
}
