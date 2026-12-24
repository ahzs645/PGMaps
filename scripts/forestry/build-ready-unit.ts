/**
 * Reads one reporting unit from DataBC and writes it ready to load (`docs/forestry-patch-scenarios.md`,
 * **Ready-made units**): its boundary, its past openings and fires, and the patches they make.
 *
 *   npm run forestry:ready-unit -- "Prince George" "McGregor Plateau"
 *
 * It uses the page's own readers and calculation, so the files say what the page would have worked out.
 * A unit takes 10 minutes or so. `--from=<file>` starts from a read kept by `--keep=<file>`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { PatchWork } from '../../src/pages/forest-patches/patchWork'
import { recordWork } from '../../src/pages/forest-patches/workFile'
import { BASELINE_MARGIN_METRES, readBaseline, type BaselineRead } from '../../src/pages/block-planning/baselineImport'
import { readOrderUnit } from '../../src/pages/block-planning/orderUnits'
import { emptyPlan, type Plan, type Shape } from '../../src/pages/block-planning/plan'
import { analyzePlan } from '../../src/pages/block-planning/planAnalysis'
import { packUnit, unpackUnit, type ReadyIndex, type ReadyUnit } from '../../src/pages/block-planning/readyUnit'

const words = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const option = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const [district, ndu] = words
if (!district || !ndu) throw Error('Name the historic forest district and the sub-unit.')

const folder = 'public/data/forestry-units'
const readOn = new Date().toISOString().slice(0, 10)
/** The Board's earlier year, as the Area step reads from (`DataBcBaseline.tsx`). */
const EARLIEST = 2015

type Kept = { unit: { source: string; geometry: Shape }; read: BaselineRead }
async function fromDataBc(): Promise<Kept> {
  const unit = await readOrderUnit({ district, ndu, readOn, fetch })
  const read = await readBaseline({
    unit: unit.geometry,
    sources: ['cutblocks', 'fires'],
    earliestYear: EARLIEST,
    readOn,
    marginMetres: BASELINE_MARGIN_METRES,
    fetch,
    onProgress: (message) => console.log(message),
  })
  return { unit: { source: unit.source, geometry: unit.geometry }, read }
}

const from = option('from')
const got: Kept = from ? JSON.parse(readFileSync(from, 'utf8')) : await fromDataBc()
const keep = option('keep')
if (keep) writeFileSync(keep, JSON.stringify(got))

// The patches are worked out from the openings as the file gives them, not as they were read.
const file = packUnit(got.unit, got.read)
const { unit, read } = unpackUnit(file)
const empty = emptyPlan(new Date().getFullYear())
const plan: Plan = {
  ...empty,
  area: { ...empty.area, district, ndu, unit },
  baseline: read.disturbances.map((d, i) => ({ ...d, id: String(i) })),
  schedules: empty.schedules.slice(0, 1),
  reviewSchedule: empty.schedules[0].id,
}
const work = new PatchWork()
const patches = recordWork(work)
console.log(`Working out the patches of ${read.disturbances.length.toLocaleString()} openings and fires…`)
const [run] = analyzePlan(plan, { schedule: empty.schedules[0].id, year: empty.area.startYear }, work).runs
for (const p of run.periods) console.log(p.year, p.patches, 'patches', Math.round(p.totalHa), 'ha')

const slug = `${district}-${ndu}`.toLowerCase().replace(/[^a-z]+/g, '-')
const files = { file: `${slug}.json.gz`, patches: `${slug}-patches.json.gz` }
mkdirSync(folder, { recursive: true })
const write = (name: string, value: unknown) => {
  const bytes = gzipSync(JSON.stringify(value), { level: 9 })
  writeFileSync(`${folder}/${name}`, bytes)
  return bytes.length
}
const bytes = write(files.file, file) + write(files.patches, patches)
const fires = read.disturbances.filter((d) => d.kind === 'fire').length
const entry: ReadyUnit = {
  district,
  ndu,
  readOn: read.readOn,
  openings: read.disturbances.length - fires,
  fires,
  mb: Math.round(bytes / 1e6),
  ...files,
}
const at = `${folder}/index.json`
let index: ReadyIndex = { format: 'pgmaps-ready-units/v1', units: [] }
try {
  index = JSON.parse(readFileSync(at, 'utf8'))
} catch {
  // The first unit starts the list.
}
index.units = [...index.units.filter((u) => u.district !== district || u.ndu !== ndu), entry].sort((a, b) =>
  a.file.localeCompare(b.file),
)
writeFileSync(at, JSON.stringify(index, null, 2) + '\n')
console.log(entry)
