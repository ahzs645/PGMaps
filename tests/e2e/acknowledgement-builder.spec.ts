import { expect, test, type Page } from '@playwright/test'
import { choose } from './styled-select'

// Keep production-preview caching from bypassing mocked source failures.
test.use({ serviceWorkers: 'block' })

const sample = '3333 University Way, Prince George, BC'
const other = 'Quesnel, BC'
const fortStJohn = '9820 120 Avenue, Fort St. John, BC'
const fortStJohnResult = '9820 120 Ave, Fort St. John, BC'
const nationLogos = {
  notice: 'Each logo belongs to the Nation that published it. Ask the Nation before using it.',
  nations: {
    'lheidli-tenneh': {
      label: 'Lheidli T’enneh logo',
      file: 'first-nations/logos/lheidli-tenneh.svg',
      ground: 'light',
    },
  },
}
async function prepare(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          ;(window as unknown as { copiedText: string }).copiedText = text
        },
      },
    })
  })
  await page.route('https://geocoder.api.gov.bc.ca/**', (route) => {
    const address = new URL(route.request().url()).searchParams.get('addressString') ?? ''
    if (address === 'fail') return route.fulfill({ status: 500, body: 'unavailable' })
    const quesnel = address === other
    return route.fulfill({
      json: {
        features: [
          {
            geometry: {
              coordinates: address.includes('Victoria')
                ? [-123.3117, 48.4634]
                : address.includes('Fort St. John')
                  ? [-120.8476, 56.2465]
                  : quesnel
                    ? [-122.49, 52.98]
                    : address.includes('Unknown place')
                      ? [-133.5, 59.4] // The Stikine Region, where no local government speaks for the place.
                      : address.includes('Rural place')
                        ? [-122.4, 54.35]
                        : address.includes('Kamloops')
                          ? [-120.33944, 50.67583]
                          : address.includes('Kelowna')
                            ? [-119.4947, 49.886]
                            : [-122.814, 53.888],
            },
            properties: {
              fullAddress: address.includes('Finnerty')
                ? '3800 Finnerty Rd, Saanich, BC'
                : address === fortStJohn
                  ? fortStJohnResult
                  : address,
              score: 100,
              matchPrecision: quesnel ? 'LOCALITY' : 'CIVIC_NUMBER',
            },
          },
        ],
      },
    })
  })
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {},
        layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eef4f2' } }],
      },
    }),
  )
  await page.route('https://projects.ahmadjalil.com/PofBC/**', (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname.endsWith('/first-nations/logos.json')) return route.fulfill({ json: nationLogos })
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"/>',
    })
  })
  await page.goto('/dev/acknowledgement')
}
async function addAddress(page: Page, address = sample) {
  const add = page.getByRole('button', { name: 'Add another place', exact: true })
  const box = page.locator('#ack-address')
  await expect(box.or(add)).toBeVisible()
  if (await add.isVisible()) await add.click()
  await box.fill(address)
  // A plain match is used at once: nobody confirms an address they just typed.
  await page.getByRole('button', { name: 'Find place', exact: true }).click()
  await expect(box).toHaveCount(0)
}
const draftBox = (page: Page) => page.getByRole('textbox', { name: 'Draft acknowledgment', exact: true })
const places = (page: Page) => page.getByRole('list', { name: 'Your places' }).getByRole('listitem')
const nation = (page: Page, name: string) => page.getByRole('checkbox', { name: `Include ${name}`, exact: true })
const openHow = (page: Page) => page.getByRole('button', { name: /^How this was checked/ }).click()

