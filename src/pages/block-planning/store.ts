import Dexie, { liveQuery, type Table } from 'dexie'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import {
  keepNote,
  withoutNote,
  resolvePick,
  currentNotes,
  type Note,
  type PickedBlock,
} from '../forestry-plan/selection'
import type { PlanRoad } from '@/lib/forestry/planRoad'
import type { ProjectFile } from '../forestry-plan/backup'
import type { Ruling } from '../forestry-plan/rulings'
import { factsFor, withFacts, type BlockFacts } from '../forestry-plan/auto/facts'
import { groundFootprint, groundReadCurrent, groundReadOf, saveGroundRead } from './ground/record'
import { openPlanFile, type Opened } from './migrate'
import { emptyPlan, type Plan } from './plan'

/**
 * Keep the v1 'current' row readable by existing clients. Only inactive plans use
 * plan:<id>. The first catalogue entry owns 'current'. Switching moves both plans
 * and the pointer in one IndexedDB transaction. The other plans never need decoding.
 */
const db = new Dexie('pgmaps-block-planning') as Dexie & { plans: Table<unknown, string> }
db.version(1).stores({ plans: '' })
const table = db.plans
const catalogue = 'projects-v1'
const parked = (id: string) => 'plan:' + id
const observations = (id: string) => 'checks:' + id
/** Roads the project keeps before any block uses them. A road saved on a block stays with its check. */
const alignments = (id: string) => 'roads:' + id
/** What was read automatically for each block. It can always be read again, so a backup leaves it out. */
const lookups = (id: string) => 'facts:' + id
/** The reviewer's own answers. */
const answers = (id: string) => 'answers:' + id

export type ProjectInfo = { id: string; name: string; revision: number; updated?: number; pick?: PickedBlock }
export type Workspace = Opened & {
  project: ProjectInfo
  projects: ProjectInfo[]
  rows: Note[]
  roads: PlanRoad[]
  rulings: Ruling[]
  facts: BlockFacts[]
  stored: boolean
  unreadable?: { raw: unknown; message: string }
}
export const initialProject: ProjectInfo = { id: 'original', name: 'My block plan', revision: 0 }
const changed = 'This project changed in another tab. Reopen Forestry to see its latest version.'

async function projects(): Promise<ProjectInfo[]> {
  const list = (await table.get(catalogue)) as ProjectInfo[] | undefined
  if (list === undefined) return [{ ...initialProject }]
  if (
    !Array.isArray(list) ||
    !list.length ||
    !list.every((item) => item?.id && typeof item.name === 'string' && Number.isSafeInteger(item.revision))
  )
    throw Error('The project list could not be opened.')
  return list
}

async function checks(id: string): Promise<Note[]> {
  return ((await table.get(observations(id))) as Note[] | undefined) ?? []
}

async function keptRoads(id: string): Promise<PlanRoad[]> {
  return ((await table.get(alignments(id))) as PlanRoad[] | undefined) ?? []
}

const kept = async <T>(key: string) => ((await table.get(key)) as T[] | undefined) ?? []

/** Let the review open on orders already read automatically, for blocks where the reviewer has not read them. */
function withLookups(plan: Plan, facts: BlockFacts[]) {
  const schedule = plan.reviewSchedule
  return plan.blocks.reduce((next, block) => {
    const own = groundReadOf(plan, block.id, schedule)
    if (own && groundReadCurrent(plan, own)) return next
    const { shape, signature } = groundFootprint(plan, block, schedule)
    const ground = factsFor(facts, block.id, signature)?.ground
    return ground ? saveGroundRead(next, { ...ground, schedule, shape: shape.id }) : next
  }, plan)
}

export async function loadWorkspace(): Promise<Workspace> {
  return db.transaction('r', table, async () => {
    const list = await projects()
    const project = list[0]
    const raw = await table.get('current')
    if (raw === undefined && project.updated !== undefined) throw Error('The active plan is missing.')
    const base = {
      project,
      projects: list,
      rows: await checks(project.id),
      roads: await keptRoads(project.id),
      rulings: await kept<Ruling>(answers(project.id)),
      facts: await kept<BlockFacts>(lookups(project.id)),
      stored: raw !== undefined,
    }
    try {
      const opened = raw === undefined ? { plan: emptyPlan(), notes: [] } : openPlanFile(raw)
      return { ...opened, plan: withLookups(opened.plan, base.facts), ...base }
    } catch (e) {
      // Keep management and the raw recovery file available if just one project fails to parse.
      return {
        ...base,
        plan: emptyPlan(),
        notes: [],
        unreadable: { raw, message: e instanceof Error ? e.message : 'Invalid plan file.' },
      }
    }
  })
}

/** Gives the open project now and after every write to it, from any tool or tab. Returns how to stop. */
export function followWorkspace(next: (workspace: Workspace) => void, failed: () => void) {
  const subscription = liveQuery(loadWorkspace).subscribe({ next, error: failed })
  return () => subscription.unsubscribe()
}

function update(expected: ProjectInfo, write: (project: ProjectInfo, list: ProjectInfo[]) => Promise<void>) {
  keepStoragePersistent()
  return db.transaction('rw', table, async () => {
    const list = await projects()
    const current = list[0]
    if (current.id !== expected.id || current.revision !== expected.revision) throw Error(changed)
    await write(current, list)
    const active = list[0]
    active.revision++
    active.updated = Date.now()
    await table.put(list, catalogue)
    return active
  })
}

function uniqueName(list: ProjectInfo[], input: string) {
  const name = input.trim().slice(0, 100)
  if (!name) throw Error('Enter a project name.')
  const names = new Set(list.map((item) => item.name.toLowerCase()))
  let candidate = name
  for (let n = 2; names.has(candidate.toLowerCase()); n++) {
    const suffix = ' (' + n + ')'
    candidate = name.slice(0, 100 - suffix.length) + suffix
  }
  return candidate
}

