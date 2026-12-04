// node folder-run.cjs <folder of LAZ tiles> <output folder>: runs /dev/lidar/tiles/ on the folder in
// headless Chrome through an origin-private folder standing in for the folder picker, logs each
// tile's progress, pulls the outputs back, then reloads to check the finished tiles are picked up.
// Set PGMAPS_URL to the dev server's address (default http://localhost:5173).
const { chromium } = require('playwright') // the pre-installed Playwright; see README.md
const fs = require('fs'), path = require('path')
const dir = process.argv[2], out = process.argv[3]
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.laz')).map((f) => path.join(dir, f))
;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  page.on('console', (m) => { if (m.type() === 'error') console.log('console error', m.text().slice(0, 300)) })
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  await page.goto((process.env.PGMAPS_URL || 'http://localhost:5173') + '/dev/lidar/tiles/')
  await page.waitForSelector('text=Choose folder', { timeout: 120000 })
  // Seed an origin-private folder with the tiles and hand it out as the picked folder.
  await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.id = 'seed'; document.body.append(i) })
  await page.setInputFiles('#seed', files)
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    try { await root.removeEntry('tiles', { recursive: true }) } catch {}
    const tiles = await root.getDirectoryHandle('tiles', { create: true })
    for (const f of document.getElementById('seed').files) {
      const w = await (await tiles.getFileHandle(f.name, { create: true })).createWritable()
      await w.write(f); await w.close()
    }
    window.showDirectoryPicker = async () => tiles
  })
  const t0 = Date.now()
  await page.getByRole('button', { name: 'Choose folder' }).click()
  await page.waitForSelector('ul[aria-label="Tiles"] li', { timeout: 60000 })
  await page.getByRole('button', { name: /Make 3 tiles/ }).click()
  let last = ''
  for (;;) {
    const st = await page.$$eval('ul[aria-label="Tiles"] li', (lis) => lis.map((l) => l.dataset.status + ':' + l.innerText.replace(/\n/g, ' ')).join(' | '))
    if (st !== last) { console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', st); last = st }
    if (!/waiting|working/.test(st) || Date.now() - t0 > 1200000) break
    await page.waitForTimeout(3000)
  }
  console.log('run seconds', (Date.now() - t0) / 1000)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: path.join(out, 'run.png') })
  const listing = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const chm = await (await root.getDirectoryHandle('tiles')).getDirectoryHandle('chm-1m')
    const out = {}
    for await (const [name, h] of chm.entries()) {
      const f = await h.getFile()
      if (name.endsWith('.json') || name.endsWith('.vrt')) out[name] = await f.text()
      else out[name] = f.size
    }
    return out
  })
  fs.writeFileSync(path.join(out, 'listing.json'), JSON.stringify(listing, null, 1))
  // Every GeoTIFF back to node.
  for (const name of Object.keys(listing).filter((n) => n.endsWith('.tif'))) {
    const b64 = await page.evaluate(async (name) => {
      const root = await navigator.storage.getDirectory()
      const f = await (await (await (await root.getDirectoryHandle('tiles')).getDirectoryHandle('chm-1m')).getFileHandle(name)).getFile()
      const u = new Uint8Array(await f.arrayBuffer()); let s = ''
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000))
      return btoa(s)
    }, name)
    fs.writeFileSync(path.join(out, name), Buffer.from(b64, 'base64'))
  }
  // A fresh visit picks the finished tiles up again.
  await page.reload()
  await page.waitForSelector('text=Choose folder', { timeout: 120000 })
  await page.evaluate(async () => { const root = await navigator.storage.getDirectory(); const tiles = await root.getDirectoryHandle('tiles'); window.showDirectoryPicker = async () => tiles })
  await page.getByRole('button', { name: 'Choose folder' }).click()
  await page.waitForSelector('ul[aria-label="Tiles"] li', { timeout: 60000 })
  await page.waitForTimeout(2000)
  console.log('after reload', await page.$$eval('ul[aria-label="Tiles"] li', (lis) => lis.map((l) => l.dataset.status + ':' + l.innerText.replace(/\n/g, ' ')).join(' | ')))
  console.log('button', await page.locator('button:has-text("All made"), button:has-text("Make")').first().innerText())
  await page.screenshot({ path: path.join(out, 'resumed.png') })
  await browser.close()
})()
