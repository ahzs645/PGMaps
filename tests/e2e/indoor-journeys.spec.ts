import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { devices, expect, type Page } from '@playwright/test'
import { blockRuleScripts, landingPoint, test } from './indoor-browser'
import { visitorQueries } from '../../src/pages/dev-indoor-maps/visitorQueries.testing'

const campus = resolve(process.env.OPENINDOORMAPS_DIR || '../openindoormaps', 'build/campus/campus.js')
test.skip(!existsSync(campus), 'Requires the pinned indoor visitor')
test.setTimeout(150_000)
test.use({ actionTimeout: 30000, contextOptions: { reducedMotion: 'reduce' } })
test.afterEach(async ({ page }) => {
  expect((await page.pageErrors()).map((error) => error.message)).toEqual([])
})
const path = '/dev/indoor-maps/'
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' })
const fits = async (page: Page) => {
  // A rotated mobile viewport reports its new innerWidth one frame before the app shell resizes.
  await expect
    .poll(
      () => page.evaluate(() => Math.max(document.body.scrollWidth, document.documentElement.scrollWidth) - innerWidth),
      {
        message: 'The whole map must fit after the viewport changes',
      },
    )
    .toBeLessThanOrEqual(0)
}

/** Check what actually leaves the browser. Don't invoke a device's custom protocol from Playwright. */
async function fieldLink(page: Page) {
  await button(page, /· Main menu$/).click()
  const link = page.getByRole('link', { name: 'Open in PGMaps Field' })
  await expect(link).toBeVisible()
  const uri = new URL((await link.getAttribute('href'))!)
  expect(uri.protocol).toBe('pgmaps-field:')
  expect(uri.hostname).toBe('indoor')
  await page.keyboard.press('Escape')
  await expect(link).toHaveCount(0)
  return uri.searchParams
}

