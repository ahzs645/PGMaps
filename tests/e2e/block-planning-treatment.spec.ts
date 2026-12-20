import { test, expect, type Page } from '@playwright/test'

async function openStand(page: Page) {
  await page.getByTestId('block-planning-trend').waitFor({ timeout: 150_000 })
  await page.getByRole('tab', { name: 'Schedules' }).click()
  const section = page.getByTestId('stand-dynamics')
  await section.getByRole('button', { name: /^Stand dynamics/ }).click()
  return section
}

test('a linked treatment changes the effective patch year, follows schedule offsets and survives reopening', async ({
  page,
}) => {
  test.setTimeout(400_000)
  await page.setViewportSize({ width: 1440, height: 950 })
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto('/dev/forestry/block-planning?interface=guided', { waitUntil: 'commit' })
  await page.getByTestId('block-planning-start').getByRole('button', { name: 'Open the sample' }).click()

  const stand = await openStand(page)
  const edit = stand.getByRole('button', { name: 'Treatment package' })
  await edit.click()
  const dialog = page.getByRole('dialog', { name: 'Treatment package' })
  await dialog.getByRole('button', { name: 'Shelterwood', exact: true }).click()
  await expect(dialog).not.toContainText(/example|illustrative/i)
  await expect(dialog.getByRole('button', { name: 'Treatment settings' })).toBeVisible()
  await expect(dialog).toContainText('Patch year · 2056')
  await dialog.getByRole('button', { name: 'Save package' }).click()
  const timing = page.getByTestId('block-planning-timing')
  await expect(timing.getByLabel('Year Proposed cuts Block 1')).toHaveValue('2056')
  await expect(timing.getByLabel('Year Deferred 10 years cuts Block 1')).toHaveAttribute('placeholder', '2066')
  await expect(stand).toContainText('75.0')
  await edit.click()
  await dialog.getByRole('spinbutton', { name: 'First year' }).fill('2050')
  await expect(dialog).toContainText('All activities deferred')
  await dialog.getByRole('button', { name: 'Save package' }).click()
  await expect(stand).toContainText('All activities deferred')
  // The browser saves the plan after 400 ms. Wait for the actual stored year before navigation.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open('pgmaps-block-planning')
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => reject(request.error)
        })
        try {
          return await new Promise<number | null>((resolve, reject) => {
            const request = db.transaction('plans').objectStore('plans').get('current')
            request.onsuccess = () => resolve(request.result?.schedules?.[1]?.entries?.['block-1']?.year ?? null)
            request.onerror = () => reject(request.error)
          })
        } finally {
          db.close()
        }
      }),
    )
    .toBe(2080)
  await page.reload({ waitUntil: 'commit' })
  const reopened = await openStand(page)
  await expect(reopened).toContainText('All activities deferred')
  await expect(reopened).toContainText('2080')
})
