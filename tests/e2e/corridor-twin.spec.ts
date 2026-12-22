import { choose } from './styled-select'
import { expect, test, type Page } from '@playwright/test'
import { encode } from 'fast-png'

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce', deviceScaleFactor: 0.5 })
test.setTimeout(90_000)

test.beforeEach(async ({ page }) => {
  // One flat grey tile for imagery and terrain, so nothing here waits on the network.
  const data = new Uint8Array(256 * 256 * 3).fill(128)
  const tile = Buffer.from(encode({ width: 256, height: 256, data, channels: 3 }))
  for (const pattern of ['**/World_Imagery/MapServer/tile/**', '**/elevation-tiles-prod/terrarium/**'])
    await page.route(pattern, (route) => route.fulfill({ contentType: 'image/png', body: tile }))
})

const details = (page: Page) => page.getByRole('complementary', { name: 'Details' })

test('a condition says where it is heading and the clock takes it there', async ({ page }) => {
  await page.goto('/dev/corridor')
  await expect(page.getByRole('heading', { name: 'Coldwater River', level: 1 })).toBeVisible()
  await details(page)
    .getByRole('button', { name: /River in flood Coldwater River near Brookmere/ })
    .first()
    .click()
  await expect(page).toHaveURL(/condition=river/)
  await expect(details(page).getByText('Medium risk').first()).toBeVisible()
  await details(page)
    .getByRole('button', { name: /Reaches high risk in 3 h/ })
    .click()
  await expect(details(page).getByText('High risk', { exact: true }).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).not.toHaveURL(/condition=/)
})

