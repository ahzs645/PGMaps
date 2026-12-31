import { expect, test, type Page } from '@playwright/test'
import theme from '../fixtures/arcer-workspace-theme.json' with { type: 'json' }

test.use({ serviceWorkers: 'block', colorScheme: 'light', viewport: { width: 1512, height: 982 } })
test.setTimeout(120_000)

const link = 'https://projects.ahmadjalil.com/arcer/'
const manifest = `${link}theme.json`
const savedKey = 'pgmaps-road-workspace-theme-v1'

async function chooser(page: Page) {
  await page.locator('[data-command="chooseInterface"]:visible').first().click()
  const dialog = page.getByRole('dialog', { name: 'Choose your workspace' })
  await expect(dialog).toBeVisible()
  return dialog
}

test.beforeEach(async ({ page }) => {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.route(manifest, (route) => route.fulfill({ json: theme }))
})

test('Arcer connects desktop controls to live commands, panels and station rows', async ({ page }, info) => {
  const site = { light: { primary: '#5c0f99' }, dark: { primary: '#ffff00' }, radius: 16 }
  await page.addInitScript((site) => localStorage.setItem('pgmaps-interface-colours-v1', JSON.stringify(site)), site)
  const query = new URLSearchParams({ interface: 'ribbon', workspaceTheme: link, example: 'training' })
  await page.goto(`/dev/forestry/road-design?${query}`)
  const workspace = page.getByTestId('road-workspace')
  const title = workspace.locator('.lp-pro-titlebar')
  const tabs = workspace.getByRole('tablist', { name: 'Ribbon tabs' })
  const plan = page.getByTestId('road-plan-view')
  await expect(title).toHaveCSS('background-color', 'rgb(239, 240, 241)')
  await expect(title.getByRole('group', { name: 'Quick access' })).toBeVisible()
  await expect(title.getByRole('button', { name: 'Find tools' })).toHaveText(/Command Search/)
  await expect(workspace).toHaveCSS('background-color', 'rgb(249, 249, 249)')
  await expect(workspace.getByRole('heading', { name: 'Road summary' })).toBeVisible()
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true')
  expect((await title.boundingBox())!.height).toBe(32)
  const top = (await plan.boundingBox())!.y
  for (const name of ['Terrain', 'Section', 'Engineering', 'Review', 'View', 'Road']) {
    await tabs.getByRole('tab', { name, exact: true }).click()
    await expect(tabs.getByRole('tab', { name, exact: true })).toHaveAttribute('aria-selected', 'true')
    expect((await plan.boundingBox())!.y).toBeCloseTo(top, 0)
  }
  await page.keyboard.press('Alt+q')
  const search = page.getByRole('dialog', { name: 'Find ribbon tools' })
  await expect(search).toBeVisible()
  await expect(search).toHaveCSS('--radius', '0.25rem')
  await page.keyboard.press('Escape')
  await expect(search).toBeHidden()
  await page.getByRole('button', { name: 'All settings', exact: true }).click()
  await expect(workspace.locator('.lp-task-heading')).toBeVisible()
  await page.getByRole('button', { name: 'Close settings', exact: true }).click()
  await page.getByRole('combobox', { name: 'Road detail view' }).click()
  await page.getByRole('option', { name: 'Stations', exact: true }).click()
  const table = page.getByRole('region', { name: 'Station table', exact: true })
  const row = table.getByRole('button', { name: 'Select station 20.0', exact: true })
  await row.click()
  await expect(table.locator('tbody tr[aria-selected=true]')).toContainText('0+020')
  await expect(table.locator('thead th').first()).toHaveCSS('background-color', 'rgb(235, 235, 235)')
  await expect(table.locator('tbody tr[aria-selected=true]')).toHaveCSS('color', 'rgb(26, 26, 26)')
  await page.screenshot({ path: info.outputPath('pro-stations.png') })
  const dialog = await chooser(page)
  await dialog.getByRole('button', { name: 'Use site theme' }).click()
  await expect(title).toHaveCount(0)
  await expect(workspace).toHaveCSS('--radius', '1rem')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pgmaps-interface-colours-v1')!))).toEqual(site)
  await dialog.getByRole('button', { name: 'Close interface chooser' }).click()
  await expect(table.locator('tbody tr[aria-selected=true]')).toContainText('0+020')
})

