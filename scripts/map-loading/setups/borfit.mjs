export async function beforeMap({ page }) {
  await page.getByText('Drone plot', { exact: true }).first().waitFor({ timeout: 90000 })
}
