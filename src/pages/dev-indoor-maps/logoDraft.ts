import {
  formatRecords,
  formatSources,
  isLogoName,
  logoSizes,
  pictureProblem,
  readRecords,
  sizeEnding,
  smallSizes,
  type LogoRecord,
  type LogoRecords,
  type LogoSize,
  type Picture,
  type SmallSize,
  type SizeMade,
} from './logoSizes.ts'

// The logos as the campus editor changes them, before they are in the project. No DOM, as the local server that saves
// them uses it too.

/** A logo with changes. A size that is left out is as the project has it, and `null` has no picture of its own. */
export type LogoEdit = {
  /** Not in the project yet. */
  added?: true
  /** Where it comes from. */
  source: string
  made: LogoRecord
  files: Partial<Record<LogoSize, Picture | null>>
}
/** Only those with changes, by name. */
export type LogoDraft = Readonly<Record<string, LogoEdit>>

export type LogoHistory = { past: readonly LogoDraft[]; now: LogoDraft; future: readonly LogoDraft[]; field?: string }
const STEPS = 100
export const startLogos = (now: LogoDraft = {}): LogoHistory => ({ past: [], now, future: [] })
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
export function changeLogos(history: LogoHistory, next: LogoDraft, field?: string): LogoHistory {
  if (same(history.now, next)) return history
  if (field && field === history.field && history.past.length) return { ...history, now: next, future: [] }
  return { past: [...history.past, history.now].slice(-STEPS), now: next, future: [], field }
}
export function undoLogos({ past, now, future }: LogoHistory): LogoHistory {
  const last = past[past.length - 1]
  return last ? { past: past.slice(0, -1), now: last, future: [now, ...future] } : { past, now, future }
}
export function redoLogos({ past, now, future }: LogoHistory): LogoHistory {
  const [next, ...rest] = future
  return next ? { past: [...past, now], now: next, future: rest } : { past, now, future }
}

/** "khasdzoon-yuskut" as words. */
export const logoWords = (name: string) => name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase())
/** The step between two versions, such as "change Degrees". */
export function logoStep(before: LogoDraft | undefined, after: LogoDraft | undefined): string | undefined {
  if (!before || !after) return undefined
  const names = [...new Set([...Object.keys(before), ...Object.keys(after)])]
  const changed = names.filter((name) => !same(before[name], after[name]))
  if (changed.length !== 1) return changed.length ? `change ${changed.length} logos` : undefined
  const [name] = changed
  if (!after[name]) return (before[name].added ? 'remove ' : 'put back ') + logoWords(name)
  return (!before[name] && after[name].added ? 'add ' : 'change ') + logoWords(name)
}
export const undoesLogos = ({ past, now }: LogoHistory) => logoStep(past[past.length - 1], now)
export const redoesLogos = ({ now, future }: LogoHistory) => logoStep(now, future[0])

export type LogoFile = { records: LogoRecords; sources: Readonly<Record<string, string>> }
/** How each small size is made. One nobody has said it of has a picture of its own, or none and so is automatic. */
export function madeOf(name: string, { records }: LogoFile, has: (size: SmallSize) => boolean): Required<LogoRecord> {
  const made = (size: SmallSize): SizeMade => records[name]?.[size] ?? { how: has(size) ? 'own' : 'auto' }
  return { lists: made('lists'), map: made('map') }
}

/** Changes one logo, starting from how the project has it. */
export function editLogo(
  draft: LogoDraft,
  name: string,
  from: { source: string; made: LogoRecord },
  change: { source?: string; made?: LogoRecord; files?: LogoEdit['files'] },
): LogoDraft {
  const was: LogoEdit = draft[name] ?? { source: from.source, made: from.made, files: {} }
  return {
    ...draft,
    [name]: {
      ...was,
      source: change.source ?? was.source,
      made: { ...was.made, ...change.made },
      files: { ...was.files, ...change.files },
    },
  }
}
export function dropLogo(draft: LogoDraft, name: string): LogoDraft {
  return Object.fromEntries(Object.entries(draft).filter(([own]) => own !== name))
}
/** Gives a new logo another name. */
export function renameLogo(draft: LogoDraft, name: string, next: string): LogoDraft {
  const { [name]: edit, ...rest } = draft
  return edit?.added && !rest[next] ? { ...rest, [next]: edit } : draft
}

