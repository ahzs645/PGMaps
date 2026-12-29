// Manual visual check against the live site. Keep the resulting captures private.
import { readFile, writeFile } from 'node:fs/promises'
import { URL } from 'node:url'
import process from 'node:process'
import console from 'node:console'
import { chromium } from 'playwright'

const reference = 'https://joshpuckett.me/middle-earth'
const local = 'http://127.0.0.1/Middle-earth.html'
const html = await readFile(new URL('./dist/Middle-earth.html', import.meta.url))
const template = await readFile(new URL('./comparison.html', import.meta.url), 'utf8')
const browser = await chromium.launch({
  executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
  proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1' } : undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-accelerated-2d-canvas'],
})
const views = new Map()
const detail = process.env.DETAIL === '1'

// The reference paints its scale on a canvas. At this viewport the mountain
// hatching covers about 20% of the central area at the pause, versus 5% on
// the route. Sample the rendered frames, since a fixed delay misses this cue
// on a busy GPU. This identifies a scene, it isn't a measure of similarity.
async function capturePass(page) {
  const end = Date.now() + 22000
  await page.waitForTimeout(4200)
  do {
    const bytes = await page.screenshot({ type: 'jpeg', quality: 92 })
    const density = await page.evaluate(async (bytes) => {
      const image = await globalThis.createImageBitmap(new globalThis.Blob([bytes], { type: 'image/jpeg' }))
      const canvas = new globalThis.OffscreenCanvas(1040, 395)
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, -120, -120)
      image.close()
      const pixels = ctx.getImageData(0, 0, 1040, 395).data
      let dark = 0
      for (let i = 1; i < pixels.length; i += 4) if (pixels[i] < 100) dark++
      return dark / (1040 * 395)
    }, new Uint8Array(bytes))
    if (density > 0.18) return bytes
    await page.waitForTimeout(200)
  } while (Date.now() < end)
  throw new Error('The live map did not reach the expected stone giants view')
}
// Recorded cursor positions in CSS pixels. Keep the focus on the ridge
// as the browser rounds wheel coordinates at each successive magnification.
async function detailViews(page, shot, wide) {
  let scale = wide ? 1323 / 1430 : 800 / 1430
  async function wheel(x, y, z, deltaY = -Math.log(z / scale) / 0.0024) {
    await page.evaluate(
      ({ clientX, clientY, deltaY }) => {
        const target =
          globalThis.document.querySelector('.maplibregl-canvas') ??
          globalThis.document.elementFromPoint(globalThis.innerWidth / 2, globalThis.innerHeight / 2)
        target.dispatchEvent(
          new globalThis.WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            clientX,
            clientY,
            deltaY,
          }),
        )
      },
      { clientX: x, clientY: y, deltaY },
    )
    scale = z
  }
  async function reset() {
    // Overshoot the minimum so both maps clamp the horizontal centre.
    // An exact inverse wheel delta can land just above the fitted scale.
    await wheel(640, 400, 800 / 1430, 5000)
    await page.evaluate(
      () => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))),
    )
    await page.waitForTimeout(1800)
  }
  if (wide) {
    // Same 1280 × 800 crop size as the detail pages, without rescaling.
    await shot(
      'Mirkwood and the pass',
      'Check the initials, forest openings, mountain caption and dotted road.',
      undefined,
      { x: 595, y: 103 },
    )
    await shot('The Sundering Seas', 'Follow the contours up to the cleared rectangle behind the whole name.', 0, {
      x: 0,
      y: 301,
    })
    await shot('Umbar', 'Check the regional lettering behind the lower controls.', 0, { x: 429, y: 523 })
    await wheel(414, 657, 1.37)
    await shot('The Sundering Seas · 1.37×', 'Compare the ends of the contours again after zooming.', undefined, {
      x: 0,
      y: 264,
    })
    return
  }
  await shot('Fitted map', 'Compare the western coast and the lake in the east.')
  for (const [x, y, z] of [
    [745, 190, 1.05],
    [746, 190, 1.5],
    [746, 191, 2],
    [746, 191, 3],
    [747, 191, 4.85],
    [747, 192, 7.5],
    [747, 192, 11],
    [747, 192, 18],
    [747, 192, 32],
  ]) {
    await wheel(x, y, z)
    await shot(
      'Mirkwood · ' + z + '×',
      'Watch the changes in lettering, trees, webs, road dots and relief across zoom levels.',
    )
  }
  await reset()
  for (const z of [1.1, 2.5]) {
    await wheel(906, 312, z)
    await shot(
      'Sea of Rhûn · ' + z + '×',
      'Check where the innermost ring stops and resumes beside each line of lettering.',
    )
  }
  await reset()
  await wheel(640, 170, 2.2)
  await shot('Woodland Realm · 2.2×', 'Check the faint lettering over the forest and the names west of the river.')
  await wheel(640, 760, 4)
  await shot('Loeg Ningloron · 4×', 'Compare the reeds, the name on the river and the space below Ningloron.')
  await wheel(680, 762, 6)
  await shot('Dol Guldur · 6×', 'Look for upright lettering in the opening and conifers among the broad leaves.')
  await reset()
  await wheel(328, 347, 9.2)
  await shot(
    'Eryn Vorn · 9.2×',
    'Check the individual pines, the strip of land at the edge and the three thin offshore lines.',
  )
  await reset()
  await wheel(327, 116, 2.5)
  await shot('Himling · 2.5×', 'The contour ends should stop above the island name and resume just below it.')
}