for (const phone of [false, true])
  test.describe(phone ? 'phone web' : 'desktop web', () => {
    test.use({
      viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 850 },
      hasTouch: phone,
      isMobile: phone,
      userAgent: async ({ browserName }, provide) => {
        const webkit = browserName === 'webkit'
        const device = phone ? (webkit ? 'iPhone 13' : 'Pixel 7') : webkit ? 'Desktop Safari' : 'Desktop Chrome'
        await provide(devices[device].userAgent)
      },
    })
    for (const [label, query] of [
      ['Find a place', ''],
      ['Destination', '?from=P01'],
    ]) {
      test(label + ' handles the 31 common and difficult searches', async ({ page }) => {
        await page.goto(path + query)
        await expect(page.locator('.scene-viewport')).toHaveAttribute('data-status', 'ready', { timeout: 45000 })
        const field = page.getByRole('textbox', { name: label, exact: true })
        if (phone && (await button(page, 'Show panel').isVisible())) await button(page, 'Show panel').click()
        const list = page.getByTestId('indoor-place-input').filter({ has: field })
        const rows = list.locator('button:not([aria-label="Clear search"]), [role="status"]')
        for (const [terms, expected] of visitorQueries) {
          for (const term of terms) {
            await field.fill(term)
            await expect(rows.first(), term).toContainText(expected)
            if (term === '04-313') {
              await expect(rows).toHaveCount(1)
              await expect(list.getByRole('status')).toHaveCount(query ? 1 : 0)
            }
            if (expected.startsWith('Did you mean')) {
              await expect(rows).toHaveCount(1)
              await expect(field).toHaveValue(term)
            }
            await fits(page)
          }
        }
        await field.fill('bookstore')
        await field.press('Enter')
        await expect(field).toHaveCount(0)
        if (phone && (await button(page, 'Show panel').isVisible())) await button(page, 'Show panel').click()
        await expect(page.getByText('07-240 · Floor 1', { exact: true })).toBeVisible()
      })
    }
    test('switches the simulated building, time and all nine views independently of visitor routes', async ({
      page,
    }) => {
      await page.route('**/__dev_library*', (route) =>
        route.fulfill({ json: { read: '2000-01-01T00:00:00Z', rooms: {} } }),
      )
      await page.route('**/api_hours_grid.php*', (route) => route.abort())
      await page.goto(path + 'live?mode=rooms&scenario=busy&minute=795')
      const map = page.getByTestId('live-map')
      await expect(map).toHaveAttribute('data-ready', 'true', { timeout: 45000 })
      if (phone) await button(page, 'Show panel').click()
      const modes = page.getByRole('group', { name: 'What to show' })
      await expect(modes.getByRole('button')).toHaveCount(9)
      await expect(page.getByText('Simulated.', { exact: true })).toBeVisible()
      const time = page.getByRole('slider', { name: 'Time of day' })
      await expect(time).toHaveValue('795')
      await button(page, 'Library, live').click()
      await expect(page.getByText(/Availability unknown/)).toBeVisible()
      await expect(page.getByRole('link', { name: 'See free times at the library' })).toHaveAttribute(
        'href',
        'https://unbc.libcal.com/reserve/study-rooms',
      )
      await button(page, 'Simulated day').click()
      await time.press('ArrowRight')
      await expect(page).toHaveURL(/minute=800/)
      await page.getByRole('combobox', { name: 'Scenario' }).click()
      await page.getByRole('option', { name: 'Fire alarm' }).click()
      await expect(page).not.toHaveURL(/minute=/)
      await expect(time).toHaveValue('795')
      await page.getByRole('combobox', { name: 'Building' }).click()
      await page.getByRole('option', { name: 'Sport Centre' }).click()
      await expect(map).toHaveAttribute('data-building', 'sport')
      await expect(map).toHaveAttribute('data-floor', '14-2')
      for (const [name, id] of Object.entries({
        Doors: 'doors',
        Rooms: 'rooms',
        Offices: 'offices',
        Building: 'building',
        Cameras: 'cameras',
        People: 'people',
        Safety: 'safety',
        'Work orders': 'work',
        'Live feed': 'feed',
      })) {
        await modes.getByRole('button', { name, exact: true }).click()
        await expect(map).toHaveAttribute('data-mode', id)
        await expect(map).toHaveAttribute('data-ready', 'true')
        await fits(page)
      }
      await expect(page).toHaveURL(/scenario=fire/)
      await expect(page).toHaveURL(/mode=feed/)
      if (phone) {
        const params = await fieldLink(page)
        expect(Object.fromEntries(params)).toMatchObject({
          simulation: '1',
          scenario: 'fire',
          building: 'sport',
          mode: 'feed',
        })
        expect(params.has('from') || params.has('to')).toBe(false)
      }
    })
    test('requires a continuous library slot after the chosen arrival time', async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-07-24T16:00:00Z'))
      await page.route('**/api_hours_grid.php*', (route) => route.abort())
      await page.route('**/__dev_library*', (route) =>
        route.fulfill({
          json: {
            read: '2026-07-24T16:00:00Z',
            from: '2026-07-24',
            to: '2026-07-25',
            rooms: { 11258: [['2026-07-24T09:00', '2026-07-24T09:40']] },
          },
        }),
      )
      await page.goto(path + '?view=study&booking=11258&person=example&accessible=1&arriveIn=10')
      const length = page.getByRole('combobox', { name: 'Room needed for' })
      await expect(length).toBeVisible({ timeout: 45000 })
      await expect(page).toHaveURL(/\?view=study$/)
      const select = async (name: string, option: string) => {
        await page.getByRole('combobox', { name }).click()
        await page.getByRole('option', { name: option, exact: true }).click()
      }
      const map = page.getByTestId('unbc-city-map')
      await expect(map).toHaveAttribute('data-inside', 'true', { timeout: 45000 })
      await expect(map).toHaveAttribute('data-storey', '2')
      await expect(map).toHaveAttribute('data-covered', 'true', { timeout: 45000 })
      await expect(button(page, /Study Room 1 .*05-243/)).toBeVisible()
      // A nearby bike rack or sign cannot take a tap through the floor selector or zoom buttons.
      const markers = map.getByTestId('outdoor-mark')
      await expect
        .poll(
          async () =>
            markers.evaluateAll((buttons) =>
              buttons.flatMap((el) => {
                const r = el.getBoundingClientRect()
                const x = r.x + r.width / 2,
                  y = r.y + r.height / 2
                const parent = el.closest('[data-indoor-map]')!.getBoundingClientRect()
                if (x < parent.left + 12 || y < parent.top + 12 || x > parent.right - 12 || y > parent.bottom - 12)
                  return []
                return el.contains(document.elementFromPoint(x, y)) ? [] : [el.getAttribute('aria-label')]
              }),
            ),
          { timeout: 30000 },
        )
        .toEqual([])
      // The floor replaces campus badges with individual rooms. Check both views.
      await button(page, 'Floor · Floor 2').click()
      await page.getByRole('menuitemradio', { name: 'Campus outdoors' }).click()
      await expect(map).toHaveAttribute('data-inside', 'false')
      const badge = (text: string) => page.getByRole('button', { name: new RegExp('05.*' + text) })
      await expect(badge('1 room free')).toBeVisible({ timeout: 45000 })
      if (phone) await button(page, 'Show panel').click()
      await select('Room needed for', '45 minutes')
      await expect(page.getByText('No listed times cover this visit')).toBeVisible()
      await expect(badge('No matching times')).toBeVisible()
      await select('Room needed for', '30 minutes')
      await select('Arriving', 'In 10 minutes')
      await expect(page.getByText('1 room fits your visit')).toBeVisible()
      await expect(badge('1 room fits')).toBeVisible()
      await button(page, 'Accessible seat').click()
      await expect(badge('No matching times')).toBeVisible()
      await expect(page).toHaveURL(/studyFor=30&arriveIn=10/)
      if (phone) expect((await fieldLink(page)).toString()).toBe('view=study&studyFor=30&arriveIn=10')
      await button(page, 'Accessible seat').click()
      await expect(badge('1 room fits')).toBeVisible()
      await select('Arriving', 'In 15 minutes')
      await expect(page.getByText('No listed times cover this visit')).toBeVisible()
      await expect(badge('No matching times')).toBeVisible()
      await expect(page).toHaveURL(/studyFor=30&arriveIn=15/)
      // A forced availability note should never cover a neighbouring building's hit target.
      const availability = badge('No matching times')
      await expect(availability).toHaveAccessibleName(/05 No matching times Weller Library/)
      const note = availability.getByText('No matching times', { exact: true })
      await expect(note).toBeInViewport({ ratio: 1 })
      await expect
        .poll(async () => {
          const box = (await note.boundingBox())!
          const buttons = map.getByRole('button', { name: /^(Enter building|Explore Building)/ })
          return buttons.evaluateAll(
            (els, box) =>
              els
                .filter((el) => {
                  const rect = el.getBoundingClientRect()
                  const small = rect.height < 24 || rect.width < 24
                  const overlaps =
                    rect.x < box.x + box.width &&
                    rect.right > box.x &&
                    rect.y < box.y + box.height &&
                    rect.bottom > box.y
                  return small || overlaps
                })
                .map((el) => el.getAttribute('aria-label')),
            box,
          )
        })
        .toEqual([])
      await fits(page)
      await page.reload()
      await expect(length).toContainText('30 minutes', { timeout: 45000 })
      await expect(page.getByRole('combobox', { name: 'Arriving' })).toContainText('In 15 minutes')
      await expect(page.getByText('No listed times cover this visit')).toBeVisible()
      await select('Room needed for', 'Any length')
      await expect(page).not.toHaveURL(/studyFor=|arriveIn=/)
      await expect(page.getByText('1 room free now')).toBeVisible()
    })
    test('searches for services and compares real entrance choices', async ({ page }) => {
      // A printed starting point takes precedence over a previous library filter.
      await page.goto(path + '?from=P01&view=study&studyFor=30&arriveIn=10')
      const to = page.getByRole('textbox', { name: 'Destination' })
      await expect(to).toBeVisible({ timeout: 45000 })
      await expect(page).toHaveURL(/\?from=P01$/)
      await to.fill('04-313')
      await expect(page.getByText(/04-313 is a map location only/)).toBeVisible()
      await expect(button(page, /05-313/)).toHaveCount(0)
      await to.press('Enter')
      await expect(to).toHaveValue('04-313')
      await to.fill('07-24O')
      await button(page, 'Did you mean 07-240?').click()
      await expect(to).toHaveValue('07-240')
      await to.fill('Medical Clinic')
      await button(page, /Medical Clinic.*05-161/)
        .first()
        .click()
      if (!phone) await button(page, 'Show route').click()
      await expect(page.getByText('303.0 m · 7 steps')).toBeVisible({ timeout: 45000 })
      await fits(page)
      if (phone) {
        await expect(button(page, 'UNBC campus map · Main menu')).toBeVisible()
        await expect(page.getByText('To Medical Clinic · 05-161', { exact: true }).first()).toBeInViewport()
      } else {
        const legend = page.getByRole('region', { name: 'Legend' })
        await legend.focus()
        await page.keyboard.press('PageDown')
        await expect.poll(() => legend.evaluate((node) => node.scrollTop)).toBeGreaterThan(0)
        await page.keyboard.press('Home')
        await expect.poll(() => legend.evaluate((node) => node.scrollTop)).toBe(0)
      }
      await expect(page.getByText(/Service hours unconfirmed/)).toBeVisible()
      await expect(page.getByRole('link', { name: 'Check service details' })).toHaveAttribute(
        'href',
        'https://www.unbc.ca/medical-clinic',
      )
      const pace = button(page, /Slower walking pace/)
      await pace.click()
      await expect(page.getByText('6 min walk')).toBeVisible()
      await expect(pace).toContainText('48 m/min')
      await expect(button(page, /202 m less outside/)).toContainText('7 min')
      await pace.click()
      await expect(page.getByText('4 min walk')).toBeVisible()
      await expect(button(page, /202 m less outside/)).toContainText(/Door 06-201.*grade/i, { timeout: 20000 })
      await button(page, /202 m less outside/).click()
      await expect(page.getByText('320.7 m · 13 steps')).toBeVisible({ timeout: 30000 })
      await expect(page).toHaveURL(/shelter=1/)
      await expect(page.getByText(/92.6 m outside/).first()).toBeVisible()
      if (phone) {
        const params = await fieldLink(page)
        const route = new URL(page.url()).searchParams
        for (const key of ['from', 'to', 'shelter', 'profile']) {
          expect(params.get(key), key + ' in ' + params + ' from ' + route).toBeTruthy()
          expect(params.get(key)).toBe(route.get(key))
        }
        expect(params.has('simulation')).toBe(false)
        // The menu can open after the map writes the address, before a router render.
        const before = page.url()
        await page.evaluate(() => {
          const url = new URL(location.href)
          url.searchParams.set('at', '2026-07-24T11:30')
          url.searchParams.set('simulation', '1')
          history.replaceState(history.state, '', url)
        })
        const updated = await fieldLink(page)
        expect(updated.get('at')).toBe('2026-07-24T11:30')
        expect(updated.has('simulation')).toBe(false)
        expect(updated.get('to')).toBe(route.get('to'))
        await page.evaluate((url) => history.replaceState(history.state, '', url), before)
      }
      await page.reload()
      await expect(button(page, /18 m shorter/)).toBeVisible({ timeout: 45000 })
      await button(page, /18 m shorter/).click()
      await expect(page.getByText('303.0 m · 7 steps')).toBeVisible({ timeout: 30000 })
      await expect(page).not.toHaveURL(/shelter=/)
    })
    test('checks a washroom detour, shares the selected room and restores the direct walk', async ({ page }) => {
      await page.goto(path + '?from=07-240&to=10-1060&profile=nosteps')
      const check = button(page, 'Washroom on the way')
      await expect(check).toBeVisible({ timeout: 45000 })
      const summary = page.getByText(/^\d+\.\d+ m · \d+ steps$/)
      const original = await summary.innerText()
      const direct = page.url()
      await check.click()
      const dialog = page.getByRole('dialog')
      await button(page, 'Check washrooms').click()
      await expect(dialog).toContainText(/extra.*floor change/, { timeout: 30000 })
      await expect(page).toHaveURL(direct)
      await button(page, 'Add this stop').click()
      await expect(page).toHaveURL(/stop=/, { timeout: 30000 })
      const params = new URL(page.url()).searchParams
      expect(params.get('profile')).toBe('nosteps')
      expect(params.get('stop')).not.toBe('washroom')
      await fits(page)
      await button(page, 'Remove stop').click()
      await expect(page).toHaveURL(direct, { timeout: 30000 })
      await expect(summary).toHaveText(original)
    })
    test('leaves the washroom stop behind when the destination changes', async ({ page }) => {
      test.skip(phone, 'A phone plans the new walk as soon as both ends are known')
      await page.goto(path + '?from=07-240&to=10-1060&profile=nosteps')
      await button(page, 'Washroom on the way').click({ timeout: 45000 })
      await button(page, 'Check washrooms').click()
      await button(page, 'Add this stop').click()
      await expect(page).toHaveURL(/stop=/, { timeout: 30000 })
      await button(page, 'Clear Destination').click()
      await page.getByRole('textbox', { name: 'Destination' }).fill('Medical Clinic')
      await button(page, /Medical Clinic.*05-161/)
        .first()
        .click()
      await button(page, 'Show route').click()
      await expect(page.getByText(/^\d+\.\d+ m · \d+ steps$/)).toBeVisible({ timeout: 30000 })
      await expect(page).toHaveURL(/[?&]to=/)
      await expect(page).not.toHaveURL(/stop=/)
      await expect(button(page, 'Remove stop')).toHaveCount(0)
    })
    test('confirms a sign before replacing the active walk', async ({ page }) => {
      await page.goto(path + '?from=P01&to=07-240&instruction=2')
      await expect(button(page, 'I’m lost')).toBeVisible({ timeout: 45000 })
      await expect(page).toHaveURL(/stepRef=/)
      const link = page.url()
      await button(page, 'Repeat instruction').click()
      await expect(page).toHaveURL(link)
      await button(page, 'I’m lost').click()
      const sign = page.getByRole('textbox', { name: 'Sign number or link' })
      await sign.fill('04-313')
      await button(page, 'Check sign').click()
      await expect(page.getByText(/No verified starting point/)).toBeVisible()
      await sign.fill('06-201')
      await button(page, 'Check sign').click()
      await expect(page.getByText('15.0 m · 55 s · 4 steps')).toBeVisible({ timeout: 30000 })
      await expect(page).toHaveURL(link)
      await fits(page)
      await button(page, 'Start from this sign').click()
      await expect(page.getByText('15.0 m · 4 steps')).toBeVisible({ timeout: 30000 })
      await expect(page).not.toHaveURL(/instruction=|stepRef=/)
      await button(page, phone ? 'Start' : 'Follow steps').click()
      for (let i = 0; i < 3; i++) await button(page, 'Next step').click()
      await expect(page.getByTestId('indoor-maneuver')).toContainText('UNBC Bookstore')
      const outward = new URL(page.url()).searchParams
      await button(page, 'Return to start').click()
      await expect(page).toHaveURL(
        (url) =>
          url.searchParams.get('from') === outward.get('to') && url.searchParams.get('to') === outward.get('from'),
        { timeout: 30000 },
      )
      await expect(page).not.toHaveURL(/instruction=|stepRef=/)
      await fits(page)
    })
  })

