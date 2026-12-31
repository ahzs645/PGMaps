/** Run from a PGMaps checkout with node --import tsx scripts/mini-maps/pack.ts ... */
import { open, readFile, stat } from 'node:fs/promises'
import { MAX_MINI_APP_BYTES, readMiniApp } from '../../src/lib/mapApps/miniApp'
import { maxIndexBytes } from '../../src/lib/mapApps/miniMapIndex'
import { storedZipParts } from '../../src/lib/storedZip'

const [first, second, third, fourth, ...extra] = process.argv.slice(2)
const output = fourth ?? third
const indexFile = fourth ? third : undefined

async function main() {
  const verify = first === '--check'
  if (!first || !second || extra.length || (verify ? !!output : !output)) {
    throw Error(
      'Usage: pack.ts manifest.json map.pmtiles [index.ndjson] output.pgmaps.zip  OR  pack.ts --check input.pgmaps.zip',
    )
  }
  const limit = 'Choose a map package up to 200 MiB.'
  if ((await stat(second)).size > MAX_MINI_APP_BYTES) throw Error(limit)
  let bytes: Buffer
  if (verify) {
    bytes = await readFile(second)
  } else {
    if ((await stat(first)).size > 65536) throw Error('Keep manifest.json within 64 KiB.')
    if (indexFile && (await stat(indexFile)).size > maxIndexBytes) throw Error('Keep index.ndjson within 40 MiB.')
    const parts = storedZipParts(
      {
        'manifest.json': await readFile(first),
        'map.pmtiles': await readFile(second),
        ...(indexFile ? { 'index.ndjson': await readFile(indexFile) } : {}),
      },
      MAX_MINI_APP_BYTES,
      limit,
    )
    bytes = Buffer.concat(parts)
  }
  const { manifest } = await readMiniApp({ size: bytes.length, read: (start, n) => bytes.subarray(start, start + n) })
  if (!verify) {
    const out = await open(output, 'wx')
    try {
      await out.writeFile(bytes)
    } finally {
      await out.close()
    }
  }
  console.log(manifest.title, '·', manifest.layers.length, 'layers ·', bytes.length, 'bytes')
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Could not read package.')
  process.exitCode = 1
})