async function capture(url, portrait, motion = false, wide = false) {
  const page = await browser.newPage({
    colorScheme: detail ? 'dark' : 'light',
    viewport: wide
      ? { width: 2093, height: 1323 }
      : portrait
        ? { width: 390, height: 844 }
        : { width: 1280, height: 800 },
    reducedMotion: motion ? 'no-preference' : 'reduce',
    hasTouch: portrait,
    isMobile: portrait,
  })
  page.setDefaultTimeout(180000)
  if (url === local)
    await page.route('**/*', (route) =>
      route.request().url().split('?')[0] === local
        ? route.fulfill({ contentType: 'text/html', body: html })
        : route.abort(),
    )
  else await page.route('**/_vercel/insights/**', (route) => route.abort())
  const pick = (title) => page.getByText(title, { exact: true }).first().click()
  const next = (name) => page.getByRole('button', { name, exact: true }).click()
  async function shot(title, note, delay = url === local ? 600 : 1800, crop) {
    const name = (portrait ? 'Phone · ' : '') + title
    const view = views.get(name) ?? { name, portrait, note }
    await page.mouse.move(0, 0)
    // Wait for the reference's worker to finish painting after a change.
    if (delay) await page.waitForTimeout(delay)
    if (url === local && (!motion || title === 'Stone giants' || title === 'Return to the route')) {
      await page.locator('.sheet[data-terrain="ready"]').waitFor()
      await page.locator('.annotations[data-letters="ready"]').waitFor()
    }
    if (url === local && title === 'Ink reveal') {
      // Waiting a fixed interval can land before the very first pool if
      // the browser throttles animation frames during startup.
      await page.waitForFunction(() => {
        const canvas = globalThis.document.querySelector('.reveal canvas')
        if (!canvas) return true
        if (canvas.width !== globalThis.innerWidth) return false
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        let exposed = 0
        for (let i = 3; i < pixels.length; i += 400) if (pixels[i] < 128) exposed++
        return exposed > pixels.length / 2000
      })
    }
    const bytes =
      url === reference && title === 'Stone giants'
        ? await capturePass(page)
        : await page.screenshot({
            type: 'jpeg',
            quality: detail ? 98 : 92,
            clip: crop && { ...crop, width: 1280, height: 800 },
          })
    const side = url === local ? 'b' : 'a'
    view[side] = 'data:image/jpeg;base64,' + bytes.toString('base64')
    views.set(name, view)
    console.log(side === 'a' ? 'Reference' : 'GeoToolkit', name)
  }
  try {
    if (motion) {
      // Sample the same milestones with animation enabled. This is a visual
      // check. The two renderers have different frame rates and ink patterns.
      await page.goto(url + '?read=hobbit-3', { waitUntil: 'commit' })
      await page.locator('[data-phase="title"]').first().waitFor({ state: 'attached' })
      await shot('Title plate', 'The title stays up until all map assets have loaded.', 0)
      await page.locator('[data-phase="reveal"]').first().waitFor({ state: 'attached' })
      await shot(
        'Ink reveal',
        'Sample after first paint. The ink pattern and amount revealed vary with the renderer and frame rate.',
        url === local ? 950 : 850,
      )
      if (url === reference) await page.locator('a[data-shown=true]').first().waitFor()
      await page.getByRole('button', { name: 'Next chapter', exact: true }).waitFor()
      await page.waitForTimeout(3000)
      await next('Next chapter')
      const started = Date.now()
      if (url === local) await page.locator('.sheet[data-scale="40.0000"]').waitFor()
      await shot(
        'Stone giants',
        'Chapter four pauses over the pass. Compare the terrain, characters and chapter controls.',
        url === local ? 650 : 0,
      )
      await shot(
        'Return to the route',
        'Check the framing and the two groups after the trip through the mountains.',
        Math.max(0, 21300 - (Date.now() - started)),
      )
      return
    }
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    if (url === reference) await page.locator('a[data-shown=true]').first().waitFor()
    if (detail) {
      if (url === local) await page.locator('.player').first().waitFor()
      await detailViews(page, shot, wide)
      return
    }
    await page.getByText('Journeys', { exact: true }).first().waitFor()
    await shot('Overview', 'Compare the coast, forests, mountain strokes and lettering.')
    await pick('Journeys')
    await shot('Journey menu', 'Check the grouping, text size and available height.')
    const route = portrait ? 'The Fellowship' : 'There and Back Again'
    await pick(route)
    await shot(route, 'Compare route framing and changes of travel mode.')
    await next('Next stop')
    await shot(portrait ? 'Rivendell' : 'Bag End', 'Compare the first stop, its date and nearby labels.')
    if (portrait) return
    await next('Next stop')
    await shot('Trollshaws', 'Inspect the second stop and the completed portion of the route.')
    await next('Close the journey')
    await page.keyboard.press('0')
    await pick('Follow along')
    await shot('Book menu', 'Check the order and presentation of the four books.')
    await pick('The Hobbit')
    await shot('An Unexpected Party', 'Check the group at Hobbiton and the chapter selector.')
    await next('Next chapter')
    await shot('Roast Mutton', 'Compare the route across the Shire at the end of chapter two.')
  } finally {
    await page.close()
  }
}
try {
  if (detail) {
    for (const wide of [true, false]) {
      await capture(reference, false, false, wide)
      await capture(local, false, false, wide)
    }
  } else {
    for (const phone of [false, true]) {
      await capture(reference, phone)
      await capture(local, phone)
    }
    await capture(reference, false, true)
    await capture(local, false, true)
  }
  if ([...views.values()].some((v) => !v.a || !v.b)) throw Error('Incomplete comparison')
  await writeFile(
    new URL(detail ? './dist/Details.html' : './dist/Comparison.html', import.meta.url),
    template.replace('__DATA__', () => JSON.stringify([...views.values()])),
  )
} finally {
  await browser.close()
}