/** A name for a new logo, from its file's. */
export function freshLogoName(file: string, taken: readonly string[]): string {
  const slug =
    file
      .replace(/\.\w+$/, '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f’']/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40)
      .replace(/(-(mark|map|logo))+$|-$/g, '') || 'logo'
  let name = slug
  for (let n = 2; taken.includes(name); n++) name = slug + '-' + n
  return name
}

export type LogoProblem = { name: string; message: string }
/** What has to be put right before the logos can be saved. */
export function logoProblems(draft: LogoDraft): LogoProblem[] {
  return Object.entries(draft).flatMap(([name, { added, source, made, files }]) => {
    const wrong: string[] = []
    if (!isLogoName(name)) wrong.push('Its name may have only small letters, digits and dashes.')
    if (!source.trim()) wrong.push('Say where it comes from.')
    if (added && !files.page) wrong.push('It has no picture.')
    for (const size of logoSizes) {
      const problem = files[size] && pictureProblem(files[size])
      if (problem) wrong.push(problem)
    }
    if (files.page === null) wrong.push('It has no picture.')
    try {
      readRecords({ [isLogoName(name) ? name : 'logo']: made })
    } catch (error) {
      wrong.push((error as Error).message)
    }
    return wrong.map((message) => ({ name, message }))
  })
}

/** Reads changes from a file or a request. Anything wrong is an error. */
export function readDraft(value: unknown): LogoDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('It has no logos.')
  for (const [name, edit] of Object.entries(value as Record<string, Partial<LogoEdit> | undefined>)) {
    const { added, source, made, files, ...rest } = edit ?? {}
    const whole =
      isLogoName(name) &&
      typeof source === 'string' &&
      (added === undefined || added === true) &&
      made &&
      files &&
      !Object.keys(rest).length &&
      Object.keys(files).every((size) => (logoSizes as readonly string[]).includes(size))
    if (!whole) throw Error(`The logo "${name}" could not be read.`)
    readRecords({ [name]: made })
    for (const picture of Object.values(files)) {
      const problem = picture && pictureProblem(picture)
      if (problem) throw Error(`${logoWords(name)}: ${problem}`)
    }
  }
  return value as LogoDraft
}

/** The project's two lists with the changes in them, as text. */
export function savedLists({ records, sources }: LogoFile, draft: LogoDraft) {
  const made = Object.entries(draft).map(([name, edit]) => {
    // Automatic with the whole logo is what a size is without a word about it.
    const said = smallSizes.filter((size) => {
      const own = edit.made[size]
      return own && !(own.how === 'auto' && !own.box)
    })
    return [name, Object.fromEntries(said.map((size) => [size, edit.made[size]]))] as const
  })
  return {
    records: formatRecords({ ...records, ...Object.fromEntries(made) }),
    sources: formatSources({
      ...sources,
      ...Object.fromEntries(Object.entries(draft).map(([name, { source }]) => [name, source.trim()])),
    }),
  }
}
/** The pictures a save writes, by the name of their file without its ending, or `null` to take one away. */
export const savedPictures = (draft: LogoDraft): [file: string, picture: Picture | null][] =>
  Object.entries(draft).flatMap(([name, { files }]) =>
    logoSizes.flatMap((size): [string, Picture | null][] => {
      const picture = files[size]
      return picture === undefined ? [] : [[name + sizeEnding[size], picture]]
    }),
  )
/** What to hash to tell whether the project's lists have changed. */
export const listsText = (records: string, sources: string) => records + '\n' + sources