test('an added firebreak changes the outlook in its own branch and can be saved', async ({ page }) => {
  await page.goto('/dev/corridor?condition=fire-5l072&mode=simulate')
  const dock = page.getByRole('group', { name: 'What if' })
  await dock.getByRole('button', { name: 'Firebreak' }).click()
  await expect(dock.getByRole('button', { name: 'Remove Firebreak' })).toBeVisible()
  await page
    .getByRole('radio', { name: '24 h' })
    .or(page.getByRole('button', { name: '24 h' }))
    .click()
  await expect(details(page).getByText(/0\.0 → 1\.\d km/)).toBeVisible()
  await dock.getByRole('button', { name: 'Branch B' }).click()
  await expect(dock.getByRole('button', { name: 'Remove Firebreak' })).toHaveCount(0)
  await dock.getByRole('button', { name: 'Branch A' }).click()
  await details(page).getByRole('button', { name: 'Save' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('Break north of the line')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(dock.getByLabel('Saved simulations')).toBeVisible()
})

test('a session drafts a notice, shows it as a PDF and follows it to legal', async ({ page }) => {
  await page.goto('/dev/corridor?condition=digging-dpr2021-243&page=session')
  await expect(page.getByRole('heading', { name: /Irregular activity, Westcoast 8AL1/ })).toBeVisible()
  await expect(page.getByText(/may not show the dig itself/)).toBeVisible()
  await page.getByRole('button', { name: 'Draft notice' }).click()
  await page.getByRole('button', { name: 'Review PDF' }).click()
  await expect(page.locator('canvas').last()).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download' }).click()
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/)
  await page.getByRole('button', { name: 'Send to legal' }).last().click()
  await expect(page.getByText('With legal').first()).toBeVisible()
})

test('a mission is planned from a condition and flown on the missions page', async ({ page }) => {
  await page.goto('/dev/corridor?condition=slope')
  await details(page).getByRole('button', { name: 'Plan a mission' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('textbox').first()).toHaveValue(/slope stability/i)
  await choose(dialog.getByLabel('Lead'), { index: 1 })
  await dialog.getByRole('button', { name: 'Schedule mission' }).click()
  await page.getByRole('button', { name: 'Missions', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Missions', level: 1 })).toBeVisible()
  await expect(page.getByText(/simulated/).first()).toBeVisible()
})

test('ask shows the statement it ran and refuses what it does not hold', async ({ page }) => {
  await page.goto('/dev/corridor?page=ask')
  const box = page.getByRole('textbox').first()
  await box.fill('How high will the river go?')
  await box.press('Enter')
  await expect(page.getByText(/select flow where place = 'coldwater'/)).toBeVisible()
  await box.fill('Who won the hockey game?')
  await box.press('Enter')
  await expect(page.getByText(/none of these words/)).toBeVisible()
})

test('risk opens a record, and an acknowledged one leaves the open list', async ({ page }) => {
  await page.goto('/dev/corridor?page=risk')
  await expect(page.getByRole('heading', { name: 'Risk', level: 1 })).toBeVisible()
  await page
    .getByRole('button', { name: /^Slope stability/ })
    .first()
    .click()
  const drawer = page.getByRole('dialog').or(page.getByRole('complementary')).filter({ hasText: 'Slope stability' })
  await drawer.getByRole('button', { name: 'Acknowledge' }).click()
  await expect(drawer.getByText('Acknowledged').first()).toBeVisible()
})

test('every place, page and older view opens without an error', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  for (const query of [
    'page=weather',
    'page=ground',
    'page=vegetation&site=shuswap',
    'site=shelley&condition=rupture',
    'site=shelley-2024',
    'site=beaverley',
    'page=vegetation&site=beaverley',
    'site=mcbride',
    'site=mcbride-2021',
    'page=vegetation&site=mcbride-2021',
    'page=vegetation&site=mcbride-2023',
    'page=ground&site=mcbride-2023',
  ]) {
    await page.goto('/dev/corridor?' + query)
    await expect(details(page)).toBeVisible()
  }
  await page.goto('/dev/corridor?view=mcbride')
  await expect(page.getByRole('combobox', { name: 'Corridor view' })).toBeVisible()
  expect(errors).toEqual([])
})

/** The deck.gl layers on the map by id, with how many things each draws. */
const models = (page: Page) =>
  page.evaluate(() => {
    const element = document.querySelector('.maplibregl-map')
    if (!element) return {}
    const key = Object.keys(element).find((name) => name.startsWith('__reactFiber$'))!
    type Deck = { __deck?: { props: { layers: { id: string; props: { data: unknown[] } }[] } }; getLayer?: unknown }
    type Hook = { memoizedState?: Deck; next?: Hook }
    type Fiber = { memoizedState?: Hook; return?: Fiber }
    for (let node = (element as unknown as Record<string, Fiber | undefined>)[key]; node; node = node.return)
      for (let hook = node.memoizedState; hook; hook = hook.next)
        if (typeof hook.memoizedState?.getLayer === 'function')
          return Object.fromEntries(
            (hook.memoizedState.__deck?.props.layers ?? []).map((layer) => [layer.id, layer.props.data.length]),
          )
    return {}
  })

test('pipes, towers and vehicles stand on the map and can be switched off', async ({ page }) => {
  await page.goto('/dev/corridor?site=coldwater')
  await expect
    .poll(async () => Object.keys(await models(page)), { timeout: 40_000 })
    .toEqual(
      expect.arrayContaining([
        'pipe-trans-mountain',
        'towers-5L82-0',
        'wires-5L82',
        'vehicle-drone',
        'vehicle-excavator',
      ]),
    )
  await page.getByRole('button', { name: 'Layers' }).click()
  await page.getByRole('checkbox', { name: '3D models' }).uncheck()
  await expect.poll(async () => Object.keys(await models(page))).toEqual([])
})

test('the line studies are places, and a line is walked tower by tower', async ({ page }) => {
  test.slow() // two WebGL scenes and a flight, on a software renderer
  await page.goto('/dev/corridor')
  await page.getByRole('button', { name: 'Coldwater River', exact: true }).click()
  const list = page.getByRole('dialog', { name: 'Regions and assets' })
  await expect(list.getByRole('link')).toHaveCount(0)
  for (const name of ['McBride line', 'LiDAR spans, 2021', 'Teare Creek fire, 2023'])
    await expect(list.getByRole('button', { name }).first()).toBeVisible()
  await list.getByRole('button', { name: /^Beaverley line \d+ km/ }).click()
  await details(page).getByRole('button', { name: 'Inspect it tower by tower' }).click()
  await expect(details(page).getByText('Tower 1 of 25')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Previous tower' })).toBeDisabled()
  await page.getByRole('button', { name: 'Next tower' }).click()
  await expect(page).toHaveURL(/tower=beaverley%3A1/)
  await expect(details(page).getByRole('slider', { name: /T-2 to T-3: least clearance 8\.7 m/ })).toBeVisible()
  await expect.poll(() => models(page), { timeout: 40_000 }).toMatchObject({ gaps: 48 })
  await page.getByRole('checkbox', { name: /measured gaps/ }).uncheck()
  await expect.poll(async () => Object.keys(await models(page))).not.toContain('gaps')
  await page.getByRole('button', { name: 'Fly the line' }).click()
  await expect(details(page).getByRole('heading', { name: 'T-3' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Stop flying' }).click()
  await page.getByRole('button', { name: '3D parts' }).click()
  const parts = page.getByRole('dialog')
  await expect(parts.locator('canvas')).toBeVisible({ timeout: 30_000 })
  await parts.getByRole('button', { name: 'Full span' }).click()
  const download = page.waitForEvent('download')
  await parts.getByRole('button', { name: /Export visible parts/ }).click()
  expect((await download).suggestedFilename()).toMatch(/^beaverley-T-\d+-span\.glb$/)
  await parts.getByRole('button', { name: 'Close 3D parts' }).click()
  await page.getByRole('button', { name: 'Close tower' }).click()
  await expect(details(page).getByText('Asset 7 of 10')).toBeVisible()
  await page.getByRole('button', { name: 'Next asset' }).click()
  await expect(details(page).getByText('Asset 8 of 10')).toBeVisible()
})

test('a satellite pass moves the clock and the final edge can be hidden', async ({ page }) => {
  await page.goto('/dev/corridor?condition=fire-teare-creek')
  await details(page)
    .getByRole('button', { name: /May 6.* 9$/ })
    .click()
  await expect(details(page).getByText('Satellite passes')).toBeVisible()
  await expect(page.getByText(/In 1[0-9] h/i).first()).toBeVisible()
  await page.getByRole('button', { name: 'Layers' }).click()
  const edge = page.getByRole('checkbox', { name: 'Final edge, 12 May 2023' })
  await expect(edge).toBeChecked()
  await edge.uncheck()
  await expect(edge).not.toBeChecked()
})

test('a phone opens a condition as a sheet and never scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/dev/corridor')
  await expect(details(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await details(page)
    .getByRole('button', { name: /Slope stability/ })
    .first()
    .click()
  await expect(details(page).getByRole('heading', { name: 'Slope stability' })).toBeVisible()
  await page.getByRole('button', { name: 'Show map' }).click()
  await expect(details(page)).toHaveCount(0)
  for (const name of ['risk', 'missions', 'ask', 'session&condition=slope']) {
    await page.goto('/dev/corridor?page=' + name)
    await expect(page.locator('main .tw-page, main .tw-missions, main .tw-session').first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})
