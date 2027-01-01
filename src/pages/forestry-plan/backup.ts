import { readRoadCost, validRoadLine, validRoadWidth, type PlanRoad } from '@/lib/forestry/planRoad'
import { distinct, list, oneOf, strictObject, text } from '@/lib/jsonGuards'
import { openPlanFile } from '../block-planning/migrate'
import type { Plan } from '../block-planning/plan'
import { topicIds, VERDICTS, type Ruling, type Verdict } from './rulings'
import { checkIds, usesRoad, type Note, type PickedBlock } from './selection'

export type ProjectFile = {
  name: string
  plan: Plan
  rows: Note[]
  pick?: PickedBlock
  roads?: PlanRoad[]
  answers?: Ruling[]
}

const format = 'pgmaps-forestry-project/v1'
// The file chooser checks bytes before reading or parsing a backup. Apply the same limit on export.
export const MAX_PROJECT_FILE_BYTES = 100 * 1024 * 1024

/** A note may predate an edit or even refer to a removed block. Keep its original identity
 * intact. Only currentNotes can decide whether it still describes the selected footprint. */
function readPick(value: unknown, at: string, observation = false): PickedBlock {
  const p = strictObject(value, at, ['blockId', 'scheduleId', 'revision'])
  const revision = text(p.revision, at + ' revision', 5000)
  let fields: unknown
  try {
    fields = JSON.parse(revision)
  } catch {
    throw Error(at + ' has an unreadable revision.')
  }
  // selection() stores four labels, the effective year and the polygon signature.
  const parts = list(fields, at + ' revision', 6, 6)
  for (const label of parts.slice(0, 4)) text(label, at + ' revision label')
  if (
    !(Number.isSafeInteger(parts[4]) || (!observation && parts[4] === null)) ||
    !/^(?:Multi)?Polygon:[1-9]\d{0,8}:[0-9a-f]{8}$/.test(text(parts[5], at + ' footprint')) ||
    JSON.stringify(parts) !== revision
  )
    throw Error(at + ' has an invalid revision.')
  return {
    blockId: text(p.blockId, at + ' block'),
    scheduleId: text(p.scheduleId, at + ' schedule'),
    revision,
  }
}

function readRoad(value: unknown, at: string): PlanRoad {
  const road = strictObject(value, at, ['name', 'project', 'geometry', 'width', 'widthFrom', 'clearing', 'cost'])
  const geometry = strictObject(road.geometry, at + ' geometry', ['type', 'coordinates'])
  if (!validRoadLine(geometry)) throw Error(at + ' must have a valid WGS84 road line.')
  const kept: PlanRoad = {
    name: text(road.name, at + ' name'),
    project: text(road.project, at + ' project'),
    geometry,
    ...readRoadCost(road),
  }
  if (road.width === undefined && road.widthFrom === undefined && road.clearing === undefined) return kept
  if (!validRoadWidth(road.width)) throw Error(at + ' has an invalid width.')
  if (road.clearing !== undefined && !validRoadWidth(road.clearing)) throw Error(at + ' has an invalid cleared width.')
  return {
    ...kept,
    width: road.width,
    widthFrom: oneOf(road.widthFrom, at + ' width source', ['design', 'entered'] as const),
    ...(road.clearing === undefined ? {} : { clearing: road.clearing }),
  }
}

function readNote(value: unknown, index: number): Note {
  const at = 'Saved check ' + (index + 1)
  const row = strictObject(value, at, ['pick', 'summary', 'date', 'tool', 'road', 'landscape', 'routeRevision'])
  const tool = oneOf(row.tool, at + ' tool', ['impact', ...checkIds] as const)
  const base = {
    pick: readPick(row.pick, at, true),
    summary: text(row.summary, at + ' summary', 20_000),
    // Older snapshots carry a browser-local date, including its locale-specific digits and punctuation.
    date: text(row.date, at + ' date'),
  }
  if (row.landscape !== undefined && tool !== 'impact') throw Error(at + ' has unexpected landscape data.')
  if (row.road !== undefined && tool !== 'road-design') throw Error(at + ' has unexpected road geometry.')
  if (row.routeRevision !== undefined && !usesRoad(tool)) throw Error(at + ' has an unexpected road reference.')
  if (tool === 'impact') {
    const landscape = text(row.landscape, at + ' landscape')
    if (!/^[0-9a-f]{8}$/.test(landscape)) throw Error(at + ' has an invalid landscape signature.')
    return { ...base, tool, landscape }
  }
  if (row.road !== undefined) return { ...base, tool, road: readRoad(row.road, at + ' road') }
  if (row.routeRevision !== undefined) {
    const routeRevision = text(row.routeRevision, at + ' road reference')
    if (!/^LineString:[1-9]\d{0,8}:[0-9a-f]{8}(?::\d{1,3}(?:\.\d+)?)?$/.test(routeRevision))
      throw Error(at + ' has an invalid road reference.')
    return { ...base, tool, routeRevision }
  }
  return { ...base, tool }
}

