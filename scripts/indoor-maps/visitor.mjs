// The public visitor is a relocatable ES module. Only its two workers and six
// drawing tiles belong beside it. Never mirror a source or build directory.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'

export const root = fileURLToPath(new URL('../../', import.meta.url))
export const archive = join(root, 'scripts/indoor-maps/visitor.zip')
export const pin = join(root, 'src/pages/dev-indoor-maps/visitor.json')
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const asset = /^assets\/(?:(scene|route)\.worker-[\w-]+\.js|(campus|[1-4B])-[\w-]+\.bin)$/

export function visitorFiles(bytes, checksum) {
  if (digest(bytes) !== checksum) throw Error('UNBC visitor package checksum mismatch')
  const files = unzipSync(bytes)
  const required = new Set(['campus.js', 'NOTICE.txt', 'scene', 'route', 'campus', 'B', '1', '2', '3', '4'])
  const module = Buffer.from(files['campus.js'] ?? []).toString()
  for (const [name, data] of Object.entries(files)) {
    const match = asset.exec(name)
    const key = match ? match[1] || match[2] : name === 'campus.js' || name === 'NOTICE.txt' ? name : ''
    if (!required.delete(key) || !data.length || (match && !module.includes(name))) {
      throw Error('Unexpected UNBC visitor file ' + name)
    }
  }
  if (required.size) throw Error('Incomplete UNBC visitor package')
  return files
}

export function publishVisitor(dist) {
  const { sha256 } = JSON.parse(readFileSync(pin, 'utf8'))
  const files = visitorFiles(readFileSync(archive), sha256)
  for (const [name, bytes] of Object.entries(files)) {
    const target = join(dist, 'unbc-visitor', sha256, name)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, bytes)
  }
}
