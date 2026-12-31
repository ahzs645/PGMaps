// Normalization layer for the free-text Nation names used in the org database.
// The org JSON keeps the names each organization actually writes; this resolver
// maps each to a canonical identity. It references THREE sources:
//   1. the relationship graph (verified Nations + people-groups),
//   2. the bcdatamapper Nation registry (incl. Nations not in the graph), and
//   3. (optional) the BC First Nation Community Locations GIS dataset, used to
//      VALIDATE a Nation and enrich it with coordinates / website / language.

import { bareNameKey, buildNationAliasIndex, nameKey } from '@/lib/acknowledgement/engine'
import type { RelationshipGraph } from '@/lib/acknowledgement/engine'
import nationRegistryData from '../../../../vendor/bcdatamapper/datascrapers/manual/output/acknowledgement/nation-registry.json'

export type NationStatus = 'nation' | 'people-group' | 'unlisted'

export type NationRegistryEntry = {
  /** Permanent, and the same in PofBC, which files the Nations' logos by it. The graph's id where it has one. */
  id: string
  canonical: string
  kind: 'nation' | 'people-group'
  /** Absent for peoples and alliances. */
  government?: 'first-nation' | 'nation-government'
  /** The federal number. The Province's community layer gives two First Nations one name, so join by this. */
  bandNumber?: string
  /** The `id` of the national government a village belongs to. */
  partOf?: string
  treaty?: { name: string; effective: string }
  aliases?: string[]
  graphNationId?: string
  /** Reads with "the" in a sentence, as peoples' names do. */
  article?: boolean
  /** The Nation's own site, opened and checked. Provincial lists still link some that were taken over. */
  website?: string
  /** The language or languages of the Nation, in the Province's naming. */
  language?: string
  /** What the Nation itself says about acknowledging its territory. */
  guidance?: NationGuidance[]
}

export type NationGuidance = {
  /** The Nation's exact words. */
  quote: string
  url: string
  kind: 'suggested_wording' | 'guidance' | 'request_process' | 'published_wording'
}

/** Authoritative GIS record for a Nation (from BC First Nation Community Locations). */
export type NationGisEntry = {
  name: string
  coordinates?: [number, number]
  website?: string
  languageGroup?: string
}

export type NationResolution = {
  input: string
  canonical: string
  status: NationStatus
  id?: string
  /** Backed by the verified relationship graph (vs. registry-only). */
  inGraph: boolean
  /** Authoritative GIS match (coordinates, website, language) when found. */
  gis?: NationGisEntry
}

// Canonical Nation registry owned by the bcdatamapper submodule.
export const nationRegistry = nationRegistryData as NationRegistryEntry[]

// Full names first, as in `buildNationAliasIndex`; the shortened ones only fill the gaps.
const registryIndex = new Map<string, NationRegistryEntry>()
for (const toKey of [nameKey, bareNameKey]) {
  for (const entry of nationRegistry) {
    for (const value of [entry.canonical, ...(entry.aliases ?? [])]) {
      const key = toKey(value)
      if (key && !registryIndex.has(key)) registryIndex.set(key, entry)
    }
  }
}

/** The registry's own entry for a Nation: its website, language and what it says about acknowledgment. */
export function findNationProfile({ id, names }: { id?: string; names: string[] }) {
  const linked = id && nationRegistry.find((entry) => entry.graphNationId === id)
  if (linked) return linked
  const keys = [...names.map(nameKey), ...names.map(bareNameKey)]
  return keys.map((key) => registryIndex.get(key)).find(Boolean)
}

function nameMatches(a: string, b: string) {
  if (!a || !b) return false
  if (a === b) return true
  if (a.includes(b) && b.length >= 4) return true
  if (b.includes(a) && a.length >= 4) return true
  return false
}

const GIS_NAME_FIELDS = [
  'PREFERRED_NAME',
  'FIRST_NATION_BC_NAME',
  'FIRST_NATION_FEDERAL_NAME',
  'ALTERNATIVE_NAME_1',
  'ALTERNATIVE_NAME_2',
]

/**
 * The ways one written name may be on file, most specific first: as written, without "Nation" or
 * "Peoples", then each half of "xʷsepsəm (Esquimalt) Nation". A half counts only when it is a name
 * already on file, so an unknown Nation is still reported as unlisted.
 */
