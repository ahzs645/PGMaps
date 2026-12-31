/** Prepare a PRIVATE, immutable static staging directory from an authorized local projection.
 * Does not publish files, deploy, or modify the original projection. */
import { createHash } from 'node:crypto'
import { readFile, mkdir, readdir, copyFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const SHA = /^[a-f0-9]{64}$/
const usage =
  'Usage: node scripts/drillholes/prepare-streamed-catalog.mjs <projection-directory> <new-private-staging-directory>'
const [source, output] = process.argv.slice(2).map((x) => path.resolve(x))
if (!source || !output || output === source) throw new Error(usage)
const info = JSON.parse(await readFile(path.join(source, 'manifest.json'), 'utf8'))
const validId = (v) => typeof v === 'string' && SHA.test(v)
if (
  !validId(info.release_id) ||
  !['bc_collars', 'bc_assays', 'bc_logs'].every((key) => validId(info.source_table_ids?.[key])) ||
  !Number.isSafeInteger(info.marker_count) ||
  info.marker_count < 1 ||
  info.marker_count > 60_000
)
  throw new Error('Invalid source projection metadata.')
const receipt = async (file, max) => {
  const bytes = await readFile(file)
  if (!bytes.length || bytes.length > max)
    throw new Error('Projection file exceeds its byte limit: ' + path.basename(file))
  return { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
}
const markers = await receipt(path.join(source, 'markers.json'), 3 * 1024 * 1024)
const rows = JSON.parse(await readFile(path.join(source, 'markers.json'), 'utf8'))
if (!Array.isArray(rows) || rows.length !== info.marker_count) throw new Error('Marker count mismatch.')
const files = (await readdir(path.join(source, 'shards'))).filter((f) => /^\d{3}\.json$/.test(f)).sort()
const shards = {}
for (const name of files) {
  if (Number(name.slice(0, -5)) > 255) throw new Error('Invalid source shard name.')
  shards[name.slice(0, -5)] = await receipt(path.join(source, 'shards', name), 2 * 1024 * 1024)
}
const keys = new Set()
for (const row of rows) {
  if (!Array.isArray(row) || !Number.isSafeInteger(row[0]) || row[0] < 0 || keys.has(row[0]))
    throw new Error('Duplicate or invalid collar ID.')
  keys.add(row[0])
  if (!shards[String(row[0] % 256).padStart(3, '0')]) throw new Error('Missing source shard.')
}
await mkdir(output)
await mkdir(path.join(output, 'shards'))
await copyFile(path.join(source, 'markers.json'), path.join(output, 'markers.json'))
for (const name of files) await copyFile(path.join(source, 'shards', name), path.join(output, 'shards', name))
await writeFile(
  path.join(output, 'manifest.json'),
  JSON.stringify(
    {
      format: 'pgmaps-drillhole-stream-v1',
      release_id: info.release_id,
      source_table_ids: info.source_table_ids,
      marker_count: info.marker_count,
      markers,
      shards,
    },
    null,
    2,
  ) + '\n',
)
console.log(
  `Prepared ${rows.length} collar markers and ${files.length} detail shards in a private staging directory. Nothing was uploaded.`,
)
