import { test as base, expect, type Locator, type Page } from '@playwright/test'
import { drawingColours, drawnColour } from '../../src/pages/dev-indoor-maps/presentation'

/** The indoor suites need WebGL, including direct runs with a system Chromium executable. */
export const test = base.extend({
  launchOptions: async ({ browserName, launchOptions }, provide) => {
    if (browserName === 'webkit') {
      await provide({ executablePath: process.env.PGMAPS_WEBKIT_EXECUTABLE_PATH })
      return
    }
    const args = new Set(launchOptions.args)
    args.add('--use-angle=swiftshader')
    args.add('--enable-unsafe-swiftshader')
    args.add('--disable-gpu-sandbox')
    // Keep software WebGL, but avoid GPU readback stalls when a dialog blurs the map.
    args.add('--disable-gpu-compositing')
    await provide({ ...launchOptions, executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH, args: [...args] })
  },
})

/** Keep the packaged visitor running but make the next copy of its routing rules unavailable. */
export async function blockRuleScripts(page: Page) {
  const restore = await page.evaluateHandle(() => {
    const make = URL.createObjectURL
    URL.createObjectURL = (part) => {
      if (part instanceof Blob && part.type === 'text/javascript') throw Error('Cannot start the rules worker')
      return make.call(URL, part)
    }
    return () => {
      URL.createObjectURL = make
    }
  })
  return async () => {
    await restore.evaluate((enable) => enable())
    await restore.dispose()
  }
}

/** Find the actual painted floor switch. Web cards and the Field host share a floor renderer. */
export async function landingPoint(overlay: Locator, dark: boolean, withCards = false) {
  const label = parseInt(drawnColour(drawingColours.lift, dark).slice(1), 16)
  let point: [number, number] | undefined
  await expect
    .poll(
      async () => {
        const result = await overlay.evaluate(
          (canvas: HTMLCanvasElement, { label, withCards }) => {
            const box = canvas.getBoundingClientRect()
            const cards = withCards
              ? ['maneuver', 'trip'].map((id) =>
                  document.querySelector('[data-testid="indoor-' + id + '"]')?.getBoundingClientRect(),
                )
              : []
            if (cards.some((rect) => !rect)) return 'waiting for directions'
            const { width, height } = canvas
            const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height)
            let ink = 0,
              totalX = 0,
              totalY = 0
            for (let i = 0; i < data.length; i += 4) {
              if (data[i + 3] < 240 || ((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]) !== label) continue
              const x = box.x + (((i / 4) % width) * box.width) / width
              const y = box.y + (Math.floor(i / 4 / width) * box.height) / height
              if (
                cards.some(
                  (card) => card && x >= card.x - 6 && x < card.right + 6 && y >= card.y - 6 && y < card.bottom + 6,
                )
              )
                return 'under the cards'
              totalX += x
              totalY += y
              ink++
            }
            return ink > 200 ? [totalX / ink, totalY / ink] : 'missing'
          },
          { label, withCards },
        )
        if (typeof result === 'string') return result
        point = [result[0], result[1]]
        return 'clear'
      },
      { timeout: 30000, message: 'The floor switch should stay in the uncovered part of the screen' },
    )
    .toBe('clear')
  return point!
}
