// Use a local, de-identified hybrid inventory package. The viewer needs no model endpoint.
export async function beforeMap({ page }) {
  const file = process.env.PGMAPS_HYBRID_INVENTORY
  if (!file) throw new Error('Set PGMAPS_HYBRID_INVENTORY to the local PGMaps.inventory.json')
  const chooser = page.waitForEvent('filechooser', { timeout: 90000 })
  await page.getByText('Open hybrid inventory', { exact: true }).first().click({ timeout: 90000 })
  await (await chooser).setFiles(file)
  await page.getByText('Back to crowns', { exact: true }).first().waitFor({ timeout: 60000 })
}