test('mobile address-to-draft flow enables evidence after confirmation and keeps CAD manual', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const dataRequests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/data/')) dataRequests.push(request.url())
  })
  await prepare(page)
  expect(dataRequests.filter((url) => url.endsWith('.geojson'))).toEqual([])
  await addAddress(page)
  await expect(page.getByRole('checkbox', { name: 'Include Lheidli T’enneh First Nation', exact: true })).toBeChecked()
  await expect(page.getByRole('link', { name: /^UNBC Traditional Territory Acknowledgement/ })).toBeVisible()
  await openHow(page)
  for (const name of [
    'Documented relationships',
    'Native Land Digital',
    'Treaty lands',
    'Reserve boundaries',
    'Nearest community',
  ]) {
    await expect(page.getByRole('button', { name: new RegExp(`^${name} Loaded`) })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  }
  await expect(page.getByRole('button', { name: /^BC CAD Manual/ })).toBeDisabled()
  const draft = draftBox(page)
  await expect(draft).toHaveValue(/Lheidli/)
  expect((await draft.boundingBox())!.y).toBeLessThan(700)
  expect(dataRequests.some((url) => /\/data\/fpcc\//.test(url))).toBe(false)
  await page.getByRole('button', { name: 'Copy draft', exact: true }).click()
  expect(await page.evaluate(() => (window as unknown as { copiedText: string }).copiedText)).toBe(
    await draft.inputValue(),
  )
  for (const width of [320, 375, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await page.locator('main').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  }
})

test('a Nation’s sources show its logo from PofBC, and do without it when PofBC is out of reach', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/PofBC/')) asked.push(request.url())
  })
  await prepare(page)
  await addAddress(page)
  const sources = page.getByRole('button', { name: 'Sources: Lheidli T’enneh First Nation', exact: true })
  const logo = page.getByRole('img', { name: 'Lheidli T’enneh logo', exact: true })
  await expect(sources).toBeVisible()
  expect(asked).toEqual([])
  await sources.click()
  await expect(logo).toBeVisible()
  await expect(page.getByText('Ask the Nation before using it.')).toBeVisible()
  await expect(page.getByRole('link', { name: /^Where it comes from/ })).toHaveAttribute(
    'href',
    'https://projects.ahmadjalil.com/PofBC/?view=first-nations&nation=lheidli-tenneh',
  )

  await page.reload()
  await page.route('https://projects.ahmadjalil.com/PofBC/**', (route) => route.abort())
  await sources.click()
  await expect(page.getByRole('link', { name: /Lheidli T’enneh First Nation website/ }).first()).toBeVisible()
  await expect(logo).toHaveCount(0)
})

test('an organization’s own words can be copied, and a draft started in its voice', async ({ page }) => {
  await prepare(page)
  await addAddress(page)
  await page.getByRole('button', { name: 'What others say', exact: true }).click()
  await page.getByRole('textbox', { name: 'Search organizations' }).fill('kelowna')
  // A campus town finds the organization, not only its name.
  await expect(page.getByRole('button', { name: /^Okanagan College/ })).toBeVisible()
  await page.getByRole('button', { name: /^City of Kelowna/ }).click()
  await page.getByRole('button', { name: 'Copy the quote', exact: true }).click()
  expect(await page.evaluate(() => (window as unknown as { copiedText: string }).copiedText)).toMatch(
    /^From the acknowledgment of the City of Kelowna: “/,
  )
  // Its name goes over the places already chosen only when that is what was asked for.
  await page.getByRole('button', { name: 'Start a draft for my place', exact: true }).click()
  await expect(places(page)).toHaveCount(1)
  await expect(places(page)).toContainText('3333 University Way')
  await expect(draftBox(page)).toHaveValue(/City of Kelowna.*Lheidli/s)
  await page.getByRole('button', { name: 'What others say', exact: true }).click()
  await page.getByRole('button', { name: /^City of Kelowna/ }).click()
  await page.getByRole('button', { name: 'Start a draft for its sites', exact: true }).click()
  await expect(places(page)).toHaveCount(1)
  await expect(places(page)).toContainText('City of Kelowna')
  await expect(draftBox(page)).toHaveValue(/City of Kelowna.*Syilx/s)
  await expect(draftBox(page)).not.toHaveValue(/Lheidli/)
})