test('a changed lift invalidates a stale step and a report only changes this trip on confirmation', async ({
  page,
}) => {
  await page.goto(path + '?from=10-2014&to=10-3012&instruction=3')
  await expect(page.getByTestId('indoor-maneuver')).toContainText('Floor 2 → Floor 3', { timeout: 45000 })
  await expect(page).toHaveURL(/stepRef=/)
  const link = page.url()
  const departure = button(page, 'Preview Floor 2')
  const arrival = button(page, 'Preview Floor 3')
  await expect(arrival).toHaveAttribute('aria-pressed', 'true')
  await departure.click()
  await expect(departure).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(link)
  await arrival.click()
  await expect(arrival).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(link)
  await button(page, 'Report a problem').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Lift 10 West')
  await expect(dialog).not.toContainText(/10-2014|10-3012/)
  const enable = await blockRuleScripts(page)
  await button(page, 'Avoid Lift 10 West this trip').click()
  await expect(dialog).toContainText('Cannot check indoor closures', { timeout: 25000 })
  await expect(dialog).toContainText('Your route is unchanged')
  await expect(button(page, 'Use this route')).toHaveCount(0)
  await expect(page).toHaveURL(link)
  await enable()
  await button(page, 'Avoid Lift 10 West this trip').click()
  await expect(dialog.getByText(/127.5 m/)).toBeVisible({ timeout: 25000 })
  await expect(page).toHaveURL(link)
  await button(page, 'Use this route').click()
  await expect(page).toHaveURL(/out=lift%3ALift\+10\+West/, { timeout: 25000 })
  await expect(page.getByText(/You chose to avoid Lift 10 West.*This adds 80.9 m/)).toBeVisible()
  await button(page, 'Clear trip exclusions').click()
  await expect(page).not.toHaveURL(/out=/, { timeout: 30000 })
  await expect(page.getByText('46.6 m · 6 steps')).toBeVisible()
  await expect(button(page, /Lift 10 West · Floor 2 to Floor 3/)).toBeVisible()
  await page.goto(link + '&out=lift%3ALift+10+West')
  await expect(page.getByText(/The steps changed since this link/)).toBeVisible({ timeout: 45000 })
  await expect(page.getByText(/This link avoids Lift 10 West/)).toBeVisible()
  await expect(button(page, 'Next step')).toHaveCount(0)
  await expect(page).not.toHaveURL(/instruction=|stepRef=/)
})