const verdicts = Object.keys(VERDICTS) as Verdict[]
function readRuling(value: unknown, index: number): Ruling {
  const at = 'Your answer ' + (index + 1)
  const row = strictObject(value, at, ['blockId', 'topic', 'verdict', 'words', 'date', 'footprint', 'replaced'])
  const footprint = text(row.footprint, at + ' footprint')
  if (!/^(?:Multi)?Polygon:[1-9]\d{0,8}:[0-9a-f]{8}$/.test(footprint)) throw Error(at + ' has an invalid footprint.')
  return {
    blockId: text(row.blockId, at + ' block'),
    topic: oneOf(row.topic, at + ' topic', topicIds),
    verdict: oneOf(row.verdict, at + ' answer', verdicts),
    words: text(row.words, at + ' wording', 5000),
    date: text(row.date, at + ' date'),
    footprint,
    replaced: oneOf(row.replaced, at + ' earlier answer', verdicts),
  }
}

export function readProjectFile(value: unknown): ProjectFile {
  const file = strictObject(value, 'Forestry project', ['format', 'name', 'plan', 'rows', 'pick', 'roads', 'answers'])
  if (file.format !== format) throw Error('Choose a PGMaps forestry project backup (v1).')
  const name = text(file.name, 'Project name', 100)
  const { plan, notes } = openPlanFile(file.plan)
  // An ordinary plan import can show migration notes. A project restore must never drop records silently.
  if (notes.length) throw Error('The embedded block plan requires review. ' + notes.join(' '))
  const rows = list(file.rows, 'Saved checks', 1_000_000).map(readNote)
  distinct(
    rows.map(({ tool, pick }) => JSON.stringify([tool, pick.blockId, pick.scheduleId, pick.revision])),
    'Duplicate saved checks for the same tool, block and schedule revision.',
  )
  const pick = file.pick === undefined ? undefined : readPick(file.pick, 'Selected block')
  // Roads kept before a block exists. Older backups have none.
  const roads =
    file.roads === undefined
      ? []
      : list(file.roads, 'Project roads', 10_000).map((road, i) => readRoad(road, 'Project road ' + (i + 1)))
  distinct(
    roads.map((r) => JSON.stringify([r.project, r.name])),
    'Duplicate project roads.',
  )
  const answers = file.answers === undefined ? [] : list(file.answers, 'Your answers', 100_000).map(readRuling)
  distinct(
    answers.map((r) => JSON.stringify([r.blockId, r.topic])),
    'Duplicate answers for the same block and rule.',
  )
  return { name, plan, rows, pick, ...(roads.length ? { roads } : {}), ...(answers.length ? { answers } : {}) }
}

export function writeProjectFile({ name, plan, rows, pick, roads, answers }: ProjectFile): string {
  // Omit browser-local IDs and storage metadata. Only write a file this reader can reopen.
  const project = readProjectFile({
    format,
    name,
    plan,
    rows,
    pick,
    ...(roads?.length ? { roads } : {}),
    ...(answers?.length ? { answers } : {}),
  })
  const json = JSON.stringify({ format, ...project })
  if (json.length > MAX_PROJECT_FILE_BYTES || new TextEncoder().encode(json).byteLength > MAX_PROJECT_FILE_BYTES)
    throw Error('This project exceeds the 100 MB backup limit.')
  return json
}
