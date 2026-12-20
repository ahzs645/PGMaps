import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

// A QGIS attribute form (dff-2022's FHAP form, CC0, trimmed) opens in the form designer as a
// PGMaps field form, and saves like any other.
const qml = fileURLToPath(new URL('../../src/lib/fieldNotes/testdata/dff-form_fhap-trimmed.qml', import.meta.url))

test('a QGIS form opens in the form designer and saves as a field form', async ({ page }) => {
  test.setTimeout(95000)
  page.setDefaultTimeout(15000)
  await page.route(/^https:\/\//, (route) => route.abort())
  await page.goto('/explorer', { waitUntil: 'domcontentloaded' })
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await button('Field notes').click()
  await button('Manage forms').click()
  await page.getByLabel('Open a QGIS form (.qml)', { exact: true }).setInputFiles(qml)
  await expect(page.getByText(/Check the questions read from dff-form_fhap-trimmed\.qml, then save\./)).toBeVisible()
  await expect(page.getByText(/Photo top: a photo or file field/)).toBeVisible()
  await expect(page.getByLabel('Form title', { exact: true })).toHaveValue('dff-form fhap-trimmed')
  await expect(page.getByLabel('Form ID', { exact: true })).toHaveValue('dff_form_fhap_trimmed')
  const shots = process.env.PGMAPS_SHOTS_DIR
  if (shots) await page.screenshot({ path: `${shots}/qgis-form-designer.png`, fullPage: true })
  await button('Edit as text').click()
  await expect(page.getByLabel('Questions', { exact: true })).toHaveValue(
    /type_hab_unit \| Type hab unit \| choice \| Pool, Glide, Riffle, Cascade, Other/,
  )
  await button('Use form').click()
  const waiting = page.waitForEvent('download')
  await button('Save JSON').click()
  const saved = JSON.parse(await readFile(await (await waiting).path(), 'utf8'))
  expect(saved.form.id).toBe('dff_form_fhap_trimmed')
  expect(saved.form.fields).toHaveLength(8)
})