export type ProjectChange =
  | { kind: 'open'; id: string }
  | { kind: 'create'; file: ProjectFile }
  | { kind: 'rename'; name: string }
  | { kind: 'remove' }

export function changeProject(expected: ProjectInfo, change: ProjectChange) {
  return update(expected, async (current, list) => {
    if (change.kind === 'rename') {
      current.name = uniqueName(list.slice(1), change.name)
      if ((await table.get('current')) === undefined) await table.put(emptyPlan(), 'current')
      return
    }
    const old = await table.get('current')
    if (change.kind === 'remove') {
      list.shift()
      await table.bulkDelete([observations, alignments, lookups, answers].map((key) => key(current.id)))
    } else {
      if (old !== undefined) await table.put(old, parked(current.id))
      else list.shift() // No user work yet.
    }
    if (change.kind === 'create' || !list.length) {
      const file =
        change.kind === 'create'
          ? change.file
          : {
              name: initialProject.name,
              plan: emptyPlan(),
              rows: [],
              pick: undefined,
              roads: undefined,
              answers: undefined,
            }
      openPlanFile(file.plan)
      const id = crypto.randomUUID()
      list.unshift({ id, revision: 0, name: uniqueName(list, file.name), pick: file.pick })
      await table.put(file.plan, 'current')
      await table.put(file.rows, observations(id))
      if (file.roads?.length) await table.put(file.roads, alignments(id))
      if (file.answers?.length) await table.put(file.answers, answers(id))
      return
    }
    const next = change.kind === 'open' ? list.find((p) => p.id === change.id) : list[0]
    if (!next) throw Error('Project not found.')
    const raw = await table.get(parked(next.id))
    // A parked project can also need the hub's recovery download. Preserve its
    // raw value across switches. Never replace the active plan with a missing row.
    if (raw === undefined) throw Error('The selected plan is missing.')
    list.splice(list.indexOf(next), 1)
    list.unshift(next)
    await table.put(raw, 'current')
    await table.delete(parked(next.id))
  })
}

// Changes to the selected row do not change the content revision or evict an open editor.
export function rememberPick(expected: ProjectInfo, pick: PickedBlock) {
  return db.transaction('rw', table, async () => {
    const list = await projects()
    if (list[0].id !== expected.id || list[0].revision !== expected.revision) return
    list[0].pick = pick
    await table.put(list, catalogue)
  })
}

/** Keep what was read for a block. It changes nothing the user made, so an open editor stays current. */
export function rememberFacts(projectId: string, facts: BlockFacts) {
  return db.transaction('rw', table, async () => {
    if (!(await projects()).some((p) => p.id === projectId)) return
    await table.put(withFacts(await kept<BlockFacts>(lookups(projectId)), facts), lookups(projectId))
  })
}

export function updateCheck(project: ProjectInfo, note: Note, remove = false) {
  return update(project, async (current) => {
    const rows = await checks(current.id)
    if (!remove) {
      const { plan } = openPlanFile(await table.get('current'))
      if (!resolvePick(plan, note.pick)?.active || !currentNotes([note, ...rows], plan, note.pick).includes(note))
        throw Error(changed)
    }
    await table.put(remove ? withoutNote(rows, note) : keepNote(rows, note), observations(current.id))
    current.pick = note.pick
  })
}

export type ProjectParts = { plan: Plan; rows: Note[]; roads: PlanRoad[]; rulings: Ruling[]; pick?: PickedBlock }
/** Change the plan, its saved checks, its roads and the reviewer's answers together, or not at all. */
export function changeParts(expected: ProjectInfo, change: (parts: ProjectParts) => ProjectParts) {
  return update(expected, async (current) => {
    const raw = await table.get('current')
    const plan = raw === undefined ? emptyPlan() : openPlanFile(raw).plan
    const next = change({
      plan,
      rows: await checks(current.id),
      roads: await keptRoads(current.id),
      rulings: await kept<Ruling>(answers(current.id)),
      pick: current.pick,
    })
    openPlanFile(next.plan)
    // Leave an unchanged plan exactly as it was stored.
    if (raw === undefined || next.plan !== plan) await table.put(next.plan, 'current')
    await table.put(next.rows, observations(current.id))
    await table.put(next.roads, alignments(current.id))
    await table.put(next.rulings, answers(current.id))
    current.pick = next.pick
  })
}

// Serialise a debounce, a final save before navigation and an explicit project
// change. A second editor with an old revision cannot overwrite a newer project.
export function projectWriter(initial: ProjectInfo) {
  let project = initial
  let queue = Promise.resolve()
  const enqueue = (write: (previous: ProjectInfo) => Promise<ProjectInfo>) => {
    const job = queue.then(async () => {
      project = await write(project)
      return project
    })
    queue = job.then(
      () => {},
      () => {},
    )
    return job
  }
  return {
    save: (plan: Plan, pick?: PickedBlock, impact?: Note) =>
      enqueue((expected) =>
        update(expected, async (current) => {
          // Reject a draft that would make the next restore fail. A failed transaction leaves the previous plan intact.
          openPlanFile(plan)
          await table.put(plan, 'current')
          if (pick) current.pick = pick
          if (impact) await table.put(keepNote(await checks(current.id), impact), observations(current.id))
        }),
      ),
    /** Keep the block and schedule on screen as the ones the other tools open on. */
    remember: (pick: PickedBlock) =>
      enqueue(async (previous) => {
        await rememberPick(previous, pick)
        return previous
      }),
    create: (file: ProjectFile) => enqueue((previous) => changeProject(previous, { kind: 'create', file })),
  }
}
