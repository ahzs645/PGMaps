import { expect, test, type Locator } from '@playwright/test'

test.use({ serviceWorkers: 'block' })
test.setTimeout(60_000)

async function expectSingleRow(row: Locator) {
  await expect(row).toBeVisible()
  await expect
    .poll(() =>
      row.evaluate((element) => {
        const bounds = element.getBoundingClientRect()
        const buttons = [...element.querySelectorAll(':scope > button, :scope > a')].map((child) =>
          child.getBoundingClientRect(),
        )
        return (
          buttons.length > 0 &&
          buttons.every(
            (button) =>
              button.top === buttons[0].top &&
              button.height === buttons[0].height &&
              button.left >= bounds.left - 1 &&
              button.right <= bounds.right + 1,
          )
        )
      }),
    )
    .toBe(true)
}

test('destinations keep the current page, restore captions and retain links inside More', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 860 })
  await page.goto('/')
  const bar = page.getByRole('group', { name: 'Destinations', exact: true })
  const more = bar.getByRole('button', { name: 'More destinations' })
  await expect(bar.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  await expect(more).toBeVisible()
  await expectSingleRow(bar)
  await more.press('ArrowDown')
  const menu = page.getByRole('menu', { name: 'More destinations' })
  const misc = menu.getByRole('menuitem', { name: 'MISC' })
  await expect(misc).toHaveAttribute('href', '/misc')
  await page.keyboard.press('End')
  await expect(misc).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
  await more.click()
  await misc.press('Space')
  await expect(bar.getByRole('link', { name: 'MISC' })).toHaveAttribute('aria-current', 'page')
  await page.setViewportSize({ width: 1920, height: 920 })
  await expect(more).toHaveCount(0)
  await expect(bar.getByRole('link', { name: 'PG Data' })).toHaveText('PG Data')
  await expectSingleRow(bar)
})

test.describe('touch toolbars', () => {
  test.use({ viewport: { width: 320, height: 800 }, isMobile: true, hasTouch: true })

  test('the portal folds secondary commands in order and opens the same panel from More', async ({ page }) => {
    await page.goto('/dev/nechako/portal')
    const bar = page.getByRole('group', { name: 'Portal commands' })
    await expect(bar.getByRole('button', { name: 'Data inventory' })).toHaveText('')
    await expect(bar.getByRole('button', { name: 'Stories' })).toHaveCount(0)
    await expectSingleRow(bar)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(bar.getByRole('button', { name: 'Stories' })).toBeVisible()
    await expectSingleRow(bar)
    await bar.getByRole('button', { name: 'More portal actions' }).tap()
    const about = page.getByRole('menuitem', { name: 'About this preview' })
    await expect(about).toBeInViewport()
    await about.tap()
    await expect(page).toHaveURL(/panel=about/)
    await expect(page.getByRole('dialog')).toBeVisible()
  })

  test('Explorer uses the site inset and adapts to its pane without a viewport resize', async ({ page }) => {
    await page.goto('/explorer')
    const bar = page.getByRole('group', { name: 'Map commands' })
    const table = bar.getByRole('button', { name: 'Open table' })
    await expect(table).toHaveCSS('height', '44px')
    const menu = await page.getByRole('button', { name: 'Main menu' }).boundingBox()
    expect((await table.boundingBox())!.x).toBe(menu!.x)
    await expectSingleRow(bar)
    await bar.evaluate((element) => {
      element.style.width = '105px'
    })
    const more = bar.getByRole('button', { name: 'More map actions' })
    await expect(more).toBeVisible()
    await expectSingleRow(bar)
    await more.tap()
    await page.getByRole('menuitemcheckbox', { name: 'Draw Area' }).tap()
    await bar.evaluate((element) => element.style.removeProperty('width'))
    const draw = bar.getByRole('button', { name: 'Drawing...' })
    await expect(draw).toHaveAttribute('aria-pressed', 'true')
    await draw.tap()
    await expect(bar.getByRole('button', { name: 'Draw Area' })).toHaveAttribute('aria-pressed', 'false')
    await expect(more).toHaveCount(0)
  })

  test('catalogues, labs and dashboards use the same left edge as the site menu', async ({ page }) => {
    for (const [path, selector] of [
      ['/dev', '.pgmaps-toolbar-inset.container'],
      ['/score-builder?view=build', '[data-index-lab-header] > div'],
      ['/dev/gov/air', 'main .pgmaps-toolbar-inset'],
    ]) {
      await page.goto(path)
      const menu = page.getByRole('button', { name: 'Main menu' })
      await expect(menu).toBeVisible()
      const content = page.locator(selector).first()
      await expect(content).toBeVisible()
      expect(
        await content.evaluate((el) => el.getBoundingClientRect().x + parseFloat(getComputedStyle(el).paddingLeft)),
      ).toBe((await menu.boundingBox())!.x)
      const bar = page.locator('main [data-responsive-toolbar]').first()
      if (path !== '/dev') await expectSingleRow(bar)
    }
  })
})

test.describe('floating mobile header', () => {
  test.use({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true })

  test('map design keeps selection available while secondary panels open from More', async ({ page }) => {
    await page.goto('/dev/design')
    const bar = page.getByRole('group', { name: 'Map design tools' })
    const select = bar.getByRole('button', { name: 'Select / move' })
    await expectSingleRow(bar)
    const menu = (await page.getByRole('button', { name: 'Main menu' }).boundingBox())!
    const first = (await select.boundingBox())!
    expect(first.y).toBeGreaterThanOrEqual(menu.y + menu.height)
    expect(first.x).toBe(menu.x)
    await bar.getByRole('button', { name: 'More design tools' }).tap()
    await page.getByRole('menuitemcheckbox', { name: 'Settings' }).tap()
    const clear = page.getByRole('button', { name: 'Clear all', exact: true })
    await expect(clear).toBeVisible()
    await clear.scrollIntoViewIfNeeded()
    await expect(clear).toBeInViewport()
    await select.tap()
    await expect(clear).toHaveCount(0)
    await page.setViewportSize({ width: 1366, height: 900 })
    await expectSingleRow(bar)
    await expect(bar.getByRole('button', { name: 'Settings' })).toBeVisible()
  })

  test('comparison and alignment back links and AVAST views clear the main menu', async ({ page }) => {
    for (const [path, name] of [
      ['/dev/boundaries/bcer', 'Back to Dev library'],
      ['/dev/georeference', 'Back to map library'],
      ['/dev/forestry/avast-volume', 'm³/ha'],
    ]) {
      await page.goto(path)
      const control = page.locator('main').getByRole(path.includes('avast') ? 'button' : 'link', { name, exact: true })
      await expect(control).toBeInViewport()
      const menu = (await page.getByRole('button', { name: 'Main menu' }).boundingBox())!
      expect((await control.boundingBox())!.y).toBeGreaterThanOrEqual(menu.y + menu.height)
      await control.tap({ trial: true })
    }
    const sheet = page.locator('[data-map-mobile-sheet-handle]')
    const legend = page.locator('[data-map-legend-panel]')
    await expect(legend).toBeVisible()
    await sheet.press('End')
    await expect(legend).toBeHidden()
    await sheet.press('Home')
    await expect(legend).toBeVisible()
  })
})
