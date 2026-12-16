// Bundle the canonical PGMaps CPU bake, not a second implementation or third-party tree pack.
import { createHash } from 'node:crypto'
import { mkdir, writeFile, rename } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { encodePng } from '../../../../src/lib/mapSheet/png'
import type { AtlasImage, ImpostorAtlas } from '../../../../src/pages/dev-forestry/impostor'
import {
  BAKED_AZIMUTHS,
  BAKED_VARIANTS,
  bakeImpostorAtlas,
  bakeClumpAtlas,
} from '../../../../src/pages/dev-forestry/impostorBake'
import { buildSpraySheet } from '../../../../src/pages/dev-forestry/treeSprays'

declare const __PGMAPS_SOURCE_REVISION__: string

async function run() {
  const outputFlag = process.argv.indexOf('--pgmaps-output')
  if (outputFlag < 0 || outputFlag !== process.argv.length - 2 || !process.argv[outputFlag + 1]) {
    throw Error('Expected --pgmaps-output <directory>')
  }
  const folder = resolve(process.argv[outputFlag + 1])
  await mkdir(folder, { recursive: true })
  const trees = bakeImpostorAtlas()
  const clumps = bakeClumpAtlas()
  const sheets: [string, AtlasImage | undefined, string][] = [
    ['baked-colour.png', trees.image, 'straight RGBA: colour and coverage'],
    ['baked-surface.png', trees.surface, 'R/G normal; B foliage; A depth'],
    ['baked-clumps.png', clumps.image, 'straight RGBA: clump colour and coverage'],
    ['baked-clump-surface.png', clumps.surface, 'R/G normal; B foliage; A depth'],
    ['sprays.png', buildSpraySheet(), 'procedural foliage cards'],
  ]
  const files = []
  for (const [name, image, channels] of sheets) {
    if (!image) throw Error('Missing generated sheet: ' + name)
    // Preserve the original alpha channel: the preview exporter intentionally makes depth opaque.
    const bytes = await encodePng(image.data, image.width, image.height)
    await writeFile(join(folder, name), bytes, { flag: 'wx' })
    files.push({
      name,
      width: image.width,
      height: image.height,
      channels,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    })
    console.log(name + ' ' + image.width + 'x' + image.height)
  }
  const layout = (atlas: ImpostorAtlas) => ({
    rows: atlas.rows,
    columns: atlas.columns,
    cellWidth: atlas.cellWidth,
    cellHeight: atlas.cellHeight,
    // Species wrap into side-by-side blocks once a column would pass the texture limit, so a cell
    // is found by both its row and its block (`atlasCell`); the row alone points at block 0.
    blocks: atlas.blocks ?? 1,
    speciesRow: atlas.speciesRow,
    speciesBlock: atlas.speciesBlock ?? Object.fromEntries(Object.keys(atlas.speciesRow).map((id) => [id, 0])),
  })
  const manifest = {
    schema: 'pgmaps-procedural-tree-atlas-v1',
    sourceRevision: __PGMAPS_SOURCE_REVISION__,
    generator: 'PGMaps canonical impostorBake/treeSprays; CPU',
    provenance: 'Generated from PGMaps procedural geometry; no SmartImposter demo or Megascans assets imported.',
    trees: { ...layout(trees), azimuths: BAKED_AZIMUTHS, variants: BAKED_VARIANTS },
    clumps: layout(clumps),
    files,
  }
  // Manifest is a completion marker; a failed or cancelled job leaves no valid manifest.
  await writeFile(join(folder, 'manifest.json.tmp'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' })
  await rename(join(folder, 'manifest.json.tmp'), join(folder, 'manifest.json'))
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
