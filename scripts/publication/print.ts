import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pngWithDpi } from '../../src/features/publication/download'

type Dpi = 300 | 600
declare const PGMapsPrint: {
  vectorPdf: typeof import('../../src/features/publication/pdf').vectorPdf
  rasterizeChart: typeof import('@pgmaps/geo-toolkit/visualizations/react').rasterizeChart
  base64: typeof import('../../src/features/publication/base64').base64
}

// A library build inlines the two font assets, including ?url imports. No
// application config, public directory, HTTP listener or disk bundle is needed.
async function browserLibrary() {
  const { build } = await import('vite')
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const entry = join(root, 'publication-printer.js')
  const result = await build({
    root,
    configFile: false,
    publicDir: false,
    envFile: false,
    logLevel: 'error',
    resolve: { alias: { '@': join(root, 'src') } },
    plugins: [
      {
        name: 'pgmaps-publication-printer',
        resolveId: (id) => (id === entry ? id : undefined),
        load(id) {
          if (id === entry)
            return `
            export { vectorPdf } from '@/features/publication/pdf'
            export { base64 } from '@/features/publication/base64'
            export { rasterizeChart } from '@pgmaps/geo-toolkit/visualizations/react'
          `
        },
      },
    ],
    build: {
      lib: { entry, name: 'PGMapsPrint', formats: ['iife'] },
      write: false,
      target: 'es2022',
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!('output' in bundle) || bundle.output.length !== 1 || bundle.output[0].type !== 'chunk')
    throw Error('The print renderer must be a single self-contained library.')
  return bundle.output[0].code
}

// Executed inside the isolated browser. Pass only the in-memory SVG produced
// by PGMaps, never a user-supplied file or URL.
async function render({ svg, dpi }: { svg: string; dpi: Dpi }) {
  const { vectorPdf, rasterizeChart, base64 } = PGMapsPrint
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  const width = root.getAttribute('width') ?? ''
  const height = root.getAttribute('height') ?? ''
  const w = Number.parseFloat(width)
  const h = Number.parseFloat(height)
  if (
    root.localName !== 'svg' ||
    !width.endsWith('mm') ||
    !height.endsWith('mm') ||
    !(w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h))
  )
    throw Error('A PGMaps print figure with millimetre page dimensions is required.')
  if (root.ownerDocument.doctype || root.querySelector('script, foreignObject, style'))
    throw Error('The print figure must contain only PGMaps artwork.')
  for (const image of root.querySelectorAll('image')) {
    const uri = image.getAttribute('href') ?? image.getAttribute('xlink:href') ?? ''
    if (!/^data:image\/(png|jpeg);base64,/.test(uri)) throw Error('Only embedded PNG and JPEG images can be printed.')
  }
  const title = root.querySelector('title')?.textContent ?? 'PGMaps'
  const description = root.querySelector('desc')?.textContent ?? ''
  const pdf = await vectorPdf(svg, w, h, title, description)
  const blob = new Blob([svg], { type: 'image/svg+xml' })
  const png = await rasterizeChart({ blob, width: w, height: h }, 'image/png', dpi / 25.4)
  return {
    pdf: base64(new Uint8Array(await pdf.arrayBuffer())),
    png: base64(new Uint8Array(await png.arrayBuffer())),
  }
}

export async function startPrinter() {
  const { chromium } = await import('@playwright/test')
  const code = await browserLibrary()
  const digest = createHash('sha256').update(code).digest('base64')
  const browser = await chromium
    .launch({ executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH })
    .catch((cause: Error) => {
      throw Error(
        `Could not start Chromium. Run "npx playwright install chromium" or set PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH. ${cause.message}`,
      )
    })
  return {
    async print(svg: string, out: string, dpi: Dpi) {
      const page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
      try {
        await page.route('**/*', (route) => route.abort())
        await page.setContent(`<meta http-equiv="Content-Security-Policy"
          content="default-src 'none'; script-src 'sha256-${digest}'; img-src blob: data:; connect-src data:; style-src 'unsafe-inline'; font-src data:">`)
        await page.addScriptTag({ content: code })
        const { pdf, png } = await page.evaluate(render, { svg, dpi })
        await writeFile(join(out, 'figure.pdf'), Buffer.from(pdf, 'base64'), { flag: 'wx' })
        await writeFile(join(out, 'figure.png'), pngWithDpi(Buffer.from(png, 'base64'), dpi), { flag: 'wx' })
      } finally {
        await page.close()
      }
    },
    close: () => browser.close(),
  }
}
