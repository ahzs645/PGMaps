/** Build a private staging catalog only from explicitly qualified source arrays.
 * Usage: node scripts/drillholes/prepare-native-tracks.mjs descriptor.json inputDir emptyOutputDir
 * Descriptor format: {tracks: [{track_id,payload_sha256,positions,raw_order,recovery,unit,first_m,step_m,depth_reference,source_file,orientation_review:{forward_disagreements,reverse_disagreements}}]}
 * Never uploads data. Descriptor/evidence must come from an independently audited source.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
const [descriptor, sourceDir, output] = process.argv.slice(2)
if (!descriptor || !sourceDir || !output)
  throw new Error('Provide descriptor.json, input directory and empty output directory.')
const doc = JSON.parse(await fs.readFile(descriptor, 'utf8'))
const sha = (b) => createHash('sha256').update(b).digest('hex')
const ok = (v) => typeof v === 'string' && v.length > 0 && v.length <= 240
const hex = /^[a-f0-9]{64}$/
if (!Array.isArray(doc.tracks) || !doc.tracks.length || doc.tracks.length > 128)
  throw new Error('Limit each manifest to 128 qualified tracks.')
const tracks = [],
  files = new Map(),
  ids = new Set()
for (const t of doc.tracks) {
  const review = t.orientation_review
  if (
    !ok(t.track_id) ||
    ids.has(t.track_id) ||
    !hex.test(t.payload_sha256) ||
    !Number.isSafeInteger(t.positions) ||
    t.positions < 1 ||
    t.positions > 4_000_000 ||
    !ok(t.source_file) ||
    path.basename(t.source_file) !== t.source_file ||
    !t.source_file.endsWith('.f32') ||
    !review ||
    !Number.isSafeInteger(review.forward_disagreements) ||
    !Number.isSafeInteger(review.reverse_disagreements) ||
    review.forward_disagreements < 0 ||
    review.reverse_disagreements < 0 ||
    !(
      (t.raw_order === 'descending_depth' && review.reverse_disagreements === 0 && review.forward_disagreements > 0) ||
      (t.raw_order === 'ascending_depth' && review.forward_disagreements === 0 && review.reverse_disagreements > 0)
    ) ||
    !['Complete', 'Complete from fragment', 'Candidate gamma'].includes(t.recovery) ||
    !(t.unit === null || ok(t.unit)) ||
    !Number.isFinite(t.first_m) ||
    !Number.isFinite(t.step_m) ||
    t.step_m <= 0 ||
    !Number.isFinite(t.first_m + (t.positions - 1) * t.step_m) ||
    !ok(t.depth_reference)
  )
    throw new Error('Unqualified, ambiguous or malformed track descriptor.')
  ids.add(t.track_id)
  const raw = await fs.readFile(path.join(sourceDir, t.source_file))
  if (raw.length !== t.positions * 4 || sha(raw) !== t.payload_sha256)
    throw new Error('Source payload failed size/checksum check.')
  const hashes = []
  for (let i = 0; i < raw.length; i += 1024) hashes.push(sha(raw.subarray(i, i + 1024)))
  if (!files.has(t.payload_sha256)) files.set(t.payload_sha256, raw)
  tracks.push({
    track_id: t.track_id,
    payload_sha256: t.payload_sha256,
    positions: t.positions,
    bytes: raw.length,
    dtype: '<f4',
    raw_order: t.raw_order,
    recovery: t.recovery,
    unit: t.unit,
    first_m: t.first_m,
    step_m: t.step_m,
    depth_reference: t.depth_reference,
    block_samples: 256,
    block_sha256: hashes,
  })
}
const manifest = JSON.stringify({ format: 'pgmaps-native-depth-v1', tracks })
if (Buffer.byteLength(manifest) > 2 * 1024 * 1024) throw new Error('Split manifest to fit 2 MiB limit.')
await fs.mkdir(output)
await fs.mkdir(path.join(output, 'payloads'))
for (const [hash, raw] of files) await fs.writeFile(path.join(output, 'payloads', hash + '.f32'), raw)
await fs.writeFile(path.join(output, 'native-manifest.json'), manifest)
console.log(
  JSON.stringify({
    tracks: tracks.length,
    payloads: files.size,
    manifest_bytes: Buffer.byteLength(manifest),
    scope: 'private staging only; no upload or deploy',
  }),
)
