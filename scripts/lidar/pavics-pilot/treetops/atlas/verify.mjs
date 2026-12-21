// Run manually on a trusted local build, with repository Playwright and Chrome.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
if (process.argv.length !== 3) throw Error('Usage: node verify.mjs ATLAS.html')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1420, height: 898 } })
  page.setDefaultTimeout(9000)
  const issues = []
  page.on('pageerror', (err) => issues.push(err.message))
  await page.route(/^https?:/, (route) => {
    issues.push(route.request().url())
    return route.abort()
  })
  await page.goto(pathToFileURL(process.argv[2]).href)
  await page.waitForSelector('#splash', { state: 'hidden' })
  const check = async (selector, value) =>
    page.waitForFunction(
      ([selector, value]) => document.querySelector(selector)?.textContent.includes(value),
      [selector, value],
    )
  const leader = async (name, height) => {
    await check('#leader b', height)
    await check('#leader span', name)
  }
  const pick = async (id, value) => page.selectOption('#' + id, value)
  await check('#count', '4,872,648')
  await leader('1,856,169', '69.33')
  await page.click('#leader button')
  await check('#detail', '53.977370')
  await check('#detail', 'Extreme return')
  await page.click('#home')
  await pick('source', 'parks')
  await check('#count', '5,502')
  await pick('filter', 'named')
  await check('#otherCount', '2,434')
  await leader('Black Cottonwood', '35.53')
  await pick('filter', 'conifer')
  await check('#otherCount', '535')
  await leader('Douglas Fir', '32.28')
  await pick('filter', 'deciduous')
  await check('#otherCount', '1,896')
  await leader('Black Cottonwood', '35.53')
  await pick('filter', 'White Spruce')
  await leader('White Spruce', '31.00')
  await page.locator('#min').fill('60')
  await check('#rankNote', 'No measured peaks')
  assert.equal(await page.locator('#leader button').count(), 0)
  await page.locator('#min').fill('3')
  await pick('source', 'trial')
  await check('#count', '1,421')
  await pick('filter', 'Picea glauca')
  await check('#otherCount', '14 eligible')
  await page.click('#leader button')
  await check('#detail', 'Linear SVM')
  await check('#detail', 'LightGBM group')
  await page.click('#home')
  await pick('source', 'height')
  await page.fill('#query', 'Lheidli')
  await page.locator('#results button').first().click()
  await page.click('#box')
  await page.mouse.move(644, 313)
  await page.mouse.down()
  await page.mouse.move(850, 556, { steps: 8 })
  await page.mouse.up()
  await check('#rankingScope', 'Count area')
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#csv')])
  const rows = readFileSync(await file.path(), 'utf8').split('\r\n')
  const n = Number((await page.innerText('#count')).replaceAll(',', ''))
  assert(n > 1 && n < 50000)
  assert.equal(rows.length, n + 1)
  const heights = rows
    .slice(1)
    .map((r) => Number(r.split('","')[5]))
    .sort((a, b) => b - a)
  const expected = heights.slice(0, 10).map((h) => h.toFixed(2))
  assert.deepEqual(
    await page.locator('#rank button b').evaluateAll((nodes) => nodes.map((n) => n.textContent.split(' ')[0])),
    expected,
  )
  await page.click('#leader button')
  await check('#detail', 'Area rank 1')
  await check('#detail', expected[0] + ' m')
  await page.setViewportSize({ width: 390, height: 844 })
  await check('#rankingScope', 'Count area')
  await page.click('#clear')
  await check('#rankingScope', 'Citywide')
  await leader('1,856,169', '69.33')
  await page.click('#leader button')
  await check('#detail', '69.33 m')
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390)
  assert.deepEqual(issues, [])
  console.log('Atlas verified. Selection:', n, 'peaks, tallest', expected[0], 'm. No HTTP requests or page errors.')
} finally {
  await browser.close()
}
