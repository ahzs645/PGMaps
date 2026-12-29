// node memory-run.cjs <folder of LAZ tiles> <output folder>: the same page with no
// showDirectoryPicker (other browsers): reads the folder through the file input, makes each tile and
// downloads the first GeoTIFF. Real files only: Playwright skips symlinked ones.
const { chromium } = require('playwright') // the pre-installed Playwright; see README.md
const path = require('path')
const dir = process.argv[2], out = process.argv[3]
;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  page.on('console', (m) => { if (m.type() === 'error') console.log('console error', m.text().slice(0, 300)) })
  // A browser without showDirectoryPicker.
  await page.addInitScript(() => { delete window.showDirectoryPicker })
  await page.goto((process.env.PGMAPS_URL || 'http://localhost:5173') + '/dev/lidar/tiles/')
  await page.waitForSelector('text=Choose folder', { timeout: 120000 })
  console.log('buttons', await page.$$eval('button', (b) => b.map((x) => x.innerText.trim()).filter((t) => /folder/i.test(t))))
  await page.locator('input[type=file][webkitdirectory]').setInputFiles(dir)
  await page.waitForSelector('ul[aria-label="Tiles"] li', { timeout: 60000 })
  const t0 = Date.now()
  await page.getByRole('button', { name: /^Make/ }).click()
  for (;;) {
    const st = await page.$$eval('ul[aria-label="Tiles"] li', (l) => l.map((x) => x.dataset.status + ':' + x.innerText.replace(/\n/g, ' ')).join(' | '))
    if (!/waiting|working/.test(st)) { console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', st); break }
    await page.waitForTimeout(3000)
  }
  const links = await page.$$eval('button', (els) => els.map((e) => e.getAttribute('aria-label') || e.innerText.trim()).filter((t) => /download/i.test(t)))
  console.log('download controls', links)
  const dl = page.waitForEvent('download', { timeout: 15000 })
  await page.getByRole('button', { name: /^Download .*\.tif$/ }).first().click()
  const d = await dl
  await d.saveAs(path.join(out, 'memory-' + d.suggestedFilename()))
  console.log('downloaded', d.suggestedFilename())
  await page.screenshot({ path: path.join(out, 'memory.png') })
  await browser.close()
})().catch((e) => { console.log('FAILED', e.message); process.exit(1) })
