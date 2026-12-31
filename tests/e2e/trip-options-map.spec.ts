import { expect, test, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { sampleTrip } from '../../src/lib/tripOptions/sample'

const GUIDES = [
  { id: 'lakes', title: 'The lakes', file: 'pages/Lakes.html' },
  { id: 'notes', title: 'Notes', file: 'Notes.md' },
]

/** A trip opens on what it is for. The rest of the page is behind its back arrow. */
const plan = (page: Page) => page.getByRole('button', { name: 'Plan the trip' }).click()

test('a place, an hour and a line are found on the map from their rows', async ({ page }) => {
  test.setTimeout(60000)
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).click()
  await plan(page)
  const marked = page.getByTestId('marked')

  await page.getByRole('tab', { name: 'Places' }).click()
  await page.getByLabel('Area').click()
  await page.getByRole('option', { name: 'Barkerville and Bowron' }).click()
  const place = page.getByTestId('place-barkerville')
  await place.click()
  await expect(place).toHaveAttribute('aria-pressed', 'true')
  await expect(marked).toContainText('Barkerville')
  await expect(page.getByRole('button', { name: /^Day 2/ })).toBeVisible()
  // A second click lets go of it. The pointer is still on the row, so the ring stays without its name.
  await place.click()
  await expect(place).toHaveAttribute('aria-pressed', 'false')
  await expect(marked).not.toContainText('Barkerville')

  await place.click()
  await page.getByRole('button', { name: /^Day 2/ }).click()
  await expect(page).toHaveURL(/view=days&day=2/)
  // The legend names what this day draws, and follows to the next view.
  const legend = page.getByRole('group', { name: 'Legend' })
  await expect(legend).toContainText('Place, in the order of the day')
  const hour = page.getByRole('button', { name: /Walk the historic town/ })
  await hour.click()
  await expect(hour).toHaveAttribute('aria-pressed', 'true')
  await expect(marked).toContainText('Barkerville')

  await page.getByRole('tab', { name: 'Travel' }).click()
  await page.getByRole('button', { name: 'Shuttle bus', exact: true }).first().click()
  await expect(page).toHaveURL(/line=Shuttle/)
  await expect(legend).toContainText('Shuttle bus')
  await expect(legend).not.toContainText('in the order of the day')
  await page.getByTestId('line').getByRole('button', { name: 'Wells bus stop' }).click()
  await expect(page.getByTestId('station')).toBeVisible()

  await page.getByRole('button', { name: 'Total: open the receipt' }).click()
  await page.getByRole('button', { name: 'Lodging', exact: true }).click()
  await page
    .getByRole('button', { name: /Two nights/ })
    .first()
    .click()
  await expect(page).toHaveURL(/decision=stay/)
})

test('what the trip is for is listed by city, and what shows is chosen', async ({ page }) => {
  test.setTimeout(60000)
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).click()
  const groups = page.getByTestId('to-do-group')
  await expect(groups.first()).toBeVisible()
  await expect(groups.filter({ hasText: 'Barkerville' })).not.toHaveCount(0)
  await page.getByTestId('to-do-barkerville').click()
  await expect(page.getByTestId('marked')).toContainText('Barkerville')

  // One city at a time, in the list and on the map.
  const pins = page.locator('.maplibregl-marker')
  await page.getByTestId('to-do-barkerville').click()
  const all = await pins.count()
  await page.getByLabel('Area').click()
  await page.getByRole('option', { name: /^Barkerville/ }).click()
  await expect(groups).toHaveCount(1)
  await expect.poll(() => pins.count()).toBeLessThan(all)

  // Nothing else is on the page, and a day opened from it stands alone.
  const tabs = page.getByRole('tab')
  const figures = page.getByLabel('The plan now')
  await expect(tabs).toHaveCount(0)
  await expect(figures).toHaveCount(0)
  await page.getByRole('button', { name: 'Barkerville: open day 2' }).click()
  await expect(page.getByTestId('day-2')).toBeVisible()
  await expect(page.getByTestId('day-1')).toHaveCount(0)
  await expect(tabs).toHaveCount(0)
  await page.getByRole('button', { name: 'What we’ll do' }).click()
  await expect(groups).toHaveCount(1)
  await page.getByLabel('Area').click()
  await page.getByRole('option', { name: 'All areas' }).click()
  await expect(groups).not.toHaveCount(1)

  // The routes go and come back from the button on the map, and the legend follows.
  const legend = page.getByRole('group', { name: 'Legend' })
  await expect(legend).toContainText('Car')
  await page.getByRole('button', { name: /layers/i }).click()
  await page.getByRole('checkbox', { name: 'Other rides' }).click()
  await expect(legend).not.toContainText('Car')
  await page.keyboard.press('Escape')

  await plan(page)
  await page.getByRole('button', { name: 'Trip settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Trip settings' })
  await settings.getByRole('tab', { name: 'Display' }).click()
  await expect(settings.getByRole('checkbox', { name: 'Other rides' })).not.toBeChecked()
  await settings.getByRole('checkbox', { name: 'Paid so far' }).click()
  await settings.getByRole('checkbox', { name: 'A day' }).click()
  await page.keyboard.press('Escape')
  await expect(page).not.toHaveURL(/settings=/)
  // Kept in this browser.
  await page.reload()
  await expect(figures).toContainText('Paid so far')
  await expect(figures).not.toContainText('A day')
  await page.getByRole('button', { name: /^What we’ll do/ }).click()
  await expect(groups.first()).toBeVisible()
  await expect(tabs).toHaveCount(0)
})

