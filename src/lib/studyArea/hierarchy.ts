import { getLevelOptionsForSource, getStudyAreaLevelLabel } from './options'
import type { BoundarySource, RegionLevel } from './types'

/**
 * What the levels of a boundary source are to each other. They are listed the same way everywhere, but only the
 * first kind is a hierarchy:
 *
 * - `nested`: each area lies inside one of the level above (health, census, postal, fire, drainage).
 * - `choice`: separate maps of the same places, one at a time (elementary or secondary catchments).
 * - `overlapping`: areas of one level lie over each other, so they have no total (named watersheds).
 * - `single`: one level, nothing to choose.
 */
export type LevelRelation = 'nested' | 'choice' | 'overlapping' | 'single'

export interface LevelStep {
  level: RegionLevel
  /** Levels whose areas hold these ones whole, where an area's own record says which. Nearest last. */
  inside: RegionLevel[]
  /** The same areas shown another way: offered beside the step, never as a step of its own. */
  variants: RegionLevel[]
}

type Properties = Record<string, unknown>

const RELATIONS: Partial<Record<BoundarySource, LevelRelation>> = {
  cityPG: 'choice',
  rangeTenure: 'choice',
  namedWatershed: 'overlapping',
}

/** Another cut of the same level: North/South adds a class to each subdivision, and `da` is a Lab's local part of BC. */
const VARIANT_OF: Partial<Record<RegionLevel, RegionLevel>> = {
  northSouthCsd: 'csd',
  bcDaSimplified: 'da',
}

/**
 * Which level holds which. Read off the published records, not assumed: Major River Basins come from another atlas
 * than Watershed Groups and record no link to them, and an NR Region does not name its Area.
 */
const INSIDE: Partial<Record<RegionLevel, RegionLevel[]>> = {
  hsda: ['healthAuthority'],
  lha: ['hsda'],
  chsa: ['lha'],
  csd: ['cd'],
  northSouthCsd: ['cd'],
  ct: ['csd'],
  da: ['csd', 'ct'],
  bcDaSimplified: ['csd', 'ct'],
  db: ['da'],
  postalPrefix2: ['postalRegion'],
  fsa: ['postalPrefix2'],
  assessmentWatershed: ['watershedGroup'],
  drainageRegion: ['oceanDrainageArea'],
  fireZone: ['fireCentre'],
  nrDistrict: ['nrRegion'],
}

/**
 * How far the explorer's file of a census level reaches. Census Subdivisions are published for the whole country and
 * the levels around them for BC only, so their counts are not steps of one ladder unless each says which it covers.
 */
const COVERAGE: Partial<Record<RegionLevel, 'BC' | 'Canada'>> = {
  cd: 'BC',
  csd: 'Canada',
  northSouthCsd: 'Canada',
  ct: 'BC',
  da: 'BC',
  bcDaSimplified: 'BC',
  db: 'BC',
}

/** The Statistics Canada code BC's census areas start with. */
const BC_CODE = '59'

/** The property an area carries for a level it lies inside. The first that is filled in wins. */
const PARENT_KEYS: Partial<Record<RegionLevel, { code: string[]; name: string[] }>> = {
  healthAuthority: {
    code: ['parentHealthAuthorityId', 'HLTH_AUTHORITY_CODE'],
    name: ['parentHealthAuthorityName', 'HLTH_AUTHORITY_NAME'],
  },
  hsda: {
    code: ['parentHsdaId', 'HLTH_SERVICE_DLVR_AREA_CODE'],
    name: ['parentHsdaName', 'HLTH_SERVICE_DLVR_AREA_NAME'],
  },
  lha: { code: ['parentLhaId', 'LOCAL_HLTH_AREA_CODE'], name: ['parentLhaName', 'LOCAL_HLTH_AREA_NAME'] },
  chsa: { code: ['parentChsaId', 'CMNTY_HLTH_SERV_AREA_CODE'], name: ['parentChsaName', 'CMNTY_HLTH_SERV_AREA_NAME'] },
  cd: { code: ['parentCdId', 'CDUID'], name: ['parentCdName', 'CDNAME'] },
  csd: { code: ['parentCsdId', 'CSDUID'], name: ['parentCsdName', 'CSDNAME'] },
  ct: { code: ['parentCtId', 'CTUID'], name: ['parentCtName', 'CTNAME'] },
  da: { code: ['parentDaId', 'DAUID'], name: ['parentDaName', 'DANAME'] },
  watershedGroup: { code: ['WATERSHED_GROUP_CODE'], name: ['WATERSHED_GROUP_NAME'] },
  oceanDrainageArea: { code: ['ODA_Code'], name: ['ODA_Name'] },
  fireCentre: { code: ['FIRE_CENTRE'], name: ['FIRE_CENTRE'] },
  nrRegion: { code: ['REGION_ORG_UNIT'], name: ['REGION_ORG_UNIT_NAME'] },
}

/** A postal code's prefixes are the areas it lies inside, so nothing has to be recorded for them. */
const POSTAL_PREFIX: Partial<Record<RegionLevel, number>> = { postalRegion: 1, postalPrefix2: 2 }

