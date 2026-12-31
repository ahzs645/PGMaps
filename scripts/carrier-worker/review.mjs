/* global Request, Response */
/** Offline check of an already packed release. No server, storage client or credentials. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { tsImport } from 'tsx/esm/api'

export function sourceNotes(source, packed, levels) {
  const notes = []
  const byId = new Map(source.layers.map((row) => [row.id ?? row.layerId, row]))
  const missing = []
  const counts = []
  const otherZooms = []
  for (const row of packed.layers) {
    const layer = byId.get(row.id)
    if (!layer) missing.push(row.id)
    const declared = layer?.stats?.downloaded ?? layer?.stats?.saved
    if (declared != null && declared !== (row.stats.downloaded ?? row.stats.saved)) counts.push(row.id)
    const { min, max } = levels(row.id)
    if (min < source.requested?.minZoom || max > source.requested?.maxZoom) otherZooms.push(row.id)
  }
  if (missing.length) notes.push('The source manifest omits ' + missing.join(', '))
  if (counts.length) notes.push('Tile counts differ from the source run for ' + counts.join(', '))
  if (otherZooms.length)
    notes.push('The release includes levels outside the requested zoom range for ' + otherZooms.join(', '))
  return notes
}

export async function reviewRelease(release, groups) {
  assert.match(release, /^[a-f0-9]{24}$/)
  const dir = '.vite/carrier-releases/' + release + '/'
  const marker = readFileSync(dir + 'inventory.json')
  assert.equal(createHash('sha256').update(marker).digest('hex').slice(0, 24), release, 'Invalid completion marker')
  const info = JSON.parse(marker)
  const providers = Object.keys(info.providers)
  assert.ok(providers.length && providers.every((id) => Object.hasOwn(groups, id)), 'Unknown release providers')
  assert.deepEqual(Object.keys(info.dates ?? {}).sort(), [...providers].sort(), 'Missing snapshot dates')
  // Derive all readable paths from the client catalogue, never the supplied inventory.
  const keys = providers.flatMap((provider) => {
    const prefix = provider + '/output/'
    return [
      prefix + (provider === 'rogers' ? 'tiles/sync-manifest.json' : 'manifest.json'),
      ...groups[provider].layers.flatMap(({ id }) => [
        prefix + id + '.pmtiles',
        ...(provider === 'bell' ? [prefix + 'polygons/' + id + '.geojson.gz'] : []),
      ]),
    ]
  })
  assert.deepEqual(Object.keys(info.files).sort(), keys.sort(), 'Unexpected release objects')
  for (const key of keys) {
    const hash = createHash('sha256')
    for await (const bytes of createReadStream(dir + key)) hash.update(bytes)
    assert.equal(hash.digest('hex'), info.files[key], 'Release object changed: ' + key)
  }
  const files = new Map([...keys, 'inventory.json'].map((key) => [release + '/' + key, key]))
  const COVERAGE = {
    async get(key, options) {
      const name = files.get(key)
      if (!name) return null
      if (!options?.range) return new Response(readFileSync(dir + name))
      const file = await open(dir + name)
      try {
        const { offset, length } = options.range
        const { bytesRead, buffer } = await file.read(new Uint8Array(length), 0, length, offset)
        return { etag: info.files[name], arrayBuffer: () => buffer.buffer.slice(0, bytesRead) }
      } finally {
        await file.close()
      }
    },
  }
  const { default: worker } = await tsImport('./worker.mjs', import.meta.url)
  const env = {
    RELEASE: release,
    PROVIDERS: providers,
    COVERAGE,
    // Local filesystem fixture only. The deployed Worker always requires its binding.
    READ_BUDGET: { getByName: () => ({ reserve: async () => ({ granted: true }) }) },
  }
  return { info, request: (url) => worker.fetch(new Request(url), env) }
}