test('tests saved access rules against the public walks without writing a file', async ({ page }) => {
  await page.goto(path + '?edit=access')
  const check = button(page, 'Check 7 visitor walks')
  await expect(check).toBeEnabled({ timeout: 45000 })
  await check.click()
  await expect(page.getByText('No change', { exact: true })).toHaveCount(7, { timeout: 50000 })
  await expect(page.getByText('Sport Centre · Avoid steps')).toBeVisible()
})

async function visibleLanding(page: Page) {
  const dark = await page.locator('html').evaluate((el) => el.classList.contains('dark'))
  await landingPoint(page.getByTestId('floor-overlay'), dark, true)
}

test.describe('tablet web', () => {
  test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true })
  test('keeps all four map controls clear of directions and restores the sidebar after enlarged text', async ({
    page,
  }) => {
    await page.goto(path + '?from=10-2014&to=10-3012&instruction=3')
    const map = page.getByTestId('unbc-city-map')
    const root = page.locator('html')
    await expect(button(page, 'Preview Floor 3')).toHaveAttribute('aria-pressed', 'true', { timeout: 45000 })
    await expect(map).toHaveAttribute('data-covered', 'true', { timeout: 45000 })
    const sidebar = button(page, 'Hide sidebar')
    await expect(sidebar).toBeVisible()
    const check = async () => {
      await fits(page)
      await visibleLanding(page)
      const trip = page.getByTestId('indoor-trip')
      for (const name of ['Basemap', 'Zoom in', 'Zoom out', 'Reset bearing to north']) {
        const control = map.getByRole('button', { name, exact: true })
        await expect(control).toBeInViewport({ ratio: 1 })
        await expect
          .poll(async () => {
            const card = await trip.boundingBox()
            const box = await control.boundingBox()
            return card && box && card.x + card.width <= box.x
          })
          .toBe(true)
        await control.tap({ trial: true })
      }
      await expect(page).toHaveURL(/instruction=3/)
    }
    await check()
    // The ordinary floor menu must preview the landing, as the two buttons do.
    await button(page, 'Floor · Floor 3').click()
    await page.getByRole('menuitemradio', { name: /^Floor 2/ }).click()
    await expect(button(page, 'Preview Floor 2')).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL(/instruction=3/)
    await button(page, 'Preview Floor 3').tap()
    await expect(map).toHaveAttribute('data-storey', '3')
    await page.setViewportSize({ width: 1024, height: 768 })
    await check()
    await page.setViewportSize({ width: 768, height: 1024 })
    await root.evaluate((el) => (el.style.fontSize = '200%'))
    await expect(sidebar).toBeHidden()
    await check()
    await expect(button(page, 'Next step')).toBeInViewport({ ratio: 1 })
    await root.evaluate((el) => el.style.removeProperty('font-size'))
    await expect(sidebar).toBeVisible()
    await check()
  })
})