test('a link opens one organization, and Back returns to the list', async ({ page }) => {
  await prepare(page)
  await page.goto('/dev/acknowledgement?org=all')
  await page.getByRole('textbox', { name: 'Search organizations' }).fill('BC Ferries')
  await page.getByRole('button', { name: /^BC Ferries / }).click()
  await expect(page).toHaveURL(/org=bc-ferries/)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'BC Ferries', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/org=all/)
})

test('mobile organization detail returns to the filtered list and restores keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await prepare(page)
  await page.getByRole('button', { name: 'What others say', exact: true }).click()
  const search = page.getByRole('textbox', { name: 'Search organizations', exact: true })
  await search.fill('BC Ferries')
  const row = page.getByRole('button', { name: /^BC Ferries / })
  await row.press('Enter')
  await expect(page.getByRole('heading', { name: 'BC Ferries', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Back to organizations', exact: true }).click()
  await expect(search).toHaveValue('BC Ferries')
  await expect(row).toBeVisible()
  await expect(row).toBeFocused()
})

test('organization examples display site-specific sources and unsupported entries offer reference material', async ({
  page,
}) => {
  await prepare(page)
  await page.getByRole('button', { name: 'What others say', exact: true }).click()
  const search = page.getByRole('textbox', { name: 'Search organizations' })
  await search.fill('BC Cancer')
  await page.getByRole('button', { name: /^BC Cancer Health/ }).click()
  await expect(page.getByRole('link', { name: 'Surrey source', exact: true })).toHaveAttribute(
    'href',
    /bc-cancer-surrey/,
  )
  await expect(page.getByRole('link', { name: 'Vancouver source', exact: true })).toHaveAttribute(
    'href',
    /Vancouver-Centre/,
  )
  await search.fill('City of New Westminster')
  await page.getByRole('button', { name: /^City of New Westminster/ }).click()
  await expect(page.getByText('No official acknowledgement wording found.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start a draft for this organization', exact: true })).toHaveCount(0)
})

test('context layers can fail without blocking a documented draft, and toggles survive reload', async ({ page }) => {
  await page.addInitScript(() => {
    const key = 'pgmaps.acknowledgement-draft.v1'
    if (localStorage.getItem(key)) return
    localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        locations: [],
        enabledSources: { verified: true, nativeLand: false, cad: false, treaty: false, reserve: false, local: false },
      }),
    )
  })
  await prepare(page)
  await page.route('**/data/native-land/territories.geojson', (route) => route.fulfill({ status: 503 }))
  await addAddress(page)
  await openHow(page)
  const enabled = page.getByRole('button', { name: /^Native Land Digital Issue/ })
  await expect(enabled).toHaveAttribute('aria-pressed', 'true')
  await expect(draftBox(page)).toHaveValue(/Lheidli/)
  await enabled.click()
  await page.reload()
  await openHow(page)
  await expect(page.getByRole('button', { name: /^Native Land Digital Off/ })).toHaveAttribute('aria-pressed', 'false')
})

test('manual wording survives point focus, context changes, and reload', async ({ page }) => {
  await prepare(page)
  await addAddress(page)
  const editor = draftBox(page)
  await expect(editor).toHaveValue(/Lheidli/)
  await editor.fill('My carefully edited acknowledgment.')
  await page.getByRole('button', { name: 'Focus point 1', exact: true }).click()
  // A marker focus must not relocate the point or clear the draft.
  await expect(places(page)).toContainText(sample)
  await expect(editor).toHaveValue('My carefully edited acknowledgment.')
  await addAddress(page, other)
  await expect(editor).toHaveValue('My carefully edited acknowledgment.')
  await page.reload()
  await expect(editor).toHaveValue('My carefully edited acknowledgment.')
  await expect(page.getByText('Restored your saved work from this device.', { exact: true })).toBeVisible()
})

