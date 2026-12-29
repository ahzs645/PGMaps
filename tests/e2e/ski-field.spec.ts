import { expect, test } from '@playwright/test'
import { skiMapPath, type FieldSkiMessage } from '../../src/pages/dev-ski-hills/fieldMap'

test.use({ viewport: { width: 402, height: 722 }, hasTouch: true, isMobile: true })

test('the Field map preserves selection, offers a route to Field and keeps the ride in the same view', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const messages: FieldSkiMessage[] = []
  await page.exposeFunction('receiveSkiMessage', (data: string) => messages.push(JSON.parse(data)))
  await page.addInitScript(() => {
    const host = window as Window & typeof globalThis & { receiveSkiMessage(data: string): void }
    Object.assign(window, { ReactNativeWebView: { postMessage: (data: string) => host.receiveSkiMessage(data) } })
  })

  const selected = { hill: 'revelstoke', item: 'critical-path' } as const
  await page.goto(skiMapPath(selected))
  await expect(page.getByTestId('ski-view-toggle')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Main menu' })).toHaveCount(0)
  await expect.poll(() => messages).toContainEqual({ type: 'ski-selection', ...selected })
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect.poll(() => messages.some((m) => m.type === 'ski-selection' && m.item !== selected.item)).toBe(true)

  await page.goto(skiMapPath({ hill: 'hart' }, 'plan'))
  const save = page.getByRole('button', { name: 'Save to Field library' })
  await expect(page.getByRole('button', { name: 'Close the route planner' })).toBeVisible()
  await save.click()
  await expect
    .poll(() => messages.find((m) => m.type === 'ski-save-route'))
    .toMatchObject({
      hill: 'hart',
      route: { kind: 'route', title: 'Hart Ski Hill: Summit lift to Base', geometry: { type: 'LineString' } },
    })
  await page.getByRole('button', { name: 'Ride this route' }).click()
  await expect(page.getByRole('button', { name: 'Ride settings', exact: true })).toBeEnabled({ timeout: 40_000 })
  await expect(page).toHaveURL(/show=ride/)
  expect(page.context().pages()).toHaveLength(1)
})

test('opening the same URL in a browser keeps the site navigation', async ({ page }) => {
  await page.goto(skiMapPath({ hill: 'hart' }))
  await expect(page.getByRole('button', { name: 'Main menu' })).toBeVisible()
  await expect(page.getByTestId('ski-view-toggle')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save to Field library' })).toHaveCount(0)
})

test('the Field web view does not offer a sign file it cannot save', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { ReactNativeWebView: { postMessage: () => {} } })
  })
  await page.route('https://**', (route) => route.abort())
  await page.goto(skiMapPath({ hill: 'troll' }) + '&show=trail')
  const map = page.getByTestId('ski-trail-map')
  await expect(map).toHaveAttribute('data-picture', 'hill', { timeout: 30_000 })
  await map.getByRole('button', { name: 'Tour, picture and full view' }).click()
  await expect(page.getByRole('menuitem', { name: /Export trail map/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await map.getByText('Sign', { exact: true }).click()
  await expect(map.getByLabel('Look from')).toBeVisible()
  for (const name of ['Export', 'Edit sign'])
    await expect(map.getByRole('button', { name, exact: true })).toHaveCount(0)
})