export function spellingKeys(name: string): string[] {
  const bare = (value: string) =>
    value
      .replace(/^the\s+/i, '')
      .replace(
        /\s*[-–]?\s*(?:speaking\s+)?(?:first\s+nations?|indian\s+band|band\s+council|nations?|peoples?|tribes?|band|government)\s*$/i,
        '',
      )
      .trim()
  const inside = /\(([^)]+)\)/.exec(name)?.[1] ?? ''
  const outside = name.replace(/\([^)]*\)/g, ' ')
  const keys = [name, bare(name), outside, bare(outside), inside, bare(inside)].map(nameKey)
  // A one-letter remainder of a name in Indigenous orthography matches too much to mean anything.
  return [...new Set(keys)].filter((key) => key.replace(/\s/g, '').length >= 3)
}

/** Index the BC First Nation Community Locations features by normalized name. */
export function buildGisNationIndex(features: GeoJSON.Feature[]) {
  const index = new Map<string, NationGisEntry>()
  for (const feature of features) {
    const props = (feature.properties ?? {}) as Record<string, unknown>
    const name = String(
      props.FIRST_NATION_BC_NAME || props.PREFERRED_NAME || props.FIRST_NATION_FEDERAL_NAME || '',
    ).trim()
    if (!name) continue
    const coordinates =
      feature.geometry?.type === 'Point' ? (feature.geometry.coordinates as [number, number]) : undefined
    const website = String(props.URL_TO_FIRST_NATION_WEBSITE || props.URL_TO_BC_WEBSITE || '').trim() || undefined
    const languageGroup = String(props.LANGUAGE_GROUP || '').trim() || undefined
    const entry: NationGisEntry = { name, coordinates, website, languageGroup }
    for (const field of GIS_NAME_FIELDS) {
      const value = props[field]
      if (!value) continue
      const key = nameKey(String(value))
      if (key && !index.has(key)) index.set(key, entry)
    }
  }
  return index
}

/**
 * Build a resolver that canonicalizes free-text Nation names against the graph
 * and the in-repo registry, and (when `gisFeatures` is supplied) enriches each
 * match with authoritative GIS data. Memoize on its inputs in the caller.
 */
export function createNationResolver(graph: RelationshipGraph | null, gisFeatures?: GeoJSON.Feature[]) {
  const nationIndex = graph ? buildNationAliasIndex(graph) : new Map<string, string>()
  const nationName = new Map<string, string>()
  const peopleGroupIndex = new Map<string, { id: string; name: string }>()

  if (graph) {
    for (const nation of graph.nations) nationName.set(nation.id, nation.preferredName)
    for (const group of graph.peopleGroups) {
      const display = group.displayName || group.preferredName
      const add = (value?: string) => {
        if (!value) return
        const key = nameKey(value)
        if (key && !peopleGroupIndex.has(key)) peopleGroupIndex.set(key, { id: group.id, name: display })
      }
      add(group.preferredName)
      add(group.displayName)
      group.alternateNames?.forEach(add)
    }
  }

  const gisIndex = gisFeatures ? buildGisNationIndex(gisFeatures) : null
  const gisList = gisIndex ? [...gisIndex.entries()] : []
  const gisLookup = (...names: string[]): NationGisEntry | undefined => {
    if (!gisIndex) return undefined
    for (const name of names) {
      const key = nameKey(name)
      const exact = gisIndex.get(key)
      if (exact) return exact
    }
    for (const name of names) {
      const key = nameKey(name)
      for (const [gisKey, entry] of gisList) if (nameMatches(gisKey, key)) return entry
    }
    return undefined
  }

  const known = (key: string) => nationIndex.has(key) || peopleGroupIndex.has(key) || registryIndex.has(key)

  return function canonicalize(name: string): NationResolution {
    const key = spellingKeys(name).find(known) ?? nameKey(name)
    let resolution: NationResolution

    const nationId = nationIndex.get(key)
    const group = peopleGroupIndex.get(key)
    const entry = registryIndex.get(key)

    if (nationId) {
      resolution = {
        input: name,
        canonical: nationName.get(nationId) ?? name,
        status: 'nation',
        id: nationId,
        inGraph: true,
      }
    } else if (group) {
      resolution = { input: name, canonical: group.name, status: 'people-group', id: group.id, inGraph: true }
    } else if (entry) {
      const canonical = entry.graphNationId ? (nationName.get(entry.graphNationId) ?? entry.canonical) : entry.canonical
      resolution = {
        input: name,
        canonical,
        status: entry.kind,
        id: entry.graphNationId,
        inGraph: Boolean(entry.graphNationId),
      }
    } else {
      resolution = { input: name, canonical: name, status: 'unlisted', inGraph: false }
    }

    const gis = gisLookup(name, resolution.canonical)
    return gis ? { ...resolution, gis } : resolution
  }
}
