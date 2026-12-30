import { expect, test } from '@playwright/test'
import { encode } from 'fast-png'

test.use({
  serviceWorkers: 'block',
  contextOptions: { reducedMotion: 'reduce' },
  deviceScaleFactor: 0.5,
  viewport: { width: 1050, height: 750 },
})
test.beforeEach(async ({ page }) => {
  const tile = Buffer.from(
    encode({ width: 256, height: 256, data: new Uint8Array(256 * 256 * 3).fill(128), channels: 3 }),
  )
  await page.route('**/elevation-tiles-prod/terrarium/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: tile }),
  )
})

test('run-of-river records and both power calls share the energy map', async ({ page }) => {
  test.setTimeout(180000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/corridor?view=energy&mode=run-of-river&feature=ashlu-creek-water-power', {
    waitUntil: 'domcontentloaded',
  })
  await expect(page.getByText('17 agreements · 1,490 MW')).toBeVisible({ timeout: 90000 })
  await expect(page.getByRole('heading', { name: 'Ashlu Creek Water Power' })).toBeVisible()
  await expect(page.getByText('268.7 GWh/yr', { exact: true })).toBeVisible()
  await expect(page.getByText(/Highlighted lines follow nearby streams/)).toBeVisible()
  await button('Clear selection').click()
  await page.getByRole('button', { name: /^Community only/ }).click()
  await expect(page.getByText('14 agreements · 1,307 MW')).toBeVisible()
  await button('Future').click()
  await expect(page.getByText('14 awards · 2,793 MW proposed')).toBeVisible()
  await expect(page.getByRole('button', { name: /^2024 call/ })).toContainText('1,635 MW (104 MW solar)')
  await expect(page.getByRole('button', { name: /^2025 call/ })).toContainText('1,158 MW')
  await expect(page.getByText(/Violet marks a community/)).toBeVisible()
  await expect(page.getByText('8,325 GWh/yr')).toBeVisible()
  const year = page.getByRole('slider', { name: 'Fiscal year ending March' })
  await expect(year).toHaveAttribute('aria-valuenow', '2027')
  const graph = page.getByRole('slider', { name: 'Possible cumulative capacity by fiscal year' })
  await graph.press('Home')
  await graph.press('Enter')
  await expect(year).toHaveAttribute('aria-valuenow', '2025')
  await expect(page.getByText('10 awards · 1,635 MW proposed')).toBeVisible()
  await expect(page.getByText(/Violet marks a community/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^2025 call/ })).toBeVisible()
  await year.press('End')
  await expect(page.getByText('Late case · 2,793 MW')).toBeVisible()
  await button('Previous year').click()
  await expect(page.getByText('Early case · 2,332 MW')).toBeVisible()
  await expect(page.getByText(/2,332 MW of 2,793 MW awarded could be in service by FY2033/)).toBeVisible()
  await page.getByRole('button', { name: /^2024 call/ }).click()
  await expect(page.getByText('Early case · 697 MW')).toBeVisible()
  await expect(page.getByText(/697 MW of 1,158 MW awarded could be in service by FY2033/)).toBeVisible()
  await expect(page.getByText(/Violet marks a community/)).toHaveCount(0)
  await page.getByRole('button', { name: /^Nicola Wind Project/ }).click()
  await expect(page.getByText('Contract target · FY2033')).toBeVisible()
  await expect(page).toHaveURL(/feature=nicola-wind-project/)
  await expect(page.getByText(/Approximate community marker/)).toBeVisible()
  await page.setViewportSize({ width: 375, height: 780 })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Nicola Wind Project' })).toBeVisible({ timeout: 55000 })
  await expect(year).toHaveAttribute('aria-valuenow', '2033')
  const tabs = page.getByRole('group', { name: 'Resource topic' })
  await expect(tabs.getByRole('button')).toHaveCount(6)
  expect(await tabs.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button('Sources & limits').click()
  await expect(page.getByRole('link', { name: /BC Hydro filing/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await button('Solar').click()
  await expect(page.getByText(/matching communities/)).toBeVisible()
})

test('wind records drive a measured 3D view with manual and opt-in motion', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/dev/corridor?view=energy&mode=turbines&feature=SKK1', { waitUntil: 'domcontentloaded' })
  const viewer = (id: string) => page.getByRole('figure', { name: 'Turbine model · ' + id, exact: true })
  const model = viewer('SKK1')
  await expect(model).toBeVisible({ timeout: 90_000 })
  await expect(page.getByRole('heading', { name: 'Sukunka Wind Energy Project · SKK1' })).toBeVisible()
  const topics = page.getByRole('group', { name: 'Resource topic' })
  await expect(topics.getByRole('button', { name: 'Wind', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const screening = page.getByRole('link', { name: 'Open wind & solar screening' })
  await expect(screening).toBeInViewport()
  await expect(screening).toHaveAttribute('href', /view=screening&resource=wind&plan=1/)
  await expect(model).toContainText('Rotor Ø 127 m')
  await expect(model).toContainText('12,668 m²')
  const drawing = model.getByRole('img', { name: /^Maximum tip height/ })
  const control = (name: string) => model.getByRole('button', { name, exact: true })
  await expect(drawing).toHaveAccessibleName(/^Maximum tip height 198\.5 m\. Hub height 135 m\./)

  // Read the actual projected faces. A change in the button label alone is
  // insufficient evidence of rotor movement. Avoid sampling a particular frame.
  const faces = () =>
    drawing.evaluate((svg) =>
      Array.from(svg.querySelectorAll('polygon'), (face) => face.getAttribute('points')).join('|'),
    )
  const expectMovement = async (before: string) => {
    await expect
      .poll(async () => {
        const after = await faces()
        return after.length > 0 && after !== before
      })
      .toBe(true)
  }
  await expect(control('Spin')).toBeDisabled()
  await control('Front').click()
  await expect(drawing).toHaveAccessibleName(/View 0°/)
  await expect(drawing.locator('ellipse')).toHaveAttribute('rx', '63.5')
  const front = await faces()
  expect(front.length).toBeGreaterThan(0)
  await control('Step rotor 15 degrees').press('Enter')
  await expectMovement(front)
  await expect(drawing).toHaveAccessibleName(/View 0°/)
  await control('Orbit right').click()
  await expect(drawing).toHaveAccessibleName(/View 30°/)
  await control('Orbit left').click()
  await expect(drawing).toHaveAccessibleName(/View 0°/)

  await drawing.scrollIntoViewIfNeeded()
  const box = await drawing.boundingBox()
  if (!box) throw Error('Missing turbine drawing')
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width * 0.35, y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.65, y, { steps: 5 })
  await page.mouse.up()
  await expect(drawing).toHaveAccessibleName(/View [1-9]\d*°/)

  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(control('Spin')).toHaveAttribute('aria-pressed', 'false')
  await expect(control('Spin')).toBeEnabled()
  const still = await faces()
  await control('Spin').click()
  await expect(control('Pause')).toHaveAttribute('aria-pressed', 'true')
  await expectMovement(still)
  await control('Pause').click()
  await expect(control('Spin')).toHaveAttribute('aria-pressed', 'false')
  await control('Spin').click()
  await expect(control('Pause')).toHaveAttribute('aria-pressed', 'true')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(control('Spin')).toBeDisabled()
  await expect(control('Spin')).toHaveAttribute('aria-pressed', 'false')

  // The largest diameter belongs to a different, shorter turbine.
  await page.getByLabel('Find a record', { exact: true }).fill('Moose Lake')
  await page
    .getByRole('button')
    .filter({ has: page.getByText('Moose Lake · MOL1', { exact: true }) })
    .click()
  await expect(page).toHaveURL(/feature=MOL1\b/)
  await expect(model).toHaveCount(0)
  await expect(viewer('MOL1')).toContainText('Rotor Ø 141 m')
  await expect(viewer('MOL1')).toContainText('15,615 m²')
  await expect(
    viewer('MOL1').getByRole('img', { name: /^Maximum tip height 169\.5 m\. Hub height 99 m\./ }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Next record' }).click()
  await expect(page).toHaveURL(/feature=MOL2\b/)
  await expect(viewer('MOL2')).toBeVisible()
  await page.getByRole('button', { name: 'Clear selection' }).click()
  await expect(page).not.toHaveURL(/feature=/)
  await expect(page.getByRole('figure', { name: /^Turbine model/ })).toHaveCount(0)
  await screening.click()
  await expect(page.getByRole('region', { name: 'Final screening result' })).toContainText('37,871 km²', {
    timeout: 90_000,
  })
  await expect(page.getByRole('button', { name: 'Step 6 · Result' })).toHaveAttribute('aria-current', 'step')
  await expect(page.getByLabel('BC screening map')).toBeVisible()
})
