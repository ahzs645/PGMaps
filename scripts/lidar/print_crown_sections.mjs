/** Print the offline report and verify every cut without using a live map or network. */
import process from 'node:process'
import console from 'node:console'
import { chromium } from '@playwright/test'
import { resolve } from 'node:path'
import { strict as assert } from 'node:assert'
const [html, pdf] = process.argv.slice(2)
if (!html || !pdf) throw Error('Expected the standalone HTML and destination PDF paths')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 1250, height: 1050 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (r) =>
    r.request().url() === 'http://localhost/crown-atlas'
      ? r.fulfill({ path: resolve(html), contentType: 'text/html' })
      : r.abort(),
  )
  await page.goto('http://localhost/crown-atlas')
  await page.locator('#tree option[value="52"]').waitFor({ state: 'attached' })
  assert.equal(await page.locator('#block option').count(), 14)
  assert.equal(await page.locator('#tree option').count(), 38)
  assert.equal(await page.locator('#panels select').first().locator('option').count(), 13)
  const legend = page.locator('figcaption').nth(1)
  assert.match(await legend.innerText(), /#52 \(603\).*#36165 \(327\)/s)
  await page.uncheck('#close')
  assert.match(await legend.innerText(), /#52 \(603\).*#36165 \(327\)/s)
  await page.check('#close')
  await page.selectOption('#tree', '23')
  assert.match(await page.locator('figcaption').last().innerText(), /893 unassigned/)
  await page.evaluate('buildAtlas()')
  await page.emulateMedia({ media: 'print' })
  const pages = await page.locator('.sheet').evaluateAll((sheets) =>
    sheets.map((s) => ({
      gap: s.lastElementChild.getBoundingClientRect().top - s.children[1].getBoundingClientRect().bottom,
      images: [...s.querySelectorAll('img')].filter((i) => i.complete && i.naturalWidth).length,
      overflow: s.scrollWidth > s.clientWidth,
    })),
  )
  assert.equal(pages.length, 50)
  pages.forEach(({ gap, images, overflow }, i) => {
    assert(gap >= 6 && !overflow, 'Clipped page ' + (i + 1) + ' with ' + gap + ' px of space above footer')
    assert.equal(images, i < 4 ? 0 : 4)
  })
  assert.deepEqual(errors, [])
  await page.pdf({ path: pdf, printBackground: true, preferCSSPageSize: true })
  console.log('Verified 50 pages and 46 plan / profile comparisons')
} finally {
  await browser.close()
}
