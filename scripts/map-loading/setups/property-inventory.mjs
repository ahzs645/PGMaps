// The public Quesnel surface and model are only requested by the Run button.
export async function beforeMap({ page }) {
  await page.getByText('Run inventory', { exact: true }).first().click({ timeout: 90000 })
  await page.getByText('Download results', { exact: true }).first().waitFor({ timeout: 90000 })
}
