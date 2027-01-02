import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { tsImport } from 'tsx/esm/api'

const previews = new Map([
  ['explorer/nazko.preview', 0],
  ['explorer/terrain.preview', 1],
  ['explorer/3792.preview', 27],
  ['explorer/3793.preview', 28],
])

// Match the local survey reader's fingerprints and limits. Recompress the
// verified payload to keep any local filenames and comments out of the HTML.
async function reviewBytes(bytes, index) {
  const { REVIEW_HASHES, ARCHIVE_HASH } = await tsImport(
    '../../src/pages/dev-lidar/explorer/reviewHashes.ts',
    import.meta.url,
  )
  if (bytes.length > 12 * 1024 ** 2) throw Error('Oversized survey member.')
  const raw = gunzipSync(bytes, { maxOutputLength: index === 1 ? 100000 : 40 * 1024 ** 2 })
  const hash = createHash('sha256').update(raw).digest('hex')
  if (hash !== REVIEW_HASHES[index] && !(index === 0 && hash === ARCHIVE_HASH))
    throw Error('Survey member did not match the reviewed source.')
  return gzipSync(raw)
}

// Keep large data URLs in non-executable ASCII blocks outside the JS parser.
// Removing each block releases the DOM copy on import.
export function portablePlots(root, blocks) {
  const directory = path.join(root, 'src/pages/dev-lidar')
  return {
    name: 'portable-lidar-data',
    enforce: 'pre',
    async load(id) {
      const [file, query] = id.split('?')
      if (query !== 'url' && query !== 'url&no-inline') return
      const asset = path.relative(directory, file).split(path.sep).join('/')
      // The inventory catalogue requests a subset of the regional layers.
      // Its shared layer index mentions every other grid through an eager glob.
      const regional = /^regional\/data\/[\w-]+\.grid$/.test(asset)
      const index = previews.get(asset)
      if (index === undefined && asset.endsWith('.preview')) throw Error('Unrecognized survey preview.')
      const core = /^inventory\/points\/\d+-\d+\.(grid|json|returns)$/.exec(asset)?.[1]
      if (
        !core &&
        !regional &&
        index === undefined &&
        asset !== 'inventory/inventory.generated.json' &&
        asset !== 'forestry.generated.json'
      )
        return

      const source = await readFile(file)
      const bytes = index === undefined ? source : await reviewBytes(source, index)
      // PGI1 and the recorded fields keep their gzip stream and binary MIME type, while
      // legacy JSON already contains base64 and only needs its envelope escaped.
      const type =
        core === 'grid' || core === 'returns' || regional || index !== undefined
          ? 'application/octet-stream'
          : 'application/json'
      const url =
        core === 'json'
          ? 'data:application/json,' + encodeURI(bytes.toString('utf8')).replaceAll('#', '%23').replaceAll('?', '%3F')
          : 'data:' + type + ';base64,' + bytes.toString('base64')
      const key = 'lidar-data-' + asset.replaceAll('/', '-')
      blocks.set(key, '<script type="application/octet-stream" id="' + key + '">' + url + '</script>')
      return (
        'export default /* @__PURE__ */ (() => { const el = document.getElementById("' +
        key +
        '"); el.remove(); return el.textContent })()'
      )
    },
  }
}

/** Emit only URLs still referenced after tree-shaking the layer index. */
export function usedBlocks(blocks, code) {
  const used = new Set(code.match(/lidar-data-[\w.-]+/g))
  return [...blocks.keys()]
    .filter((key) => used.has(key))
    .sort()
    .map((key) => blocks.get(key))
}
