/** The page that shows a splat, in a folder of its own: `viewer.html` and `viewer.js` with all they import. */
import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'

export async function buildViewer(folder) {
  await mkdir(folder, { recursive: true })
  const { build } = await import('esbuild')
  await build({
    entryPoints: [fileURLToPath(new URL('./viewer.js', import.meta.url))],
    outfile: path.join(folder, 'viewer.js'),
    bundle: true,
    minify: true,
    format: 'esm',
    logLevel: 'warning',
  })
  await copyFile(new URL('./viewer.html', import.meta.url), path.join(folder, 'index.html'))
}