test('the lines of a city are fetched once, and the trip is in the one list', async ({ page }) => {
  test.setTimeout(60000)
  let asked = 0
  await page.route('https://ovp.dresel.systems/**', async (route) => {
    asked++
    const [south, west] = /\((-?[\d.]+),(-?[\d.]+),/
      .exec(decodeURIComponent(route.request().postData() ?? ''))!
      .slice(1)
    const id = asked
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        elements: [
          {
            type: 'relation',
            id,
            tags: { route: 'train', ref: 'A', colour: '#ff0000', name: 'Line A' },
            members: [{ type: 'way', ref: id, role: '' }],
          },
          {
            type: 'way',
            id,
            geometry: [
              { lat: +south, lon: +west },
              { lat: +south + 0.25, lon: +west + 0.25 },
            ],
          },
        ],
      },
    })
  })
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).click()
  await page.getByTestId('to-do-barkerville').click()
  expect(asked).toBe(0)
  const transit = page.getByRole('button', { name: 'Transit', exact: true })
  await transit.click()
  // Nobody is asked until somebody presses for it.
  const get = page.getByRole('button', { name: 'Get the lines of this area' })
  await expect(get).toBeVisible()
  expect(asked).toBe(0)
  await get.click()
  await expect.poll(() => asked).toBeGreaterThan(0)
  await expect(page.getByText('Loading lines…')).toHaveCount(0)
  const once = asked
  await transit.click()
  await transit.click()
  await expect(transit).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(1000)
  expect(asked).toBe(once)

  await plan(page)
  await page.getByRole('button', { name: 'All trips' }).click()
  await expect(page).toHaveURL(/\/trips$/)
  await page.getByRole('button', { name: /With options, prices and bookings/ }).click()
  await expect(page.getByTestId('to-do-group').first()).toBeVisible()
})

