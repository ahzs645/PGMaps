// Run with PGMAPS_MINI_APP_ZIP pointing to a local hiking archive, the
// Mini maps URL and --center on a known loop. No GPS permission is needed.
// Optionally set PGMAPS_LOOP_VIA to a visible trail point (longitude,latitude).
// PGMAPS_LOOP_ADJUST=1 also moves the slider from 3 to 4 km before measuring.
import process from 'node:process'
import { setup as collapseLegend } from './mini-apps.mjs'
export { beforeMap } from './mini-apps.mjs'

export async function setup({ page }) {
  await collapseLegend({ page })
  const press = (name) => page.getByRole('button', { name, exact: true }).click()
  await press('Plan a loop')
  await press('Map centre')
  await press('Find loop')
  await page.getByRole('img', { name: 'Loop start and finish' }).waitFor()
  const layers = ['route-layer-loop-path', 'route-layer-loop-outline']
  if (process.env.PGMAPS_LOOP_VIA) {
    await page.waitForFunction(() => !globalThis.__m.isMoving())
    const { x, y } = await page.evaluate((point) => {
      const map = globalThis.__m
      const screen = map.project(point)
      const canvas = map.getCanvas().getBoundingClientRect()
      return { x: canvas.left + screen.x, y: canvas.top + screen.y }
    }, process.env.PGMAPS_LOOP_VIA.split(',').map(Number))
    await page.mouse.click(x, y)
    await press('Include trail')
    const required = await page.waitForFunction(
      () => globalThis.__m.getStyle().layers.find((layer) => layer.id.startsWith('route-layer-loop-via-'))?.id,
    )
    await page.getByRole('img', { name: 'Loop start and finish' }).waitFor()
    layers.push(await required.jsonValue())
  }
  if (process.env.PGMAPS_LOOP_ADJUST === '1') {
    const slider = page.getByRole('slider', { name: 'Kilometres' })
    const previous = await page.evaluate(async () => {
      const data = await globalThis.__m.getSource('route-source-loop-path').getData()
      return JSON.stringify(data.geometry)
    })
    await slider.press('ArrowRight')
    await slider.press('ArrowRight')
    await page.getByText('4.0 km', { exact: true }).waitFor()
    if (process.env.PGMAPS_LOOP_VIA) await page.getByText('1 included', { exact: true }).waitFor()
    await page.waitForFunction(async (before) => {
      const data = await globalThis.__m.getSource('route-source-loop-path')?.getData()
      return data && JSON.stringify(data.geometry) !== before
    }, previous)
  }
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !globalThis.__m.isMoving())
  return { layers }
}
