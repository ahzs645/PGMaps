import { test, expect, type Locator } from '@playwright/test'

async function inspectMap(locator: Locator) {
  return locator.evaluate((element) => {
    const key = Object.keys(element).find((name) => name.startsWith('__reactFiber$'))
    // Follow the mounted map as the other native editorial browser tests do.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let fiber = key ? (element as any)[key] : null
    for (let depth = 0; fiber && depth < 80; depth++, fiber = fiber.return) {
      for (let hook = fiber.memoizedState, count = 0; hook && count < 50; hook = hook.next, count++) {
        const map = hook.memoizedState?.current ?? hook.memoizedState
        if (typeof map?.getZoom !== 'function' || typeof map?.getStyle !== 'function') continue
        return {
          moving: map.isMoving(),
          center: map.getCenter().toArray(),
          colors: JSON.stringify(
            map
              .getStyle()
              ?.layers?.filter((layer: { type: string }) => layer.type === 'fill')
              .map((layer: { paint?: Record<string, unknown> }) => layer.paint?.['fill-color']),
          ),
          districts: map
            .queryRenderedFeatures()
            .filter((feature: { properties?: Record<string, unknown> }) => feature.properties?.district_id).length,
        }
      }
    }
    return null
  })
}

for (const width of [1440, 390]) {
  test(`BC rule-of-road story remains readable and geographically connected at ${width}px`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(150000)
    await page.setViewportSize({ width, height: 950 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => localStorage.setItem('theme', 'light'))
    const errors: string[] = []
    const failedLocal: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('response', (response) => {
      if (response.url().includes('/data/story-documents/bc-rule-of-road/') && !response.ok()) {
        failedLocal.push(`${response.status()} ${response.url()}`)
      }
    })
    await page.goto('/projects/bc-rule-of-road')
    await expect(page.getByRole('heading', { name: 'Two rules. One province.', exact: true })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath(`cover-${width}.png`) })

    await page.getByRole('button', { name: 'Two notices', exact: true }).click()
    const gallery = page.locator('#notice-gallery')
    await gallery.scrollIntoViewIfNeeded()
    await expect(gallery.getByRole('img')).toHaveAttribute('src', /rule-of-road-1920-[a-f0-9]{12}\.svg$/)
    await gallery.getByRole('button', { name: 'Expand media ↗', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await gallery.getByRole('button', { name: 'Next image', exact: true }).click()
    await expect(gallery.getByRole('img')).toHaveAttribute('src', /rule-of-road-1921-[a-f0-9]{12}\.svg$/)
    await expect(page.getByRole('link', { name: /1920 notice in PofBC/ })).toHaveAttribute(
      'href',
      'https://projects.ahmadjalil.com/PofBC/?view=posters&poster=rule-of-road-1920',
    )

    const sidecar = page.locator('#timeline-sidecar')
    const map = sidecar.getByTestId('native-story-map')
    let firstCanvas: Awaited<ReturnType<Locator['elementHandle']>> = null
    const steps = ['before', 'split', 'prince-george', 'coast', 'uniform', 'split', 'before']
    for (const step of steps) {
      await page
        .getByTestId(`editorial-slide-${step}-step`)
        .evaluate((element) => element.scrollIntoView({ block: 'start', behavior: 'instant' }))
      const index = ['before', 'split', 'prince-george', 'coast', 'uniform'].indexOf(step)
      await expect(sidecar).toHaveAttribute('data-active-slide', String(index))
      await expect(map.locator('canvas')).toBeVisible()
      await expect.poll(async () => (await inspectMap(map))?.districts ?? 0).toBeGreaterThan(0)
      await expect.poll(async () => (await inspectMap(map))?.moving).toBe(false)
      if (!firstCanvas) firstCanvas = await map.locator('canvas').elementHandle()
      expect(await firstCanvas?.evaluate((element) => element.isConnected)).toBe(true)
      const state = (await inspectMap(map))!
      if (step === 'before') {
        expect(state.colors).toContain('#aa4a3a')
        expect(state.colors).not.toContain('#236b76')
      } else if (step === 'uniform') {
        expect(state.colors).toContain('#236b76')
        expect(state.colors).not.toContain('#aa4a3a')
      } else {
        expect(state.colors).toContain('#aa4a3a')
        expect(state.colors).toContain('#236b76')
      }
      if (step === 'prince-george') {
        expect(state.center[0]).toBeCloseTo(-122.7497, 3)
        expect(state.center[1]).toBeCloseTo(53.9171, 3)
      }
      if (step === 'split') await page.screenshot({ path: testInfo.outputPath(`timeline-${width}.png`) })
    }

    await page.getByRole('button', { name: 'The dividing line', exact: true }).click()
    const tour = page.locator('#boundary-tour')
    await tour.scrollIntoViewIfNeeded()
    for (const index of [0, 1, 2, 3, 4, 5, 3, 0]) {
      await tour.getByRole('button', { name: `Stop ${index + 1}`, exact: true }).click()
      await expect(tour).toHaveAttribute('data-active-place', String(index))
      await expect(tour.locator(`#boundary-stop-s0${index + 1}`).getByRole('img')).toHaveAttribute(
        'src',
        new RegExp(`boundary-S0${index + 1}\\.svg$`),
      )
      await expect
        .poll(async () => (await inspectMap(tour.getByTestId('native-story-map')))?.districts ?? 0)
        .toBeGreaterThan(0)
      if (index === 3) await page.screenshot({ path: testInfo.outputPath(`boundary-${width}.png`) })
    }

    const compare = page.locator('#changeover-comparison')
    await compare.scrollIntoViewIfNeeded()
    await expect(compare.locator('canvas')).toHaveCount(2)
    const slider = compare.getByRole('slider')
    await slider.focus()
    await slider.press('End')
    await expect(slider).toHaveAttribute('aria-valuenow', '100')
    await slider.press('Home')
    await expect(slider).toHaveAttribute('aria-valuenow', '0')
    await slider.press('ArrowRight')
    await expect(slider).toHaveAttribute('aria-valuenow', '1')

    const explorer = page.locator('#explore-timeline').getByTestId('native-story-map')
    for (const [label, layer] of [
      ['Before July 15, 1920', 'districts-left'],
      ['July 15, 1920: split rules', 'districts-split'],
      ['January 1, 1922, 6 a.m.', 'districts-right'],
    ]) {
      await page.getByRole('button', { name: label, exact: true }).click()
      // The standalone map mounts near the viewport; phone controls can sit
      // above that threshold, so approach the map as a reader would.
      await page.locator('#explore-timeline').scrollIntoViewIfNeeded()
      await expect(explorer).toHaveAttribute('data-view-layers', layer)
      await expect.poll(async () => (await inspectMap(explorer))?.districts ?? 0).toBeGreaterThan(0)
    }
    await page.getByRole('button', { name: 'Sources & map', exact: true }).click()
    expect(
      await page.getByTestId('editorial-story').evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    ).toBe(true)
    expect(failedLocal).toEqual([])
    expect(errors).toEqual([])
  })
}