test('exploring shows every place by what it is, with those near by', async ({ page }) => {
  test.setTimeout(60000)
  let asked = 0
  // A few kinds of place in every square.
  await page.route('https://ovp.dresel.systems/**', async (route) => {
    const [south, west] = /\((-?[\d.]+),(-?[\d.]+),/
      .exec(decodeURIComponent(route.request().postData() ?? ''))!
      .slice(1)
    const id = ++asked
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        elements: Object.entries({
          museum: 'Museum',
          viewpoint: 'Lookout',
          zoo: 'Zoo',
          attraction: 'Old mill',
        }).map(([tourism, name], index) => ({
          type: 'node',
          id: id * 10 + index,
          lat: +south + 0.05,
          lon: +west + 0.02 * (index + 1),
          tags: { name: `${name} ${id}`, tourism, wikidata: `Q${id}${index}` },
        })),
      },
    })
  })
  await page.route('https://www.wikidata.org/**', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { claims: { P18: [{ rank: 'normal', mainsnak: { datavalue: { value: 'Mill.jpg' } } }] } },
    }),
  )
  await page.route('https://commons.wikimedia.org/**', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        query: {
          pages: [
            {
              imageinfo: [
                {
                  thumburl: 'https://thumb.wikimedia.org/Mill.jpg',
                  descriptionurl: 'https://commons.wikimedia.org/wiki/File:Mill.jpg',
                  extmetadata: {
                    Artist: { value: '<a href="//x">A. Photographer</a>' },
                    LicenseShortName: { value: 'CC BY-SA 4.0' },
                  },
                },
              ],
            },
          ],
        },
      },
    }),
  )
  await page.route('https://thumb.wikimedia.org/**', (route) => route.fulfill({ status: 404, body: '' }))
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).click()
  await page.getByTestId('to-do-group').first().waitFor()
  expect(asked).toBe(0)
  await page.getByRole('button', { name: 'Explore', exact: true }).click()
  await expect(page).toHaveURL(/explore=1/)
  const groups = page.getByTestId('explore-group')
  await expect(groups.first()).toBeVisible()
  await expect(page.getByText(/^Day \d/)).toHaveCount(0)

  // A category is turned off in the list and on the map alike.
  const kinds = page.getByRole('group', { name: 'Categories' }).getByRole('button')
  const count = await groups.count()
  await kinds.first().click()
  await expect(groups).toHaveCount(count - 1)
  await kinds.first().click()
  await expect(groups).toHaveCount(count)

  // Going to one offers to fetch what is round it, and it stays loaded.
  await page.getByTestId('explore-barkerville').click()
  const get = page.getByRole('button', { name: 'Get places near by for this area' })
  await expect(get).toBeVisible()
  await page.waitForTimeout(1200)
  expect(asked).toBe(0)
  await get.click()
  await expect.poll(() => asked).toBeGreaterThan(0)
  await expect(kinds.filter({ hasText: 'Museum' })).toBeVisible()
  await expect(page.getByText('Loading places…')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Google Maps' })).toHaveAttribute('href', /maps\/search\/Barkerville/)
  await page.getByRole('button', { name: /^More about Barkerville/ }).click()
  await expect(page.getByRole('menuitem', { name: 'Photos' })).toHaveAttribute('href', /google\.com\/search/)
  await expect(page.getByRole('menuitem', { name: 'Wikipedia' })).toHaveAttribute('target', '_blank')
  await page.keyboard.press('Escape')
  const legend = page.getByRole('group', { name: 'Legend' })
  await expect(legend).toContainText('Near by, not in the trip')
  // The chips are one row until they are opened out.
  const chips = page.getByRole('group', { name: 'Categories' })
  const before = (await chips.boundingBox())!.height
  await page.getByRole('button', { name: 'Categories: show all' }).click()
  expect((await chips.boundingBox())!.height).toBeGreaterThan(before)
  await page.getByRole('button', { name: 'Categories: show on one row' }).click()
  expect((await chips.boundingBox())!.height).toBe(before)
  const nearBy = page.getByRole('checkbox', { name: /Places near by/ })
  const once = asked
  await nearBy.click()
  await expect(kinds.filter({ hasText: 'Museum' })).toHaveCount(0)
  await nearBy.click()
  await expect(kinds.filter({ hasText: 'Museum' })).toBeVisible()
  expect(asked).toBe(once)
  await expect(legend).toContainText('Near by, not in the trip')

  // The best known are in the list, and one opens its card on the map with its photo.
  await page.getByTestId('explore-near').getByRole('button').first().click()
  const card = page.getByTestId('nearby-card')
  await expect(card.getByTestId('entry-photo')).toContainText('Photo: A. Photographer, CC BY-SA 4.0')
  await card.getByRole('button', { name: 'Add to trip' }).click()
  await expect(card).toHaveCount(0)

  // Planned or not, in the list and on the map alike.
  const which = page.getByRole('group', { name: 'Planned or not' })
  const listed = page.getByTestId('explore-group').getByRole('listitem')
  const total = await listed.count()
  await which.getByRole('button', { name: 'Planned', exact: true }).click()
  await expect(nearBy).toHaveCount(0)
  await expect(legend).not.toContainText('Near by, not in the trip')
  const planned = await listed.count()
  expect(planned).toBeGreaterThan(0)
  expect(planned).toBeLessThan(total)
  await which.getByRole('button', { name: 'Not planned' }).click()
  await expect(nearBy).toBeVisible()
  await expect(page.getByTestId('explore-barkerville')).toHaveCount(0)

  await page.getByRole('button', { name: 'Our plan', exact: true }).click()
  await expect(page.getByTestId('to-do-group').first()).toBeVisible()
  await expect(page).not.toHaveURL(/explore=1/)
})

