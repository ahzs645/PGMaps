export const queues = {
  review: 'Needs input',
  resolved: 'Resolved',
  assumed: 'Proposed',
  fixed: 'Fixed',
  protected: 'Protected',
  matched: 'Matched',
} as const

export const kinds = {
  column: 'Column',
  cutout: 'Floor cutout',
  edge: 'Slab edge',
  vestibule: 'Vestibule',
  boundary: 'Room boundary',
  recess: 'Wall recess',
  identity: 'Drawing label',
  mixed: 'Floor assignment',
  door: 'Door opening',
} as const

export type ReviewItem = {
  id: string
  kind: keyof typeof kinds
  status: keyof typeof queues
  name: string
  at: [number, number]
  span: number
  note: string
  boundary?: 'single' | 'shared' | 'point'
  conflict?: string
  choices?: string[]
  accepted?: string
  finish?: 'walkway' | 'room' | 'staff'
  outline: string
  use: string
}

export type Sheet = {
  title: string
  source?: string
  labels: [string, number, number][]
  bounds: [number, number, number, number]
  lines: string
  original: string
  treads?: string
  doors?: string
  fills: Partial<Record<'shared' | 'room' | 'stairs' | 'wall' | 'opening' | 'walkway' | 'staff', string>>
  items: ReviewItem[]
}
export type ReviewFile = { version: 1; revision: string; views: Record<string, Sheet> }
export type Decision = { answer: string; note: string }
export type Decisions = Record<string, Decision>

export function readReview(file: ReviewFile) {
  const ids = new Set<string>()
  if (file?.version !== 1 || !/^[\da-f]{16}$/.test(file.revision)) throw new Error('Rebuild the local review file.')
  for (const sheet of Object.values(file.views)) {
    if (sheet.bounds.length !== 4 || !sheet.bounds.every(Number.isFinite)) throw new Error('Missing sheet bounds.')
    for (const item of sheet.items) {
      if (
        !Object.keys(queues).includes(item.status) ||
        !Object.keys(kinds).includes(item.kind) ||
        (item.status === 'resolved' && (!item.accepted || !item.choices?.includes(item.accepted))) ||
        (item.finish !== undefined && !['walkway', 'room', 'staff'].includes(item.finish)) ||
        ids.has(item.id) ||
        !/^[\w.-]+$/.test(item.id) ||
        !(item.span > 0) ||
        item.at.length !== 2 ||
        !item.at.every(Number.isFinite)
      )
        throw new Error('Check the review pins.')
      ids.add(item.id)
    }
  }
  if (!ids.size) throw new Error('No pins in this scan.')
  return file
}

export function optionsFor(item: ReviewItem) {
  if (item.kind === 'column' || item.kind === 'cutout' || item.kind === 'edge') {
    if (item.status === 'resolved' && item.choices) return item.choices
    if (item.status === 'protected') return ['Keep clear', 'Check drawing']
    return item.status === 'fixed'
      ? ['Keep simplified', 'Restore detail']
      : ['Keep detail', 'Simplify finish', 'Check drawing']
  }
  if (item.kind === 'vestibule' && item.choices) return item.choices
  if (item.status === 'assumed') return ['Accept proposal', 'Revise']
  if (item.status === 'matched') return ['Keep match', 'Change match']
  switch (item.kind) {
    case 'vestibule':
      return item.choices ?? ['Keep grouping', 'Revise']
    case 'door':
      return ['Keep door', 'Close opening']
    case 'recess':
      return item.status === 'fixed' ? ['Keep join', 'Restore recess'] : ['Keep recess', 'Join wall']
    case 'boundary':
      return item.status === 'fixed'
        ? ['Keep outline', 'Revise']
        : item.boundary === 'point'
          ? ['Keep point', 'Draw boundary']
          : ['Keep shared', 'Separate areas']
    case 'mixed':
      return ['Keep floor', 'Change floor']
    case 'identity':
      if (item.conflict) return ['Keep ' + item.name, 'Use ' + item.conflict, 'Other']
      return ['Keep drawing ID', 'Link another ID', 'Omit from map']
  }
}

export function readDecisions(text: string | null): Decisions {
  if (!text) return {}
  const parsed = JSON.parse(text)
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    Object.values(parsed).some(
      (v) =>
        !v ||
        typeof v !== 'object' ||
        !('answer' in v) ||
        typeof v.answer !== 'string' ||
        !('note' in v) ||
        typeof v.note !== 'string',
    )
  )
    throw new Error('Check the saved decisions.')
  return parsed
}

export function reviewPins(file: ReviewFile) {
  const rank = Object.keys(kinds)
  return Object.values(file.views)
    .flatMap((sheet) => sheet.items.map((item) => ({ sheet, item })))
    .sort(
      (a, b) =>
        Number(!!b.item.conflict) - Number(!!a.item.conflict) || rank.indexOf(a.item.kind) - rank.indexOf(b.item.kind),
    )
}

/** The packet records the accepted layout. A local correction, including
 * clearing an answer for later, takes precedence without changing the file. */
export function initialDecisions(file: ReviewFile): Decisions {
  const decisions: Decisions = {}
  for (const { item } of reviewPins(file)) {
    if (item.accepted) decisions[item.id] = { answer: item.accepted, note: '' }
  }
  return decisions
}

export function exportDecisions(file: ReviewFile, decisions: Decisions) {
  const pins = reviewPins(file).flatMap(({ sheet, item }) => {
    const value = decisions[item.id]
    return value && (value.answer || value.note.trim())
      ? [{ id: item.id, sheet: sheet.title, feature: item.name, at: item.at, ...value }]
      : []
  })
  return JSON.stringify({ version: file.version, revision: file.revision, decisions: pins }, null, 2)
}
