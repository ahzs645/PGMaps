// Metro build step. Keep the game's binary data out of both JavaScript bundles.
// Only the files pinned by ski-packages.mjs can become app assets.
const { loadModuleSync } = require('@expo/require-utils')
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { encode } = require('fast-png')
const manifest = require('../src/ski/packages.json')

const root = path.resolve(__dirname, '../../..')
const shared = (file) => loadModuleSync(path.join(root, file))
const hill = (file) => shared('vendor/hart-ski-hill/src/' + file + '.ts')
const { Terrain } = hill('terrain/terrain')
const { Land, Surroundings } = hill('terrain/surroundings')
const { HillProjection } = hill('hill/projection')
const { pmtilesPrefix, pmtilesTileId } = shared('src/lib/offlinePacks/pmtiles.ts')
const { skiDestinations } = shared('src/pages/dev-ski-hills/skiDestinations.ts')

/** Resample the exact ground the game draws into the offline packs' Terrarium format.
 * A coarser surrounding ring keeps terrain beyond the boundary as the map tilts. */
function elevationArchive(files) {
  const meta = JSON.parse(files['hill.json'])
  const buffer = (name) => {
    const b = files[name]
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
  }
  const terrain = new Terrain(meta.terrain, buffer(meta.terrain.file))
  const land = new Land(
    terrain,
    new Surroundings(meta.surroundings, buffer(meta.surroundings.file), terrain.baseElevation),
  )
  const projection = new HillProjection(meta.terrain.utm)
  const { west, south, east, north } = meta.terrain.bounds
  const xOf = (lon) => (lon + 180) / 360
  const yOf = (lat) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2
  const maxZoom = Math.floor(Math.log2((40075016.7 * Math.cos((north * Math.PI) / 180)) / (256 * terrain.pixelSize)))
  const minZoom = maxZoom - 4
  const tiles = []
  for (let z = minZoom; z <= maxZoom; z++) {
    const n = 2 ** z
    for (let y = Math.floor(yOf(north) * n) - 1; y <= Math.floor(yOf(south) * n) + 1; y++) {
      for (let x = Math.floor(xOf(west) * n) - 1; x <= Math.floor(xOf(east) * n) + 1; x++) {
        const data = new Uint8Array(256 * 256 * 3)
        let i = 0
        for (let row = 0; row < 256; row++) {
          const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + (row + 0.5) / 256)) / n))) * 180) / Math.PI
          for (let col = 0; col < 256; col++) {
            const lon = ((x + (col + 0.5) / 256) * 360) / n - 180
            const p = projection.toLocal(lon, lat)
            const value = Math.round((land.elevationAt(p.x, p.z) + 32768) * 256)
            data[i++] = value >> 16
            data[i++] = value >> 8
            data[i++] = value
          }
        }
        tiles.push({
          id: pmtilesTileId(z, x, y),
          bytes: encode({ data, width: 256, height: 256, channels: 3, depth: 8 }),
        })
      }
    }
  }
  tiles.sort((a, b) => a.id - b.id)
  const metadata = Buffer.from(JSON.stringify({ name: meta.id, encoding: 'terrarium', attribution: '© NRCan' }))
  const prefix = pmtilesPrefix(
    tiles.map(({ id, bytes }) => ({ id, length: bytes.length })),
    {
      tileType: 'png',
      minZoom,
      maxZoom,
      bounds: [west, south, east, north],
      metadataLength: metadata.length,
    },
  )
  return Buffer.concat([prefix, metadata, ...tiles.map((t) => t.bytes)])
}

module.exports = function skiAssets(output) {
  const digest = (value) => createHash('sha256').update(value).digest('hex')
  const asset = (name, bytes) => {
    const file = path.join(output, name)
    if (!fs.existsSync(file) || !fs.readFileSync(file).equals(bytes)) fs.writeFileSync(file, bytes)
    return 'require(' + JSON.stringify('./' + name) + ')'
  }
  const sets = []
  for (const { id, ride } of Object.values(skiDestinations)) {
    const files = {}
    const assets = []
    for (const [name, pin] of Object.entries(manifest.packages[ride.package])) {
      const bytes = fs.readFileSync(path.join(root, 'vendor/hart-ski-hill/public/hills', ride.package, name))
      if (digest(bytes) !== pin.sha256) throw Error('Hill data has changed. Check ski-packages.mjs for ' + name)
      files[name] = bytes
      assets.push(JSON.stringify(name) + ':' + asset(id + '-' + name.replace('.', '-') + '.ski', bytes))
    }
    const version = digest(fs.readFileSync(__filename)).slice(0, 10) + '-' + manifest.revision
    const dem = id + '-' + version + '.pmtiles'
    if (!fs.existsSync(path.join(output, dem))) asset(dem, elevationArchive(files))
    assets.push('elevation:require("./' + dem + '")')
    assets.push(
      'trees:' +
        asset(
          id + '-forest.ski',
          fs.readFileSync(path.join(root, 'src/pages/dev-ski-hills/data/' + id + '-trees.bin')),
        ),
    )
    sets.push(id + ':{' + assets.join(',') + '}')
  }
  const source = 'module.exports={' + sets.join(',') + '}'
  const file = path.join(output, 'ski-assets.js')
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== source) fs.writeFileSync(file, source)
  return file
}