test.describe('small landscape screen', () => {
  test.use({ viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true })
  test('keeps the landing clear on a narrow phone, rotation and return from a pan', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto(path + '?from=10-2014&to=10-3012&instruction=3')
    const map = page.getByTestId('unbc-city-map')
    await expect(button(page, 'Preview Floor 3')).toHaveAttribute('aria-pressed', 'true', { timeout: 45000 })
    await expect(map).toHaveAttribute('data-storey', '3')
    await expect(map).toHaveAttribute('data-covered', 'true', { timeout: 45000 })
    await visibleLanding(page)
    for (const width of [568, 640]) {
      await page.setViewportSize({ width, height: 320 })
      await visibleLanding(page)
    }
    await page.mouse.move(460, 180)
    await page.mouse.down()
    await page.mouse.move(540, 175, { steps: 6 })
    await page.mouse.up()
    const back = button(page, 'Back to this step')
    await expect(back).toBeVisible()
    await page.setViewportSize({ width: 568, height: 320 })
    await expect(back).toBeInViewport({ ratio: 1 })
    const edge = (await page.getByTestId('indoor-trip').boundingBox())!
    expect((await back.boundingBox())!.x).toBeGreaterThan(edge.x + edge.width)
    await page.setViewportSize({ width: 320, height: 568 })
    await expect(back).toBeInViewport({ ratio: 1 })
    const go = (await back.boundingBox())!
    const controls = (await page.getByTestId('indoor-trip').boundingBox())!
    expect(go.y + go.height).toBeLessThanOrEqual(controls.y)
    await back.click()
    await expect(back).toHaveCount(0)
    await visibleLanding(page)
  })
  test('dark mode keeps lift controls reachable at twice the normal text size', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.addInitScript(() => localStorage.setItem('theme', 'dark'))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto(path + '?from=10-2014&to=10-3012&instruction=3')
    await expect(button(page, 'Preview Floor 3')).toHaveAttribute('aria-pressed', 'true', { timeout: 45000 })
    await expect(page.getByTestId('unbc-city-map')).toHaveAttribute('data-covered', 'true', { timeout: 45000 })
    const root = page.locator('html')
    await expect(root).toHaveClass(/\bdark\b/)
    await root.evaluate((element) => (element.style.fontSize = '200%'))
    const cards = page.getByRole('group', { name: 'Journey steps' })
    for (const [width, height] of [
      [320, 568],
      [568, 320],
    ]) {
      await page.setViewportSize({ width, height })
      await fits(page)
      await visibleLanding(page)
      for (const id of ['indoor-maneuver', 'indoor-trip']) {
        const card = page.getByTestId(id)
        await expect(card).toBeInViewport({ ratio: 1 })
        expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
      }
      // The cards can scroll vertically. Keyboard focus must bring every action into view.
      const controls = cards.getByRole('button')
      await expect(controls).toHaveCount(8)
      await controls.first().focus()
      for (const control of await controls.all()) {
        await expect(control).toBeFocused()
        await expect(control).toBeInViewport({ ratio: 0.98 })
        await page.keyboard.press('Tab')
      }
    }
    await button(page, 'Report a problem').tap()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const avoid = button(page, 'Avoid Lift 10 West this trip')
    await avoid.tap({ trial: true })
    expect(await avoid.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await button(page, 'Keep current route').tap({ trial: true })
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const maneuver = page.getByTestId('indoor-maneuver')
    const scroll = () => maneuver.evaluate((el) => el.scrollTop)
    await expect.poll(scroll).toBeGreaterThan(0)
    await button(page, 'Repeat instruction').tap()
    await expect(page).toHaveURL(/instruction=3/)
    await expect.poll(scroll).toBe(0)
    await button(page, 'Preview Floor 3').focus()
    await expect.poll(scroll).toBeGreaterThan(0)
    await button(page, 'Next step').tap()
    await expect(page).toHaveURL(/instruction=4/)
    await expect.poll(scroll).toBe(0)
  })
  test('all following controls stay visible and reachable by keyboard', async ({ page }) => {
    await page.goto(path + '?from=10-2014&to=10-3012&instruction=3')
    const repeat = button(page, 'Repeat instruction')
    await expect(repeat).toBeVisible({ timeout: 45000 })
    await button(page, 'Preview Floor 2').click()
    await repeat.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('indoor-maneuver')).toContainText('Lift 10 West')
    await fits(page)
    const trip = (await page.getByTestId('indoor-trip').boundingBox())!
    const maneuver = (await page.getByTestId('indoor-maneuver').boundingBox())!
    expect(trip.y + trip.height).toBeLessThanOrEqual(360)
    expect(maneuver.y + maneuver.height).toBeLessThanOrEqual(trip.y)
    for (const width of [640, 568]) {
      await page.setViewportSize({ width, height: 320 })
      await fits(page)
      await expect(button(page, 'Next step')).toBeInViewport({ ratio: 1 })
      await expect(button(page, 'Preview Floor 3')).toBeInViewport({ ratio: 1 })
      const bounds = await page.getByTestId('indoor-maneuver').boundingBox()
      const controls = await page.getByTestId('indoor-trip').boundingBox()
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(controls!.y)
      expect(controls!.y + controls!.height).toBeLessThanOrEqual(320)
    }
    await button(page, 'Preview Floor 3').tap()
    await expect(button(page, 'Preview Floor 3')).toHaveAttribute('aria-pressed', 'true')
    await repeat.focus()
    await page.keyboard.press('Tab')
    await expect(button(page, 'Report a problem')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})