test('a busy map service is asked once for each press', async ({ page }) => {
  test.setTimeout(60000)
  let asked = 0
  await page.route('https://ovp.dresel.systems/**', async (route) => {
    asked++
    await route.fulfill({ status: 429, headers: { 'access-control-allow-origin': '*' }, body: '' })
  })
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).click()
  await page.getByRole('button', { name: 'Explore', exact: true }).click()
  await page.getByTestId('explore-barkerville').click()
  await page.getByRole('button', { name: 'Get places near by for this area' }).click()
  const again = page.getByRole('button', { name: /did not load. Try again/ })
  await expect(again).toBeVisible()
  await page.waitForTimeout(1500)
  expect(asked).toBe(1)
  await again.click()
  await expect.poll(() => asked).toBe(2)
})

test('everyone votes in their own copy and sends their votes by a link', async ({ page, context }) => {
  test.setTimeout(60000)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).click()
  await page.getByRole('button', { name: 'Explore', exact: true }).click()
  await page.getByTestId('explore-barkerville').click()
  const yes = page.getByRole('button', { name: /^Yes to Barkerville/ })
  await yes.click()
  // The first vote asks who it is from, and then counts.
  await page.getByRole('textbox', { name: 'Your name' }).fill('Ana')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(yes).toHaveText('1')
  await expect(yes).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Who votes, and sending votes' }).click()
  const voting = page.getByRole('region', { name: 'Voting' })
  await voting.getByRole('button', { name: /Copy a link with my 1 vote/ }).click()
  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(link).toMatch(/\/dev\/trip-options\/\?trip=[^#]+#votes=v1\./)
  await voting.getByRole('button', { name: 'Remove Ana' }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(voting.getByText('Ana (you)')).toHaveCount(0)

  // As it would open on somebody else's page.
  const { search, hash } = new URL(link)
  await page.goto('about:blank')
  await page.goto(`/dev/trip-options/${search}${hash}`)
  const votes = page.getByTestId('incoming-votes')
  await expect(page.getByRole('heading', { name: '1 vote from Ana' })).toBeVisible()
  await votes.getByRole('button', { name: 'Add them' }).click()
  await expect(votes).toHaveCount(0)
  await page.getByRole('button', { name: 'Explore', exact: true }).click()
  await page.getByTestId('explore-barkerville').click()
  await expect(yes).toHaveText('1')
})

test('door to door is looked up when somebody presses for it', async ({ page }) => {
  test.setTimeout(60000)
  const asked: string[] = []
  await page.route('https://api.transitous.org/**', async (route) => {
    asked.push(route.request().url())
    const stop = (name: string) => ({ name, tz: 'America/Vancouver' })
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        itineraries: [
          {
            duration: 3600,
            startTime: '2027-07-01T17:05:00Z',
            endTime: '2027-07-01T18:05:00Z',
            legs: [
              {
                mode: 'BUS',
                displayName: 'Shuttle 7',
                duration: 3600,
                startTime: '2027-07-01T17:05:00Z',
                endTime: '2027-07-01T18:05:00Z',
                from: stop('START'),
                to: stop('END'),
              },
            ],
          },
        ],
      },
    })
  })
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).click()
  await plan(page)
  await page.getByRole('tab', { name: 'Travel' }).click()
  await page.locator('[data-testid^="to-"]').first().click()
  const form = page.getByTestId('door-to-door')
  await expect(form.getByRole('link', { name: /timetables/ })).toHaveAttribute('href', /transitous\.org\/sources/)
  expect(asked).toHaveLength(0)
  await form.getByRole('button', { name: 'Look up' }).click()
  const way = page.getByTestId('found-way')
  await expect(way).toContainText('10:05 to 11:05')
  await expect(way).toContainText('Shuttle 7')
  await way.getByRole('button', { name: 'Add to the trip' }).click()
  await expect(page.getByTestId('way').filter({ hasText: 'Shuttle 7' })).toBeVisible()
})

test('the settings lie over the page and the trip goes out from the head', async ({ page }) => {
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).click()
  await plan(page)
  await page.getByRole('tab', { name: 'Days' }).click()

  await page.getByRole('button', { name: 'Trip settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Trip settings' })
  const party = settings.getByTestId('party')
  const before = await party.innerText()
  await settings.getByRole('button', { name: 'One person more' }).click()
  await expect(party).not.toHaveText(before)
  await settings.getByRole('tab', { name: 'Currency' }).click()
  await expect(settings.getByRole('region', { name: 'Exchange rates' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)
  // What was open under it still is.
  await expect(page.getByRole('tab', { name: 'Days' })).toHaveAttribute('aria-selected', 'true')

  await page.getByRole('button', { name: 'Take it with you' }).click()
  const saved = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /JSON only/ }).click()
  expect((await saved).suggestedFilename()).toMatch(/\.json$/)
})