export function levelRelation(source: BoundarySource): LevelRelation {
  if (getLevelOptionsForSource(source).length < 2) return 'single'
  return RELATIONS[source] ?? 'nested'
}

/** The levels of a source from the largest areas to the smallest, with each variant beside the step it varies. */
export function levelSteps(source: BoundarySource): LevelStep[] {
  const levels = getLevelOptionsForSource(source).map((option) => option.value)
  return levels
    .filter((level) => !levels.includes(VARIANT_OF[level] as RegionLevel))
    .map((level) => ({
      level,
      inside: (INSIDE[level] ?? []).filter((parent) => levels.includes(parent)),
      variants: levels.filter((other) => VARIANT_OF[other] === level),
    }))
}

/** The step a level belongs to: itself, or the one it is a variant of. */
export const stepOfLevel = (level: RegionLevel): RegionLevel => VARIANT_OF[level] ?? level

/** The levels an area of `level` can be split into, nearest first. */
export function levelsInside(source: BoundarySource, level: RegionLevel): RegionLevel[] {
  const step = stepOfLevel(level)
  return levelSteps(source)
    .filter((other) => other.inside.includes(step))
    .map((other) => other.level)
}

/** Whether areas of `level` lie inside areas of `ancestor`, however many steps apart. */
export function levelLiesInside(level: RegionLevel, ancestor: RegionLevel): boolean {
  return (INSIDE[stepOfLevel(level)] ?? []).some((parent) => parent === ancestor || levelLiesInside(parent, ancestor))
}

/** What a level covers, for a source whose levels do not all cover the same ground. */
export function levelCoverage(source: BoundarySource, level: RegionLevel): 'BC' | 'Canada' | null {
  const levels = levelSteps(source).map((step) => COVERAGE[step.level])
  return new Set(levels).size > 1 ? (COVERAGE[level] ?? null) : null
}

/** Whether a level has any areas where this one is: an Ontario subdivision has no division or tract to open. */
export function levelReaches(area: Pick<Area, 'level' | 'code'>, level: RegionLevel): boolean {
  if (COVERAGE[area.level] !== 'Canada' || COVERAGE[level] !== 'BC') return true
  return area.code.startsWith(BC_CODE)
}

export interface AreaRef {
  level: RegionLevel
  code: string
  /** The code where the record gives no name. */
  name: string
}

const filled = (properties: Properties, keys: string[]) => {
  for (const key of keys) {
    const value = properties[key]
    if (value != null && String(value).trim()) return String(value).trim()
  }
  return null
}

function recorded(level: RegionLevel, code: string, properties: Properties): AreaRef | null {
  const prefix = POSTAL_PREFIX[level]
  if (prefix) return { level, code: code.slice(0, prefix), name: code.slice(0, prefix) }
  const keys = PARENT_KEYS[level]
  const parentCode = keys && filled(properties, keys.code)
  return parentCode ? { level, code: parentCode, name: filled(properties, keys.name) ?? parentCode } : null
}

interface Area {
  source: BoundarySource
  level: RegionLevel
  code: string
  properties: Properties
}

/** The areas this one lies inside, largest first, as far as its own record names them. */
export function areaPath({ source, level, code, properties }: Area): AreaRef[] {
  return levelSteps(source)
    .filter((step) => levelLiesInside(level, step.level))
    .map((step) => recorded(step.level, code, properties))
    .filter((ref): ref is AreaRef => ref !== null)
}

/** Areas of another source an area is matched to, where its record says so: a census area's health areas. */
export function areaMatches({ source, code, properties }: Area): AreaRef[] {
  if (source !== 'census') return []
  return levelSteps('bcHealth')
    .map((step) => recorded(step.level, code, properties))
    .filter((ref): ref is AreaRef => ref !== null)
}

export function areaLiesInside(area: Area, parent: Pick<AreaRef, 'level' | 'code'>): boolean {
  return (
    levelLiesInside(area.level, parent.level) &&
    recorded(parent.level, area.code, area.properties)?.code === parent.code
  )
}

/** `Northern › Northern Interior`: the path in one line. */
export const areaPathText = (path: AreaRef[]) => path.map((ref) => ref.name).join(' › ')

export const relationText: Record<LevelRelation, string | null> = {
  nested: 'Each area lies inside one of the level above.',
  choice: 'Separate maps of the same places. Pick one.',
  overlapping: 'Areas of one level overlap, so there is no total.',
  single: null,
}

const VERSION_LABELS: Partial<Record<RegionLevel, string>> = {
  csd: 'Subdivisions',
  northSouthCsd: 'North / South',
  da: 'Prince George',
  bcDaSimplified: 'All BC',
}

/** What tells a level's versions apart, for a toggle under the level's own name. */
export const versionLabel = (level: RegionLevel) => VERSION_LABELS[level] ?? getStudyAreaLevelLabel(level)

/** A level's name without what its source already says: "Order 8" on a slider, "Tract" among census levels. */
export const shortLevelLabel = (level: RegionLevel) =>
  getStudyAreaLevelLabel(level)
    .replace(/^(Stream|Census) /, '')
    .replace(/ School Catchment$/, '')
    .replace(/ \(.*\)$/, '')
