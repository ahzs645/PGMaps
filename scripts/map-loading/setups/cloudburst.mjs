// Cloudburst uses an orthographic Three.js model. The paper outside its cut
// edges is transparent and expected. Sample the middle of the study area.
export const webglCanvas = '[data-cloud-terrain]'
export async function settle({ page }) {
  const start = Date.now()
  await page.waitForFunction(() => location.hash && !document.querySelector('.cb-status'))
  return { how: 'idle', ms: Date.now() - start }
}
export async function setup({ page }) {
  // Let React finish mounting the renderer before looking up its context.
  await settle({ page })
  await page.evaluate((selector) => {
    const gl = document.querySelector(selector).getContext('webgl2')
    const samples = (window.__samples = [])
    window.__mark = (mark) => samples.push({ t: performance.now(), mark })
    // WebGL discards unpreserved frames after presentation. Sample the
    // indexed terrain mesh at draw time, ignoring the small cut faces.
    const draw = gl.drawElements.bind(gl)
    const pixel = new Uint8Array(4)
    gl.drawElements = (...args) => {
      draw(...args)
      if (args[1] < 100000) return
      gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      const present = Number(gl.canvas.isConnected && gl.canvas.checkVisibility())
      samples.push({ t: performance.now(), layers: present, sources: present, empty: pixel[3] ? 0 : 1 })
    }
  }, webglCanvas)
}
export const actions = [
  {
    name: 'pan',
    async run({ page }) {
      const { x, y, width, height } = await page.locator(webglCanvas).boundingBox()
      await page.keyboard.down('Shift')
      await page.mouse.move(x + width * 0.5, y + height * 0.5)
      await page.mouse.down()
      await page.mouse.move(x + width * 0.41, y + height * 0.46, { steps: 12 })
      await page.mouse.up()
      await page.keyboard.up('Shift')
    },
  },
  ...['in', 'out'].map((name) => ({
    name: 'zoom-' + name,
    run: ({ page }) => page.getByRole('button', { name: 'Zoom ' + name, exact: true }).click(),
  })),
]