test('words not yet added survive leaving the draft and a reload', async ({ page }) => {
  await prepare(page)
  await addAddress(page)
  await page.getByRole('button', { name: 'Add your own words', exact: true }).click()
  const promise = page.getByLabel('One thing you will do')
  await promise.fill('We will plant the creek bank')
  await page.getByRole('button', { name: 'What others say', exact: true }).click()
  await page.goBack()
  await page.reload()
  await page.getByRole('button', { name: 'Add your own words', exact: true }).click()
  await expect(promise).toHaveValue('We will plant the creek bank')
})

test('typing before the sources arrive keeps them and gives no false notice', async ({ page }) => {
  await prepare(page)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/data/native-land/territories.geojson', async (route) => {
    await gate
    await route.continue()
  })
  await addAddress(page)
  await draftBox(page).fill('Written early.')
  release()
  await expect(page.getByRole('link', { name: /^UNBC Traditional Territory Acknowledgement/ })).toBeVisible()
  await expect(draftBox(page)).toHaveValue('Written early.')
  await expect(page.getByText(/You wrote this for a different choice/)).toHaveCount(0)
})

test('removing a place while changing another leaves the rest alone', async ({ page }) => {
  await prepare(page)
  await addAddress(page)
  await addAddress(page, other)
  await page.getByRole('button', { name: 'Change place 2', exact: true }).click()
  await page.getByRole('button', { name: 'Remove place 2', exact: true }).click()
  await addAddress(page, 'Downtown Kelowna, BC')
  await expect(places(page)).toHaveCount(2)
  await expect(places(page).first()).toContainText(sample)
})

