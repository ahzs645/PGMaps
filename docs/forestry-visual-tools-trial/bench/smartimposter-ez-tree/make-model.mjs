// Trial only (docs/forestry-visual-tools-trial/smartimposter-ez-tree-pine.md): an ez-tree (MIT)
// tree written as a SmartImposter model override. Its geometry is ez-tree's; its needles are drawn
// with PGMaps' own pine spray (no ez-tree texture is read), and it is scaled into the box PGMaps'
// drawing of the same species fills. It prints the model's projected area over the 144 baked views
// against PGMaps' own, which must stay near 1 for the stand to screen as PGMaps' does.
//
//   node make-model.mjs <pgmaps-models.json> <out-dir> [settings.json] [ids]
//
// <pgmaps-models.json> is the engine build's `vendor/smartimposter-webgpu/target/pgmaps-models.json`
// built without an override; ids defaults to `pine,pine_v1` (both written from the same tree).
import './stub.mjs'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { Tree } from '@dgreenheck/ez-tree'
import { shape, views } from '../../../../vendor/smartimposter-webgpu/overlay/pgmaps/bake.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const [modelsFile, outDir, settingsFile = join(here, 'lodgepole.json'), idList = 'pine,pine_v1'] = process.argv.slice(2)
if (!modelsFile || !outDir) {
  process.stderr.write('usage: node make-model.mjs <pgmaps-models.json> <out-dir> [settings.json] [ids]\n')
  process.exit(1)
}

// sprayCellUv('pine') in src/pages/dev-forestry/treeSprays.ts: cell 1 of the 384 × 192 sheet, inset
// half a texel. Change it with that function if the sheet's layout changes.
const PINE_CELL = [0.25 + 0.5 / 384, 0.5 / 192, 0.5 - 0.5 / 384, 0.5 - 0.5 / 192]

const { models, spray } = JSON.parse(readFileSync(modelsFile, 'utf8'))
const settings = JSON.parse(readFileSync(settingsFile, 'utf8'))
const ids = idList.split(',')
const reference = models.find((m) => m.id === ids[0])
if (!reference) throw new Error(`${modelsFile} has no model ${ids[0]}`)

/** Writes each setting into ez-tree's options, index by index where the option is a list. */
function apply(target, source) {
  for (const [key, value] of Object.entries(source)) {
    if (value && typeof value === 'object' && target[key] && typeof target[key] === 'object') apply(target[key], value)
    else target[key] = value
  }
}

function grow() {
  const tree = new Tree()
  tree.loadPreset(settings.preset)
  tree.options.seed = settings.seed
  apply(tree.options, settings.options)
  tree.generate()
  return tree
}

/** SmartImposter's model format: x and y in model widths, z a share of the height, z up. */
function toModel(tree, id) {
  const parts = [
    [tree.branchesMesh.geometry, 1, false],
    [tree.leavesMesh.geometry, 0, true],
  ]
  let height = 0
  let reach = 0
  for (const [geometry] of parts) {
    const p = geometry.attributes.position.array
    for (let i = 0; i < p.length; i += 3) {
      height = Math.max(height, p[i + 1])
      reach = Math.max(reach, Math.hypot(p[i], p[i + 2]))
    }
  }
  const width = reach / settings.crownReach
  const positions = []
  const normals = []
  const bark = []
  const uvs = []
  const indices = []
  for (const [geometry, barkWeight, textured] of parts) {
    const p = geometry.attributes.position.array
    const n = geometry.attributes.normal.array
    const uv = geometry.attributes.uv.array
    const base = positions.length / 3
    for (let i = 0; i < p.length / 3; i++) {
      positions.push(p[i * 3] / width, -p[i * 3 + 2] / width, p[i * 3 + 1] / height)
      normals.push(n[i * 3] * width, -n[i * 3 + 2] * width, n[i * 3 + 1] * height)
      bark.push(barkWeight)
      if (textured) {
        uvs.push(
          PINE_CELL[0] + uv[i * 2] * (PINE_CELL[2] - PINE_CELL[0]),
          PINE_CELL[1] + (1 - uv[i * 2 + 1]) * (PINE_CELL[3] - PINE_CELL[1]),
        )
      } else uvs.push(-1, -1)
    }
    for (const k of geometry.index.array) indices.push(base + k)
  }
  return { ...reference, id, positions, normals, bark, uvs, indices }
}

const sheet = { width: spray.width, height: spray.height, data: Uint8Array.from(spray.data) }
function measure(model) {
  const prepared = shape(model)
  const baked = views(prepared, sheet)
  let covered = 0
  for (const value of baked.cov) covered += value / 255
  return {
    area: (covered / baked.cov.length) * prepared.frame * prepared.frame,
    triangles: prepared.indices.length / 3,
  }
}

const tree = grow()
const theirs = measure(toModel(tree, ids[0]))
const ours = measure(reference)
process.stdout.write(
  `PGMaps ${ids[0]}: ${ours.triangles} triangles; ez-tree: ${theirs.triangles} triangles; ` +
    `projected area ${(theirs.area / ours.area).toFixed(3)} × PGMaps'\n`,
)
mkdirSync(outDir, { recursive: true })
for (const id of ids) writeFileSync(join(outDir, `${id}.json`), JSON.stringify(toModel(tree, id)))
