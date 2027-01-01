/**
 * A plan display file (`docs/forestry-road-design/plan-display.md`, **Moving configurations between
 * projects**): a project's configurations written so another project can read them. Roads do not
 * travel, so a class is named, never listed with roads, and a configuration's class looks are keyed
 * by that name. Reading adds the file's configurations beside the project's own, under new ids and
 * names no configuration holds, matches each class look to the project's class of the same name and
 * adds a class with no roads for a name the project lacks. Everything is checked by the project
 * file's own parser (`parsePlanDisplay`), so a file can hold nothing a project could not.
 *
 * Pure: no DOM or network access.
 */
import {
  parsePlanDisplay,
  PLAN_DISPLAY_LIMITS,
  uniqueName,
  type PlanClassStyle,
  type PlanDisplayConfiguration,
  type PlanDisplaySettings,
} from './planDisplay'

export const PLAN_DISPLAY_FILE_SCHEMA = 'pgmaps-plan-display/v1'
/** A file larger than this is refused before it is read. */
export const PLAN_DISPLAY_FILE_MAX_BYTES = 1_000_000

export interface PlanDisplayFile {
  schema: typeof PLAN_DISPLAY_FILE_SCHEMA
  /** The project's classes by name, in their draw order. */
  classes: string[]
  /** Each configuration without its id, its class looks keyed by class name. */
  configurations: (Omit<PlanDisplayConfiguration, 'id' | 'classStyles'> & {
    classStyles?: Record<string, PlanClassStyle>
  })[]
}

/** The project's configurations as a file another project can read. */
export function planDisplayFile(settings: PlanDisplaySettings | undefined): PlanDisplayFile {
  const classes = settings?.classes ?? []
  const nameOf = new Map(classes.map((c) => [c.id, c.name]))
  return {
    schema: PLAN_DISPLAY_FILE_SCHEMA,
    classes: classes.map((c) => c.name),
    configurations: (settings?.configurations ?? []).map(({ id: _id, classStyles, ...rest }) => {
      const byName = Object.entries(classStyles ?? {}).flatMap(([classId, style]) => {
        const name = nameOf.get(classId)
        return name ? [[name, style] as const] : []
      })
      return { ...rest, ...(byName.length ? { classStyles: Object.fromEntries(byName) } : {}) }
    }),
  }
}

export interface PlanDisplayFileRead {
  settings: PlanDisplaySettings
  /** The configurations added, by the names they were given. */
  added: string[]
  /** What the reader did that the person should know: a class added, a name changed. */
  notes: string[]
}

const key = (name: string) => name.trim().toLowerCase()

/**
 * The project's settings with a file's configurations added. Nothing already in the project changes
 * except that a class the file names and the project lacks is added with no roads. Throws, naming the
 * fault, when the file does not read or would take the project past a limit.
 */
export function readPlanDisplayFile(
  value: unknown,
  settings: PlanDisplaySettings | undefined,
  alignmentIds: readonly string[],
  newId: () => string,
): PlanDisplayFileRead {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('This is not a plan display file.')
  const file = value as Record<string, unknown>
  if (file.schema !== PLAN_DISPLAY_FILE_SCHEMA) throw Error('This is not a plan display file.')
  if (!Array.isArray(file.configurations) || !file.configurations.length)
    throw Error('The file holds no plan display configuration.')
  const existing = settings?.configurations ?? []
  if (existing.length + file.configurations.length > PLAN_DISPLAY_LIMITS.configurations)
    throw Error(
      `The file holds ${file.configurations.length} configurations; a project keeps at most ${PLAN_DISPLAY_LIMITS.configurations} and this one has ${existing.length}.`,
    )

  const classes = [...(settings?.classes ?? [])]
  const classId = new Map(classes.map((c) => [key(c.name), c.id]))
  const notes: string[] = []
  const classFor = (name: unknown): string => {
    if (typeof name !== 'string' || !name.trim()) throw Error('A class look in the file has no class name.')
    const found = classId.get(key(name))
    if (found) return found
    const id = newId()
    classes.push({ id, name: name.trim().slice(0, PLAN_DISPLAY_LIMITS.name), alignmentIds: [] })
    classId.set(key(name), id)
    notes.push(`Class “${name.trim()}” added with no roads: move roads into it on Classes.`)
    return id
  }

  const names = existing.map((c) => c.name)
  const added: string[] = []
  const configurations = file.configurations.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      throw Error('A configuration in the file does not read.')
    const e = entry as Record<string, unknown>
    const wanted = typeof e.name === 'string' && e.name.trim() ? e.name.trim() : 'Plan display'
    const name = uniqueName(names, wanted)
    if (name !== wanted) notes.push(`“${wanted}” is named “${name}”: the project already has that name.`)
    names.push(name)
    added.push(name)
    const looks = e.classStyles
    const classStyles =
      looks && typeof looks === 'object' && !Array.isArray(looks)
        ? Object.fromEntries(Object.entries(looks).map(([className, style]) => [classFor(className), style]))
        : undefined
    const configuration: Record<string, unknown> = { ...e, id: newId(), name }
    delete configuration.classStyles
    if (classStyles) configuration.classStyles = classStyles
    return configuration
  })
  if (classes.length > PLAN_DISPLAY_LIMITS.classes)
    throw Error(`The file would take the project past ${PLAN_DISPLAY_LIMITS.classes} classes.`)

  // Checked as the project file would be: a fault anywhere refuses the whole file.
  const parsed = parsePlanDisplay(
    {
      classes,
      configurations: [...existing, ...configurations],
      activeId: settings?.activeId,
    },
    alignmentIds,
  )
  return { settings: parsed, added, notes }
}