test('a failed search cannot replace the place or the draft', async ({ page }) => {
  await prepare(page)
  await addAddress(page)
  const editor = draftBox(page)
  await expect(editor).toHaveValue(/Lheidli/)
  const previous = await editor.inputValue()
  await page.getByRole('button', { name: 'Change place', exact: true }).click()
  await page.locator('#ack-address').fill('fail')
  await page.getByRole('button', { name: 'Find place', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(editor).toHaveValue(previous)
  await expect(places(page)).toContainText(sample)
})

test('a draft for several places waits until each has a Nation chosen', async ({ page }) => {
  await prepare(page)
  await addAddress(page)
  await addAddress(page, 'Unknown place, BC')
  await page.getByRole('button', { name: 'Online', exact: true }).click()
  await expect(draftBox(page)).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Copy draft', exact: true })).toBeDisabled()
  await expect(page.getByText(/No Nation is chosen yet for Unknown place/)).toBeVisible()
  // Boundary context is available but must be explicitly selected.
  const taku = nation(page, 'Taku River Tlingit First Nation')
  if (!(await taku.isVisible()))
    await page
      .getByRole('button', { name: /^Only on a map or nearby/ })
      .last()
      .click()
  await expect(taku).not.toBeChecked()
  await taku.check()
  await expect(draftBox(page)).toHaveValue(/recognize the Taku River Tlingit First Nation|Taku River Tlingit/)
  // The supported place keeps its claim; the map-only one gains none.
  await expect(draftBox(page)).toHaveValue(/unceded traditional territory of Lheidli/)
  expect(
    (await draftBox(page).inputValue())
      .split(/(?<=\.)\s/)
      .filter((line) => /Taku/.test(line))
      .join(),
  ).not.toMatch(/territor|unceded|land/i)
  await expect(page.getByText(/does not say the land is theirs/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy draft', exact: true })).toBeEnabled()
})

test('where no source settles the place, its district can be quoted word for word', async ({ page }) => {
  await prepare(page)
  await addAddress(page, 'Fort St. John town, BC')
  await expect(draftBox(page)).toHaveValue('')
  await expect(page.getByRole('checkbox', { name: /^Include / }).first()).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Include Treaty 8' })).toHaveCount(0)
  await expect(page.getByRole('checkbox', { checked: true, name: /^Include / })).toHaveCount(0)
  await page.getByRole('button', { name: 'Quote Peace River Regional District', exact: true }).click()
  await expect(draftBox(page)).toHaveValue(/^From the acknowledgment of the Peace River Regional District: “The PRRD/)
  await expect(page.getByRole('button', { name: 'Copy draft', exact: true })).toBeEnabled()
  await expect(
    page.getByRole('complementary').getByRole('link', { name: /^Peace River Regional District: published/ }),
  ).toBeVisible()
})

test('an unclear search asks which place, and a poor one says so', async ({ page }) => {
  await prepare(page)
  await page.route('https://geocoder.api.gov.bc.ca/**', (route) =>
    route.fulfill({
      json: {
        features: [
          {
            geometry: { coordinates: [-117.5, 51.3] },
            properties: { fullAddress: 'Rogers Pass, BC', score: 39, matchPrecision: 'LOCALITY' },
          },
        ],
      },
    }),
  )
  await page.locator('#ack-address').fill('Rogers Arena')
  await page.getByRole('button', { name: 'Find place', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Nothing here matches “Rogers Arena” closely/ })).toBeVisible()
  await expect(places(page)).toHaveCount(0)
  await page.getByRole('button', { name: /^Rogers Pass, BC/ }).click()
  await expect(places(page)).toHaveCount(1)
})

test('work across a region has wording without a place, and naming a place takes over', async ({ page }) => {
  await prepare(page)
  await page.getByRole('button', { name: 'Speak for a whole region', exact: true }).click()
  await expect(draftBox(page)).toHaveValue(/British Columbia/)
  await expect(page.getByRole('heading', { name: 'Your draft', exact: true })).toBeFocused()
  await addAddress(page)
  await expect(draftBox(page)).toHaveValue(/Lheidli/)
})

test('the speaker’s own sentences join the draft, and copying points to the Nations', async ({ page }) => {
  await prepare(page)
  await addAddress(page)
  await expect(draftBox(page)).toHaveValue(/Lheidli/)
  const suggested = await draftBox(page).inputValue()
  await page.getByRole('button', { name: 'Add your own words', exact: true }).click()
  await page.getByLabel('One thing you will do').fill('This spring we will plant the creek bank')
  await page.getByRole('button', { name: 'Add to the draft', exact: true }).click()
  await expect(draftBox(page)).toHaveValue(`${suggested}\n\nThis spring we will plant the creek bank.`)
  await page.getByRole('button', { name: 'Copy draft', exact: true }).click()
  await expect(page.getByText(/^Next: see how each Nation/)).toBeVisible()
})

test('a rural location offers its district’s names as recognition, never as territory', async ({ page }) => {
  await prepare(page)
  await addAddress(page, 'Rural place, BC')
  const name = nation(page, 'Lheidli T’enneh First Nation')
  await expect(name).not.toBeChecked()
  await name.check()
  const editor = draftBox(page)
  await expect(editor).toHaveValue(/Lheidli/)
  await expect(editor).not.toHaveValue(/territor|unceded|land/i)
})

test('a municipality’s own statement supplies the wording and its source', async ({ page }) => {
  await prepare(page)
  await addAddress(page, 'Downtown Kelowna, BC')
  await expect(page.getByRole('checkbox', { name: 'Include Syilx Okanagan Nation', exact: true })).toBeChecked()
  await expect(page.getByText('Named by the City of Kelowna', { exact: true })).toBeVisible()
  await expect(draftBox(page)).toHaveValue(/traditional, ancestral, unceded territory of the Syilx Okanagan Nation/)
  await expect(page.getByRole('heading', { name: 'What the Nations say' })).toBeVisible()
})

test('a statement that describes two peoples’ land says each in its own words', async ({ page }) => {
  await prepare(page)
  await addAddress(page, 'Downtown Kamloops, BC')
  await expect(draftBox(page)).toHaveValue(
    /on the territory of Tk’emlúps te Secwépemc and the ancestral, unceded lands of the Secwépemc\./,
  )
  await expect(page.getByText('Named by the City of Kamloops', { exact: true })).toHaveCount(2)
})

test('unticking every name says so, not that no source names one', async ({ page }) => {
  await prepare(page)
  await addAddress(page, 'Downtown Kelowna, BC')
  // The statement names the Nation and two of its communities.
  for (const name of ['Syilx Okanagan Nation', 'Westbank First Nation', 'Okanagan Indian Band'])
    await nation(page, name).uncheck()
  await expect(page.getByText(/No Nation is ticked, so nothing is written for you/)).toBeVisible()
  await expect(page.getByText(/No source names the Nations for this exact place/)).toHaveCount(0)
  await expect(draftBox(page)).toHaveValue('')
})

test('clipboard errors offer manual selection and optional language failures do not block drafting', async ({
  page,
}) => {
  await prepare(page)
  await addAddress(page)
  await expect(page.getByRole('checkbox', { name: 'Include Lheidli T’enneh First Nation', exact: true })).toBeChecked()
  await page.route('**/data/fpcc/language-geo.geojson', (route) => route.fulfill({ status: 500 }))
  await openHow(page)
  await page.getByRole('button', { name: /^Local languages/ }).click()
  await expect(page.getByText(/Your Nation selections are unaffected/)).toBeVisible()
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw new Error('denied')
    }
  })
  await page.getByRole('button', { name: 'Copy draft', exact: true }).click()
  await expect(page.getByText(/Copy was unavailable/)).toBeVisible()
  await page.getByRole('button', { name: 'Select the text', exact: true }).click()
  expect(
    await page
      .getByRole('textbox', { name: 'Draft acknowledgment', exact: true })
      .evaluate((element: HTMLTextAreaElement) => element.selectionEnd - element.selectionStart),
  ).toBeGreaterThan(30)
})

