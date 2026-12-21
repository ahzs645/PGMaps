// Re-use the ordinary Quesnel run. Candidate dots share the original point source.
import { beforeMap as run } from './property-inventory.mjs'

export async function beforeMap({ page }) {
  await run({ page })
  await page.getByRole('button', { name: 'Find more trees' }).first().click()
  await page.getByText('1,025', { exact: true }).first().waitFor()
}
