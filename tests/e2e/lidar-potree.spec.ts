import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { brotliCompressSync } from 'node:zlib'
import { choose, expectSelected } from './styled-select'

test.use({
  serviceWorkers: 'block',
  viewport: { width: 1360, height: 860 },
  launchOptions: {
    ...(process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH
      ? { executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH }
      : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'],
  },
})
test.setTimeout(120_000)

// A small, independent Potree 2 encoder. The centre return is directly
// under the Top camera. Switching to Front puts return 2 at the centre.
type Point = [x: number, y: number, z: number, id: number]
function morton(...values: number[]) {
  let word = 0n
  for (const [axis, value] of values.entries())
    for (let bit = 0; bit < 16; bit++) word |= BigInt((value >> bit) & 1) << BigInt(3 * bit + axis)
  return word
}

function node(points: Point[]) {
  const n = points.length
  const bytes = Buffer.alloc(35 * n)
  for (const [i, [x, y, z, id]] of points.entries()) {
    bytes.writeBigUInt64LE(morton(x, y, z), i * 16 + 8)
    bytes.writeBigUInt64LE(morton((100 + id) * 256, 200 * 256, 50 * 256), 16 * n + i * 8)
    bytes.writeUInt32LE(id, 24 * n + i * 4)
    bytes.writeInt32LE(id === 4 ? 0 : id + 10, 28 * n + i * 4)
    bytes.writeUInt16LE(7, 32 * n + i * 2)
    bytes.writeUInt8(id === 1 ? 4 : 0, 34 * n + i)
  }
  return brotliCompressSync(bytes)
}

function potree(missingChild: boolean) {
  // The lowest overview return lies outside both crops. All detail heights
  // must still use its 100 m elevation as their reference.
  const root = node([
    [10, 10, 4, 4],
    [1, 1, 0, 0],
  ])
  const child = node([
    [10, 8, 2, 2],
    [11, 9, 1, 5],
    [13, 7, 1, 3],
    [12, 9, 3, 1],
  ])
  if (missingChild) child.fill(0)
  // Child 4 occupies the southeast, lower octant. Store it before the root.
  const hierarchy = Buffer.alloc(44)
  hierarchy.writeUInt8(1 << 4, 1)
  hierarchy.writeUInt32LE(2, 2)
  hierarchy.writeBigUInt64LE(BigInt(child.length), 6)
  hierarchy.writeBigUInt64LE(BigInt(root.length), 14)
  hierarchy.writeUInt8(1, 22)
  hierarchy.writeUInt32LE(4, 24)
  hierarchy.writeBigUInt64LE(BigInt(child.length), 36)
  const attribute = (name: string, type: string, elementSize: number, numElements = 1) => ({
    name,
    type,
    elementSize,
    numElements,
    size: numElements * elementSize,
  })
  const metadata = {
    version: '2.0',
    name: 'Synthetic stand',
    points: 6,
    encoding: 'BROTLI',
    projection: 'EPSG:3005',
    scale: [1, 1, 1],
    offset: [1163000, 886000, 100],
    boundingBox: { min: [1163000, 886000, 100], max: [1163020, 886020, 120] },
    hierarchy: { firstChunkSize: hierarchy.length, depth: 1, stepSize: 4 },
    attributes: [
      attribute('position', 'int32', 4, 3),
      attribute('rgb', 'uint16', 2, 3),
      attribute('OriginalPointIndex', 'uint32', 4),
      attribute('PredInstance_FoMa', 'int32', 4),
      attribute('coloring_id_fm', 'uint16', 2),
      attribute('classification flags', 'uint8', 1),
    ],
  }
  return [
    { name: 'octree.bin', mimeType: 'application/octet-stream', buffer: Buffer.concat([child, root]) },
    { name: 'metadata.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(metadata)) },
    { name: 'hierarchy.bin', mimeType: 'application/octet-stream', buffer: hierarchy },
  ]
}

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true })
const stage = (scope: Page | Locator) => scope.locator('[aria-label="Interactive scene"] canvas')
const selection = (scope: Page | Locator) => scope.getByLabel('Scene selection', { exact: true })

async function pickCentre(scope: Page | Locator) {
  const canvas = stage(scope)
  // The detail canvas is replaced on a width change. Its first animation
  // frame sizes the drawing buffer used for picking.
  await expect
    .poll(() =>
      canvas.evaluate(
        (node: HTMLCanvasElement) =>
          node.clientWidth > 0 &&
          node.clientHeight > 0 &&
          node.width === Math.round(node.clientWidth * devicePixelRatio) &&
          node.height === Math.round(node.clientHeight * devicePixelRatio),
      ),
    )
    .toBe(true)
  await canvas.press('Enter')
}

