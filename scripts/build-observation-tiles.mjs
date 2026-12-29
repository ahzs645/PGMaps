// Run from the repository root with tippecanoe installed. Derive the two archives
// from the same pinned files as the stories. No data is fetched during this build.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { createDataSourceResolver } from './lib/data-source-path.mjs'

const resolve = createDataSourceResolver(process.cwd())
const dir = 'public/project-tiles'
const manifest = {}
const scratch = mkdtempSync(join(tmpdir(), 'pgmaps-observations-'))
mkdirSync(dir, { recursive: true })
try {
  for (const name of ['inaturalist-species-at-risk-bc', 'inaturalist-species-at-risk-live-bc']) {
    const { workspace } = JSON.parse(readFileSync('public/data/projects/' + name + '.json'))
    const path = workspace.layers[0].data
    const bytes = readFileSync(resolve(path.slice('/data/'.length)))
    const { features } = JSON.parse(path.endsWith('.gz') ? gunzipSync(bytes) : bytes)
    const fields = [
      'observation_id',
      'title',
      'display',
      'taxon_id',
      'taxon_group',
      'observation_period',
      'accuracy_band',
      'observation_frequency_band',
    ]
    if (features[0].properties.details) fields.push('details')
    const input = join(scratch, 'points.geojson')
    const output = join(scratch, name + '.pmtiles')
    // Write only the public fields needed for the popup, category and highlight.
    // Do not leak the local source path into the archive's tippecanoe metadata.
    writeFileSync(
      input,
      features
        .map(({ geometry, properties }) => {
          if (geometry.type !== 'Point' || !properties.observation_id) throw new Error('Invalid observation')
          return JSON.stringify({
            type: 'Feature',
            geometry,
            properties: Object.fromEntries(fields.map((key) => [key, properties[key]])),
          })
        })
        .join('\n'),
    )
    execFileSync(
      'tippecanoe',
      [
        '-q',
        '-o',
        name + '.pmtiles',
        '-l',
        'observations',
        '-Z0',
        '-z10',
        '-B8',
        '-r2.5',
        '-d15',
        '-D14',
        '--no-feature-limit',
        '--no-tile-size-limit',
        'points.geojson',
      ],
      { cwd: scratch },
    )
    const archive = readFileSync(output)
    if (archive.subarray(0, 8).toString() !== 'PMTiles\x03') throw new Error('Expected a PMTiles v3 archive')
    const digest = createHash('sha256').update(archive).digest('hex').slice(0, 16)
    const file = name + '-' + digest + '.pmtiles'
    writeFileSync(join(dir, file), archive)
    manifest[path] = { file, count: features.length, bytes: archive.length, fields }
    console.log(file, features.length, 'observations,', archive.length, 'bytes')
  }
  writeFileSync('src/lib/mapApps/observationTiles.generated.json', JSON.stringify(manifest, null, 2) + '\n')
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