test('map taps are read-only until a proposed placement is confirmed', async ({ page }) => {
  await prepare(page)
  await addAddress(page)
  const marker = page.getByRole('button', { name: 'Focus point 1', exact: true })
  await expect(marker).toBeVisible()
  const canvas = page.locator('canvas.maplibregl-canvas')
  await canvas.click({ position: { x: 80, y: 80 } })
  await expect(page.getByRole('button', { name: 'Use this point', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Place a pin', exact: true }).click()
  await canvas.click({ position: { x: 100, y: 100 } })
  await expect(page.getByRole('button', { name: 'Use this point', exact: true })).toBeEnabled()
  await expect(places(page)).toHaveCount(1)
  await page.getByRole('button', { name: 'Use this point', exact: true }).click()
  await expect(places(page)).toHaveCount(2)
  await page.getByRole('button', { name: 'Remove place 1', exact: true }).click()
  const remaining = page.getByRole('button', { name: 'Focus point 1', exact: true })
  await expect(remaining).toHaveAttribute('aria-pressed', 'true')
  await expect(remaining).toHaveCSS('background-color', 'rgb(190, 18, 60)')
})

test('stale geocodes are ignored and edited text is replaced only explicitly', async ({ page }) => {
  await prepare(page)
  await addAddress(page)
  const editor = draftBox(page)
  await expect(editor).toHaveValue(/Lheidli/)
  await editor.fill('My edited draft')
  await page.getByRole('button', { name: 'Adjust the wording', exact: true }).click()
  await page.getByRole('button', { name: 'Plain', exact: true }).click()
  await expect(editor).toHaveValue('My edited draft')
  await page.getByRole('button', { name: 'Replace mine with this', exact: true }).click()
  await expect(editor).toHaveValue(/We are on/)
  await page.getByRole('button', { name: 'Add another place', exact: true }).click()
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('https://geocoder.api.gov.bc.ca/**', async (route) => {
    await gate
    await route
      .fulfill({
        json: {
          features: [
            {
              geometry: { coordinates: [-123, 50] },
              properties: { fullAddress: 'Stale address', score: 100, matchPrecision: 'CIVIC_NUMBER' },
            },
          ],
        },
      })
      .catch(() => undefined)
  })
  await page.locator('#ack-address').fill('old search')
  const request = page.waitForRequest('https://geocoder.api.gov.bc.ca/**')
  await page.getByRole('button', { name: 'Find place', exact: true }).click()
  await request
  await page.locator('#ack-address').fill('new input')
  release()
  await expect(page.getByText('Stale address')).toHaveCount(0)
  await expect(places(page)).toHaveCount(1)
})

test('the last generated draft is recoverable when evidence is unavailable after reload', async ({ page }) => {
  await prepare(page)
  await addAddress(page)
  const draft = draftBox(page)
  await expect(draft).toHaveValue(/Lheidli/)
  const previous = await draft.inputValue()
  await page.route('**/data/acknowledgement/relationship-graph.json', (route) => route.fulfill({ status: 503 }))
  await page.reload()
  await expect(draft).toHaveValue(previous)
  await expect(page.getByRole('button', { name: 'Copy draft', exact: true })).toBeEnabled()
  await expect(page.getByText(/Showing your last wording/)).toBeVisible()
})

test('a restored generated draft updates when changing the wording mode', async ({ page }) => {
  await prepare(page)
  await addAddress(page)
  const editor = draftBox(page)
  await expect(editor).toHaveValue(/Lheidli/)
  const initial = await editor.inputValue()
  await page.reload()
  await page.getByRole('button', { name: 'Adjust the wording', exact: true }).click()
  await page.getByRole('button', { name: 'Plain', exact: true }).click()
  await expect(editor).not.toHaveValue(initial)
  await expect(editor).toHaveValue(/Lheidli/)
  await expect(page.getByRole('button', { name: 'Replace mine with this', exact: true })).toHaveCount(0)
})

test('UVic deselection is respected in the visible draft', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await prepare(page)
  await addAddress(page, '3800 Finnerty Road, Victoria, BC')
  await page.getByRole('checkbox', { name: 'Include Songhees Nation', exact: true }).uncheck()
  await expect(page.getByRole('checkbox', { name: 'Include Songhees Nation', exact: true })).toBeFocused()
  await page.getByRole('checkbox', { name: 'Include Xʷsepsəm (Esquimalt) Nation', exact: true }).uncheck()
  await expect(page.getByRole('checkbox', { name: 'Include W̱SÁNEĆ Peoples', exact: true })).toBeChecked()
  const text = await draftBox(page).inputValue()
  expect(text).toContain('continuing relationships of W̱SÁNEĆ Peoples')
  expect(text).not.toMatch(/Songhees|Esquimalt|territor/)
})

test('venue choice and distributed purpose preserve location facts and survive reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await prepare(page)
  await addAddress(page)
  await addAddress(page, fortStJohn)
  const editor = draftBox(page)
  await expect(editor).toHaveValue(/Lheidli/)
  await expect(editor).not.toHaveValue(/Treaty 8/)
  await choose(page.getByLabel('Where people will gather', { exact: true }), { label: fortStJohnResult })
  await expect(editor).toHaveValue(/Treaty 8/)
  await expect(editor).not.toHaveValue(/Lheidli/)
  // The place left out is named as such, with the way to include it.
  await page.getByRole('button', { name: 'People join from all 2', exact: true }).click()
  await expect(editor).toHaveValue(/^We are joining from different places\./)
  const text = await editor.inputValue()
  expect(text).toContain('unceded traditional territory of Lheidli')
  expect(text).toContain('Treaty 8 territory')
  expect(text).not.toMatch(/gather|operates/)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Online', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(editor).toHaveValue(text)
  await page.getByRole('button', { name: 'In person', exact: true }).click()
  await expect(editor).toHaveValue(/Treaty 8/)
  await page.getByRole('button', { name: 'Remove place 2', exact: true }).click()
  await expect(editor).toHaveValue(/Lheidli/)
  await expect(editor).not.toHaveValue(/Treaty 8/)
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.locator('main').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  }
})