async function inspect(page: Page, missingChild: boolean) {
  // Open directly into the import flow, independent of the optional example surveys.
  // A dev-server reload would discard the tab's user-supplied File objects.
  await page.routeWebSocket('**/*', () => {})
  await page.goto('/dev/lidar/explorer/#file=potree', { waitUntil: 'domcontentloaded' })
  const plot = page.getByLabel('Forest plot', { exact: true })
  const open = page.getByRole('dialog', { name: 'Open a point cloud' })
  await expect(open).toBeVisible({ timeout: 60_000 })
  const origin = new URL(page.url()).origin
  const unexpected: string[] = []
  await page.route('**/*', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() !== 'GET' || (url.protocol.startsWith('http') && url.origin !== origin)) {
      unexpected.push(request.method() + ' ' + url.origin)
      return route.abort()
    }
    return route.continue()
  })
  await open.getByLabel('Potree 2 files').setInputFiles(potree(missingChild))
  await expect(open).toContainText('2 of 6 returns')
  const depth = open.getByRole('combobox', { name: 'Preview depth' })
  if (missingChild) await expect(depth).toHaveCount(0)
  else await expectSelected(depth, '0')
  await choose(open.getByRole('combobox', { name: 'Unassigned segment IDs' }), '-1')
  await choose(open.getByRole('combobox', { name: 'Vertical reference' }), 'source')
  await button(open, 'Open in 3D').click()
  await expectSelected(plot, 'local', { timeout: 60_000 })
  await expect(page.getByLabel('LiDAR scene explorer', { exact: true }).locator('footer')).toContainText(
    '2 of 6 returns',
  )
  await choose(page.getByLabel('Camera view', { exact: true }), 'Top')
  await pickCentre(page)
  await expect(selection(page)).toContainText('Return 4.')
  await button(page, 'Inspect finer detail').click()
  const dialog = page.getByRole('dialog', { name: 'Finer detail' })
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL('/dev/lidar/explorer/')
  return { dialog, unexpected }
}

async function verifyDetail(page: Page, dialog: Locator, width: 5 | 10) {
  const ids = width === 10 ? [4, 2, 5, 3] : [4, 2, 5]
  await expect(button(dialog, width + ' m')).toHaveAttribute('aria-pressed', 'true')
  const alert = dialog.getByRole('alert')
  await expect(alert.or(button(dialog, 'Download detail CSV'))).toBeVisible({ timeout: 45_000 })
  expect(await alert.allTextContents()).toEqual([])
  await expect(dialog).toContainText(ids.length + ' returns · Levels 0–1 · 6 read before cropping')
  await expect(selection(dialog)).toContainText('Return 4.')
  await expect(button(dialog, 'Inspect finer detail')).toHaveCount(0)
  await stage(dialog).press('d')
  await expect(selection(dialog)).toContainText('Select a start point.')
  await pickCentre(dialog)
  await expect(selection(dialog)).toContainText('Start at return 4.')
  await choose(dialog.getByLabel('Camera view', { exact: true }), 'Front')
  await pickCentre(dialog)
  await expect(selection(dialog)).toHaveText('Distance 2.828 metres. Horizontal 2 metres. Vertical -2 metres.')
  await stage(dialog).press('Escape')
  await expect(button(dialog, 'Measure distance')).toHaveAttribute('aria-pressed', 'false')

  const downloading = page.waitForEvent('download')
  await button(dialog, 'Download detail CSV').click()
  const csv = await downloading
  expect(csv.suggestedFilename()).toBe('lidar-' + width + 'm-points.csv')
  const [header, ...rows] = (await readFile(await csv.path(), 'utf8'))
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(','))
  const field = (name: string) => rows.map((row) => row[header.indexOf(name)])
  expect(field('source_index')).toEqual(ids.map(String))
  expect(field('r')).toEqual(ids.map((id) => String(100 + id)))
  expect(field('segment')[0]).toBe('0')
  expect(field('display_group')[0]).toBe('7')
  expect(field('east_m')[0]).toBe('1163010')
  expect(field('north_m')[0]).toBe('886010')
  expect(field('height_m')[0]).toBe('4')
  expect(field('source_elevation_m')[0]).toBe('104')
  expect(field('z_offset_m')[0]).toBe('100')
  expect(field('height_basis')[0]).toBe('relative to overview minimum source z')
  expect(field('scope')[0]).toBe(width + ' m detail sample')
  expect(field('source_returns')[0]).toBe('6')
  expect(field('loaded_returns')[0]).toBe(String(ids.length))
}

async function back(page: Page, dialog: Locator, unexpected: string[]) {
  await button(dialog, 'Back to overview').click()
  await expect(dialog).toHaveCount(0)
  await expect(selection(page)).toContainText('Return 4.')
  await expect(button(page, 'Inspect finer detail')).toBeFocused()
  await expectSelected(page.getByLabel('Camera view', { exact: true }), 'Top')
  await expect(page.getByLabel('LiDAR scene explorer', { exact: true }).locator('footer')).toContainText(
    '2 of 6 returns',
  )
  await expect(page).toHaveURL('/dev/lidar/explorer/')
  expect(unexpected).toEqual([])
}

test('refines a local Potree return, measures and exports both widths without changing the overview', async ({
  page,
}) => {
  const { dialog, unexpected } = await inspect(page, false)
  await verifyDetail(page, dialog, 10)
  await button(dialog, '5 m').click()
  await verifyDetail(page, dialog, 5)
  await back(page, dialog, unexpected)
})

test('reports unavailable detail for a missing Potree child and keeps the selected return', async ({ page }) => {
  const { dialog, unexpected } = await inspect(page, true)
  const alert = dialog.getByRole('alert')
  await expect(alert).toContainText('Finer detail unavailable here')
  await expect(alert).toContainText('No complete finer Potree level')
  await expect(alert).toContainText('Try the smaller 5 m square.')
  await button(dialog, '5 m').click()
  await expect(button(dialog, '5 m')).toHaveAttribute('aria-pressed', 'true')
  await expect(alert).toContainText('No complete finer Potree level')
  await expect(alert).not.toContainText('Try the smaller 5 m square.')
  await expect(stage(dialog)).toHaveCount(0)
  await expect(button(dialog, 'Download detail CSV')).toHaveCount(0)
  await back(page, dialog, unexpected)
})