test('a pasted page link follows the tool through layouts, palettes and offline reloads', async ({ page }) => {
  let requested = 0
  page.on('request', (request) => {
    if (request.url() === manifest) requested++
  })
  await page.goto('/dev/forestry/road-design?example=training&interface=ribbon')
  const workspace = page.getByTestId('road-workspace')
  const map = page.getByTestId('road-plan-view')
  const scope = page.locator('[data-workspace-theme="Arcer"]')
  const root = page.locator('html')
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true')
  const siteRadius = await root.evaluate((node) => getComputedStyle(node).getPropertyValue('--radius'))
  const canvas = await map.locator('canvas.maplibregl-canvas').elementHandle()
  const dialog = await chooser(page)
  expect(requested).toBe(0)
  const input = dialog.getByLabel('Workspace theme', { exact: true })
  await input.fill('project.ahmadjalil.com/arcer')
  await input.press('Enter')
  await expect(scope).toBeAttached()
  await expect(dialog.getByRole('status')).toContainText('Arcer')
  await expect(root).toHaveCSS('--radius', siteRadius)
  await expect(workspace).toHaveCSS('--radius', '0.25rem')
  await expect(workspace.locator('.geo-toolkit').first()).toHaveCSS('--radius', '0.25rem')
  await expect(dialog.getByRole('button', { name: 'Load theme' })).toHaveCSS('background-color', 'rgb(0, 94, 169)')
  expect(await canvas!.evaluate((element) => element.isConnected)).toBe(true)
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).link, savedKey)).toBe(link)
  expect(await page.evaluate(() => localStorage.getItem('pgmaps-interface-colours-v1'))).toBeNull()

  await input.fill('https://themes.example.org/broken/')
  await page.route('https://themes.example.org/broken/theme.json', (route) =>
    route.fulfill({ json: { css: 'invalid' } }),
  )
  await dialog.getByRole('button', { name: 'Load theme' }).click()
  await expect(dialog.getByRole('alert')).toContainText('valid PGMaps')
  await expect(scope).toBeAttached()
  await dialog.getByRole('button', { name: 'Open Guided mode' }).click()
  await expect(workspace).toHaveAttribute('data-interface', 'workbench')
  await expect(workspace).toHaveCSS('--radius', '0.25rem')
  await page.getByRole('button', { name: 'Toggle theme', exact: true }).click()
  await page.getByRole('button', { name: 'Branding', exact: true }).click()
  const branding = page.getByRole('dialog', { name: 'Branding', exact: true })
  await expect(branding).toBeVisible()
  await expect(branding).toHaveCSS('--radius', '0.25rem')
  await page.keyboard.press('Escape')
  await expect(branding).toBeHidden()
  const darkDialog = await chooser(page)
  await expect(darkDialog.getByRole('button', { name: 'Load theme' })).toHaveCSS(
    'background-color',
    'rgb(106, 182, 246)',
  )

  await page.route(manifest, (route) => route.abort())
  await page.reload()
  await expect(scope).toBeAttached()
  const offlineDialog = await chooser(page)
  await expect(offlineDialog.getByRole('alert')).toContainText('Using the saved colours')
  await offlineDialog.getByRole('button', { name: 'Use site theme' }).click()
  await expect(scope).toHaveCount(0)
  await expect(workspace).toHaveCSS('--radius', siteRadius)
  expect(await page.evaluate((key) => localStorage.getItem(key), savedKey)).toBeNull()
})

test('the Arcer launch link previews without changing preferences until kept and leaves other tools alone', async ({
  page,
}) => {
  const query = new URLSearchParams({ workspaceTheme: link, example: 'training', interface: 'ribbon' })
  await page.goto(`/dev/forestry/roads?${query}#plan`)
  const scope = page.locator('[data-workspace-theme="Arcer"]')
  await expect(scope).toBeAttached()
  expect(await page.evaluate((key) => localStorage.getItem(key), savedKey)).toBeNull()
  const dialog = await chooser(page)
  await expect(dialog.getByLabel('Workspace theme', { exact: true })).toHaveValue(link)
  await page.setViewportSize({ width: 320, height: 568 })
  await expect.poll(() => dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: test.info().outputPath('theme-narrow.png') })
  await dialog.getByRole('button', { name: 'Keep for this tool' }).click()
  const url = new URL(page.url())
  expect(url.searchParams.has('workspaceTheme')).toBe(false)
  expect(url.searchParams.get('interface')).toBe('ribbon')
  expect(url.searchParams.get('example')).toBe('training')
  expect(url.hash).toBe('#plan')
  expect(await page.evaluate((key) => localStorage.getItem(key), savedKey)).toContain(link)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/dev/forestry/visual-quality')
  await expect(page.locator('.lp-workspace').first()).toBeVisible()
  await expect(scope).toHaveCount(0)
  await page.goto(`/dev/forestry/visual-quality?workspaceTheme=${encodeURIComponent(link)}`)
  await expect(scope.locator('.lp-workspace').first()).toHaveCSS('--radius', '0.25rem')
})

test('an external shared address needs an explicit load and reset cancels a pending request', async ({ page }) => {
  const external = 'https://themes.example.org/preview/'
  let sent = false
  let release: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(`${external}theme.json`, async (route) => {
    sent = true
    await hold
    await route.fulfill({ json: theme })
  })
  await page.goto(`/dev/forestry/road-design?workspaceTheme=${encodeURIComponent(external)}&example=training`)
  const dialog = await chooser(page)
  await expect(dialog.getByLabel('Workspace theme', { exact: true })).toHaveValue(external)
  expect(sent).toBe(false)
  await dialog.getByRole('button', { name: 'Load theme' }).click()
  await expect.poll(() => sent).toBe(true)
  await dialog.getByRole('button', { name: 'Use site theme' }).click()
  release!()
  await expect(dialog.getByLabel('Workspace theme', { exact: true })).toHaveValue('')
  await expect(page.locator('[data-workspace-theme]')).toHaveCount(0)
  expect(new URL(page.url()).searchParams.has('workspaceTheme')).toBe(false)
  expect(await page.evaluate((key) => localStorage.getItem(key), savedKey)).toBeNull()
})