test('every guide, comparison and option can be read in one window', async ({ page }) => {
  test.setTimeout(60000)
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).waitFor()
  // The example again, as a package with two guide pages.
  const trip = { ...sampleTrip(), id: 'guides-test', guides: GUIDES }
  const packed = zipSync({
    'trip/trip-options.json': strToU8(JSON.stringify(trip)),
    'trip/pages/Lakes.html': strToU8(
      `<h1>Lakes</h1><a href="../Notes.md">Notes</a><p id="kept"></p>
       <script>try { localStorage.length; kept.textContent = 'reached' } catch { kept.textContent = 'kept out' }</script>`,
    ),
    'trip/Notes.md': strToU8('# Packing\n\nBring a [map](pages/Lakes.html).'),
  })
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'trip.zip', mimeType: 'application/zip', buffer: Buffer.from(packed) })

  await plan(page)
  await page.getByRole('button', { name: 'See everything' }).click()
  const window = page.getByRole('dialog')
  await window.getByTestId('library-guide-lakes').click()
  const frame = page.frameLocator('iframe')
  await expect(frame.getByRole('heading', { name: 'Lakes' })).toBeVisible()
  await expect(frame.locator('#kept')).toHaveText('kept out')
  // A click in the first moments of a new frame can be lost by the browser, so it is made until the page answers.
  await expect(async () => {
    await frame.getByRole('link', { name: 'Notes' }).click({ timeout: 1000 })
    await expect(window.getByRole('heading', { name: 'Packing' })).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 15000 })

  await window.getByRole('button', { name: 'All guides and options' }).click()
  await window.getByRole('textbox', { name: 'Search guides and options' }).fill('cold water')
  await window.getByRole('button', { name: /^Bowron Lake/ }).click()
  await expect(window.getByRole('article', { name: 'Bowron Lake' })).toBeVisible()
  await page.goBack()
  await expect(window.getByRole('textbox', { name: 'Search guides and options' })).toHaveValue('cold water')
})

test('a guide is drawn from its parts, and all of it can be reached', async ({ page }) => {
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).waitFor()
  const card = (n: number) => ({
    title: `Lake ${n}`,
    text: 'Cold and clear.',
    price: { amount: 10 },
    facts: [['Shore', n % 2 ? 'Sand' : 'Stones']],
    ...(n === 1 ? { steps: [{ title: 'Walk down', by: 'walk' }] } : {}),
  })
  const parts = [
    { type: 'sum', title: 'Rides', label: 'Bus', price: { amount: 20 }, choices: [{ label: 'Walk back', change: -5 }] },
    {
      type: 'cards',
      id: 'lakes',
      title: 'Lakes',
      filters: ['Shore'],
      cards: Array.from({ length: 18 }, (_, n) => card(n)),
    },
    { type: 'text', id: 'last', title: 'Tickets', text: 'Buy them at the gate.', fold: true },
  ]
  const trip = { ...sampleTrip(), id: 'parts-test', guides: [{ id: 'made', title: 'Made of parts', parts }] }
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'trip-options.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(trip)),
    })
  await plan(page)
  await page.getByRole('button', { name: 'See everything' }).click()
  const window = page.getByRole('dialog')
  await window.getByTestId('library-guide-made').click()

  await expect(window.getByTestId('guide-sum')).toContainText('$20')
  await window.getByText('Walk back').click()
  await expect(window.getByTestId('guide-sum')).toContainText('$15')

  // The window scrolls, not the page behind it, and the contents stay beside what is read.
  const fold = window.getByRole('button', { name: 'Tickets' }).last()
  await expect(fold).not.toBeInViewport()
  await window.getByTestId('guide-card').first().hover()
  await page.mouse.wheel(0, 9000)
  await expect(fold).toBeInViewport()
  await expect(window.getByRole('navigation', { name: 'In this guide' })).toBeInViewport()
  await fold.click()
  await expect(window.getByText('Buy them at the gate.')).toBeVisible()

  await window.getByRole('combobox', { name: 'Shore' }).click()
  await page.getByRole('option', { name: 'Sand' }).click()
  await expect(window.getByTestId('guide-card')).toHaveCount(9)
  await window.getByRole('button', { name: 'Show 1 step' }).click()
  await expect(window.getByText('Walk down')).toBeVisible()
})
