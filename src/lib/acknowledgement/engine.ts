import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { point } from '@turf/helpers'
import { haversineKm } from '@/lib/geo'
import type { LandTerm } from './publishedStatements'

export type SourceKey = 'verified' | 'published' | 'nativeLand' | 'cad' | 'treaty' | 'reserve' | 'local'
export type MatchType = 'place' | 'municipality' | 'boundary'
export type AcknowledgementPurpose = 'venue' | 'operations' | 'distributed'
export type WordingMode = 'short' | 'formal' | 'event' | 'institutional'

/** Whose voice the acknowledgement is spoken in. */
export type SpeakerPerspective = 'collective' | 'individual' | 'organization'

export type WordingOptions = {
  includeTreatyContext: boolean
  /** "In Kelowna": opens the sentence when a draft covers more than one place. */
  at?: string
  /** Names to recognize without saying anything about territory. */
  alsoRecognize?: string[]
  includePeopleGroupContext: boolean
  /** Speaker voice — defaults to 'collective' (the existing "we" framing). */
  perspective?: SpeakerPerspective
  /** Organization name, used when perspective is 'organization'. */
  organizationName?: string
  purpose?: AcknowledgementPurpose
}

export type RelationshipSource = {
  id: string
  title: string
  url: string
  sourceType: string
}

export type PeopleGroupRecord = {
  id: string
  preferredName: string
  alternateNames?: string[]
  displayName: string
}

export type NationRecord = {
  id: string
  preferredName: string
  alternateNames?: string[]
  peopleGroupIds?: string[]
  /** A people's name that reads with "the" in a sentence: "the Secwépemc", "the Gitxsan". */
  article?: boolean
}

export type ReferenceAreaRecord = {
  id: string
  name: string
  nationId?: string
  areaType: string
  geometryStatus: 'reference_map_only' | 'available_geojson' | 'manual_review'
  geometrySource?: {
    dataset: 'native-land' | 'indigenous'
    category: 'territories' | 'languages' | 'treaties' | 'first_nations_treaty_areas' | 'first_nations_treaty_lands'
    property: string
    value: string
  }
  sourceRefs: string[]
  caveat: string
}

export type PlaceRecord = {
  id: string
  name: string
  type: string
  locationNames?: string[]
  addressAliases?: string[]
  /** Broad consistency check for place-name matching, never a territory boundary. */
  matchRegion?: { latitude: number; longitude: number; radiusKm: number }
}

export type PlaceRelationshipRecord = {
  id: string
  placeId: string
  relationshipType:
    | 'continuing_relationships'
    | 'traditional_territory'
    | 'traditional_territories'
    | 'traditional_lands'
    | 'on_or_near_traditional_territories'
    | 'village_lands_within_treaty'
    | 'academic_campus_on_territory'
    | 'operations_on_territories'
    | 'campus_on_territory'
    | 'campus_on_peoples_territory'
    /** What an organization's own published words claim (`publishedStatements.ts`). */
    | 'published_statement'
    /** Named by a published statement that says nothing about whose land it is. */
    | 'published_recognition'
  /** `published_statement` only: the statement's own word for the land. */
  landTerm?: LandTerm
  /** `published_recognition` only: the statement says these Nations are part of this one. */
  includedIn?: string
  territoryStatus?: 'unceded'
  territoryQualifiers?: string[]
  treatyId?: string
  treatyName?: string
  landName?: string
  languageContext?: string[]
  nationIds: string[]
  peopleGroupIds?: string[]
  nationPeopleGroups?: Record<string, string[]>
  referenceAreaIds?: string[]
  verificationStatus: string
  sourceRefs: string[]
}

export type RelationshipGraph = {
  generatedAt: string
  notes?: string[]
  sources: RelationshipSource[]
  peopleGroups: PeopleGroupRecord[]
  nations: NationRecord[]
  referenceAreas?: ReferenceAreaRecord[]
  places: PlaceRecord[]
  placeRelationships: PlaceRelationshipRecord[]
}

export type GeocodeLike = {
  fullAddress: string
  latitude: number
  longitude: number
}

export type MatchedRelationshipPlace = {
  place: PlaceRecord
  relationships: PlaceRelationshipRecord[]
}

export type SourceMatch = {
  source: SourceKey
  name: string
  label: string
  detail?: string
  /** Curated trust level, set only on `verified` matches (from the relationship record). */
  verificationStatus?: string
  /** The source recognizes this Nation without saying whose territory the place is on. */
  recognitionOnly?: boolean
}

export type GeometryUrlResolver = (source: ReferenceAreaRecord['geometrySource']) => string | null
export type GeoJsonLoader = (url: string) => Promise<GeoJSON.FeatureCollection>

type FeatureProperties = Record<string, unknown>

export const defaultWordingOptions: WordingOptions = {
  includeTreatyContext: true,
  includePeopleGroupContext: true,
}

export function formatList(items: string[]) {
  if (items.length <= 1) return items[0] ?? ''
  if (items.length === 2) return `${items[0]} and ${items[1]}`
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`
}

export function normalizeName(name: string) {
  return name
    .toLowerCase()
    .replace(/first nation|indian band|band|treaty area|treaty lands/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * The key two spellings of one name share: "Líl̓wat", "Lil’wat" and "Lil'wat" are the same Nation.
 * Letters outside ASCII are kept, so names written in their own orthography stay distinct;
 * `normalizeName` drops them and remains only for ids already saved in drafts.
 */
export function nameKey(name: string) {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[łɬⱡƚ]/g, 'l')
    .replace(/[\p{M}\p{Lm}'’‘`´?ʔʕɂɁ:·.,]/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** `nameKey` without the words for a Nation's government, tried only after the full name. */
export function bareNameKey(name: string) {
  return nameKey(name)
    .replace(/\b(?:first nations?|indian band|band council|band|treaty area|treaty lands)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function candidateId(name: string) {
  return normalizeName(name).replace(/\s+/g, '-') || name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
}

/**
 * Index of a Nation's names (preferred + alternates) -> stable nation.id, so source matches that
 * name a Nation differently still resolve to one identity. Full names go in first: the "Okanagan
 * Indian Band" is one Nation of the Okanagan people, not another spelling of them.
 */
export function buildNationAliasIndex(graph: RelationshipGraph): Map<string, string> {
  const index = new Map<string, string>()
  for (const toKey of [nameKey, bareNameKey]) {
    for (const nation of graph.nations) {
      for (const name of [nation.preferredName, ...(nation.alternateNames ?? [])]) {
        const key = toKey(name)
        if (key && !index.has(key)) index.set(key, nation.id)
      }
    }
  }
  return index
}

/**
 * Resolve a free-text Nation name to a graph nation.id via the alias index. Maps often write a
 * territory's name with the people's in brackets, "snʕickstx tmxʷúlaʔxʷ (Sinixt)", so each half is
 * tried when the whole is not on file.
 */
export function resolveNationId(name: string, index: Map<string, string>): string | undefined {
  const inside = /\(([^)]+)\)/.exec(name)?.[1]
  const spellings = inside ? [name, name.replace(/\([^)]*\)/g, ' '), inside] : [name]
  for (const spelling of spellings) {
    const key = nameKey(spelling)
    // A one-letter remainder of a name in Indigenous orthography matches too much to mean anything.
    if (spelling !== name && key.length < 3) continue
    const id = index.get(key) ?? index.get(bareNameKey(spelling))
    if (id) return id
  }
  return undefined
}

export function sourceTitle(graph: RelationshipGraph | null, sourceId: string) {
  return graph?.sources.find((source) => source.id === sourceId)?.title ?? sourceId
}

export function nationName(graph: RelationshipGraph, nationId: string) {
  return graph.nations.find((nation) => nation.id === nationId)?.preferredName ?? nationId
}

export function peopleGroupName(graph: RelationshipGraph, peopleGroupId: string) {
  return graph.peopleGroups.find((group) => group.id === peopleGroupId)?.displayName ?? peopleGroupId
}

export function referenceAreaLabel(graph: RelationshipGraph, areaId: string) {
  return graph.referenceAreas?.find((area) => area.id === areaId)?.name ?? areaId
}

export function selectedNationIdsForRelationship(relationship: PlaceRelationshipRecord, selectedIds?: string[]) {
  if (selectedIds === undefined) return relationship.nationIds
  const selected = new Set(selectedIds)
  // Candidate identity is the stable nation.id, so selection matches directly.
  const filtered = relationship.nationIds.filter((nationId) => selected.has(nationId))
  return filtered
}

export function peopleGroupIdsForNations(relationship: PlaceRelationshipRecord, nationIds: string[]) {
  if (!relationship.nationPeopleGroups) return relationship.peopleGroupIds ?? []
  const ids = new Set<string>()
  nationIds.forEach((nationId) => {
    relationship.nationPeopleGroups?.[nationId]?.forEach((peopleGroupId) => ids.add(peopleGroupId))
  })
  return Array.from(ids)
}

export function buildAffiliationSentence(
  graph: RelationshipGraph,
  relationship: PlaceRelationshipRecord,
  nationIds: string[],
) {
  const grouped = new Map<string, string[]>()
  nationIds.forEach((nationId) => {
    const peopleGroupIds =
      relationship.nationPeopleGroups?.[nationId] ??
      (graph.nations.find((nation) => nation.id === nationId)?.peopleGroupIds ?? []).filter((id) =>
        relationship.peopleGroupIds?.includes(id),
      )
    peopleGroupIds
      .filter((peopleGroupId) => peopleGroupId !== nationId)
      .forEach((peopleGroupId) => {
        const names = grouped.get(peopleGroupId) ?? []
        names.push(nationName(graph, nationId))
        grouped.set(peopleGroupId, names)
      })
  })

  const clauses = Array.from(grouped.entries()).map(
    ([peopleGroupId, names]) =>
      `${formatList(names)} ${names.length === 1 ? 'is' : 'are'} part of the ${peopleGroupName(graph, peopleGroupId)}`,
  )
  return clauses.length > 0 ? `${formatList(clauses)}.` : ''
}

export function relationshipCorePhrase(
  graph: RelationshipGraph,
  relationship: PlaceRelationshipRecord,
  selectedIds?: string[],
  options: WordingOptions = defaultWordingOptions,
) {
  const nationIds = selectedNationIdsForRelationship(relationship, selectedIds)
  if (!nationIds.length) return ''
  const nations = formatList(nationIds.map((nationId) => nationName(graph, nationId)))
  const peopleGroups = options.includePeopleGroupContext
    ? peopleGroupIdsForNations(relationship, nationIds).map((peopleGroupId) => peopleGroupName(graph, peopleGroupId))
    : []

  if (relationship.relationshipType === 'continuing_relationships') return ''
  if (relationship.relationshipType === 'published_recognition') return ''

  if (relationship.relationshipType === 'published_statement') {
    // "On Treaty 8 territory" names the treaty and leaves whose land it is unsaid.
    if (!relationship.landTerm) {
      return options.includeTreatyContext && relationship.treatyName ? `${relationship.treatyName} territory` : ''
    }
    const words = [
      ...(relationship.territoryQualifiers ?? []),
      ...(relationship.territoryStatus === 'unceded' ? ['unceded'] : []),
    ]
    const names = formatList(
      nationIds.map((nationId) => {
        return nationWithArticle(graph, nationId)
      }),
    )
    const treaty =
      options.includeTreatyContext && relationship.treatyName ? ` in ${relationship.treatyName} territory` : ''
    return `the ${words.length ? `${words.join(', ')} ` : ''}${relationship.landTerm} of ${names}${treaty}`
  }

  if (relationship.relationshipType === 'traditional_lands') {
    const treaty =
      options.includeTreatyContext && relationship.treatyName ? ` in ${relationship.treatyName} territory` : ''
    return `the traditional lands of ${nations}${treaty}`
  }

  if (relationship.relationshipType === 'operations_on_territories') {
    const status = relationship.territoryStatus === 'unceded' ? 'unceded ' : ''
    const peoplePhrase = peopleGroups.length > 0 ? `the ${formatList(peopleGroups)}, including ` : ''
    return `${status}territories of ${peoplePhrase}${nations}`
  }

  if (relationship.relationshipType === 'campus_on_peoples_territory') {
    const qualifiers = relationship.territoryQualifiers?.length ? `${relationship.territoryQualifiers.join(', ')} ` : ''
    const status = relationship.territoryStatus === 'unceded' ? 'unceded ' : ''
    return `the ${qualifiers}${status}territory of the ${nations}`
  }

  if (
    relationship.relationshipType === 'academic_campus_on_territory' ||
    relationship.relationshipType === 'campus_on_territory'
  ) {
    const qualifiers = relationship.territoryQualifiers?.length ? `${relationship.territoryQualifiers.join(', ')} ` : ''
    const status = relationship.territoryStatus === 'unceded' ? 'unceded ' : ''
    const languagePrefix =
      options.includePeopleGroupContext && relationship.languageContext?.length
        ? `${formatList(relationship.languageContext)} `
        : ''
    return `the ${qualifiers}${status}territory of the ${languagePrefix}${nations}`
  }

  if (relationship.relationshipType === 'on_or_near_traditional_territories') {
    const status = relationship.territoryStatus === 'unceded' ? 'unceded ' : ''
    const peoplePhrase = peopleGroups.length > 0 ? `${formatList(peopleGroups)} ` : ''
    return `on or near ${status}traditional ${peoplePhrase}territories including ${nations}`
  }

  if (relationship.relationshipType === 'village_lands_within_treaty') {
    const treaty =
      options.includeTreatyContext && relationship.treatyName ? ` within ${relationship.treatyName} territory` : ''
    return relationship.landName ? `on ${relationship.landName}${treaty}` : ''
  }

  const status = relationship.territoryStatus === 'unceded' ? 'unceded ' : ''
  const territory =
    relationship.relationshipType === 'traditional_territories' ? 'traditional territories' : 'traditional territory'
  return `${status}${territory} of ${nations}`
}

/** "the Songhees Nation", but "Tla’amin" and "Cowichan Tribes" as they are. */
export function withArticle(name: string) {
  return /\b(?:Nations?|Peoples?|Tribe|Band|Government)$/.test(name) ? `the ${name}` : name
}

export function nationWithArticle(graph: RelationshipGraph, id: string) {
  const nation = graph.nations.find((item) => item.id === id)
  return nation?.article ? `the ${nation.preferredName}` : withArticle(nationName(graph, id))
}

/** Prefix a core phrase with "on" unless it already opens with one (e.g. "on Village Lands"). */
function onPhrase(core: string) {
  return /^on\b/i.test(core) ? core : `on ${core}`
}

/** Only reviewed place-specific facts can supply generated location claims. */
export function usableRelationships(match: MatchedRelationshipPlace) {
  if (match.place.type === 'boundary_reference_area') return []
  return match.relationships.filter((relation) =>
    ['verified_institutional', 'verified_local_context', 'verified_institutional_context'].includes(
      relation.verificationStatus,
    ),
  )
}

function acknowledgementSubject(options: { perspective?: SpeakerPerspective; organizationName?: string }) {
  return options.perspective === 'individual'
    ? 'I'
    : options.perspective === 'organization'
      ? options.organizationName?.trim() || 'Our organization'
      : 'We'
}

export function buildRelationshipAcknowledgement(
  mode: WordingMode,
  graph: RelationshipGraph,
  match: MatchedRelationshipPlace,
  selectedIds?: string[],
  options: WordingOptions = defaultWordingOptions,
) {
  if (match.place.type === 'operations_area' && (options.purpose ?? 'venue') !== 'operations') return ''
  const usable = usableRelationships(match)
  const ids = selectedIds ?? [...new Set(usable.flatMap((relation) => relation.nationIds))]
  // A checkbox changes the selection, never the strength or meaning of evidence.
  if (!ids.length || ids.some((id) => !usable.some((relation) => relation.nationIds.includes(id)))) return ''
  const relationships = usable.filter((relation) => selectedNationIdsForRelationship(relation, ids).length)
  const phrases = [
    ...new Set(relationships.map((relation) => relationshipCorePhrase(graph, relation, ids, options)).filter(Boolean)),
  ]
  const core = formatList(phrases)
  const subject = acknowledgementSubject(options)
  const verb = subject === 'I' || subject === 'We' ? 'acknowledge' : 'acknowledges'
  const purpose = options.purpose ?? 'venue'
  let lead = ''
  if (core) {
    const situated = onPhrase(core)
    if (purpose === 'operations') {
      const operate = subject === 'I' || subject === 'We' ? 'work' : 'operates'
      lead = `${subject} ${operate} ${situated}.`
      if (options.at) lead = `${options.at}, ${subject === 'We' ? 'we' : subject} ${operate} ${situated}.`
    } else if (purpose === 'distributed') {
      lead = `${options.at ?? 'From here'}, ${subject === 'We' ? 'some of us' : 'participants'} are ${situated}.`
    } else {
      const voice = options.perspective === 'organization' ? `On behalf of ${subject}, we` : subject
      const isIndividual = options.perspective === 'individual'
      const opening =
        mode === 'event'
          ? `${isIndividual ? 'am' : 'are'} grateful to ${isIndividual ? 'be' : 'gather'}`
          : mode === 'formal'
            ? `respectfully acknowledge that ${isIndividual ? 'I am' : 'we are'}`
            : isIndividual
              ? 'am'
              : 'are'
      lead = `${voice} ${opening} ${situated}.`
    }
  }
  const continuingIds = [
    ...new Set(
      relationships
        .filter((relation) => relation.relationshipType === 'continuing_relationships')
        .flatMap((relation) => selectedNationIdsForRelationship(relation, ids)),
    ),
  ]
  const continuing = continuingIds.length
    ? `${subject} ${verb} the continuing relationships of ${formatList(continuingIds.map((id) => nationName(graph, id)))} with these lands.`
    : ''
  const recognition = relationships.filter((relation) => relation.relationshipType === 'published_recognition')
  // "The Syilx Nation, including Westbank First Nation" is said as that, once both are named.
  const included = recognition.filter((relation) => lead && relation.includedIn && ids.includes(relation.includedIn))
  const namesOf = (relations: PlaceRelationshipRecord[]) =>
    [...new Set(relations.flatMap((relation) => selectedNationIdsForRelationship(relation, ids)))].map((id) =>
      nationWithArticle(graph, id),
    )
  const inclusion = included
    .map((relation) => {
      const whole = nationWithArticle(graph, relation.includedIn!)
      return `${whole[0].toUpperCase()}${whole.slice(1)} includes ${formatList(namesOf([relation]))}.`
    })
    .join(' ')
  const recognizedNames = [
    ...new Set([
      ...namesOf(recognition.filter((relation) => !included.includes(relation))),
      ...(options.alsoRecognize ?? []).map(withArticle),
    ]),
  ]
  const plural = subject === 'I' || subject === 'We'
  const recognized = !recognizedNames.length
    ? ''
    : lead || continuing
      ? `${subject} also ${plural ? 'recognize' : 'recognizes'} ${formatList(recognizedNames)}.`
      : `${subject} ${mode === 'formal' ? 'respectfully ' : ''}${verb} and ${plural ? 'respect' : 'respects'} ${formatList(recognizedNames)}.`
  const affiliation =
    options.includePeopleGroupContext && mode !== 'short' && !options.at
      ? [
          ...new Set(
            relationships
              .filter((relation) => relation.relationshipType !== 'continuing_relationships')
              .map((relation) =>
                buildAffiliationSentence(graph, relation, selectedNationIdsForRelationship(relation, ids)),
              )
              .filter(Boolean),
          ),
        ].join(' ')
      : ''
  return [lead, inclusion, continuing, recognized, affiliation].filter(Boolean).join(' ')
}

/** A list of names alone supports respectful recognition, not a territorial assertion. */
export function buildFallbackAcknowledgement(
  mode: WordingMode,
  nationNames: string[],
  options: { perspective?: SpeakerPerspective; organizationName?: string } = {},
) {
  if (!nationNames.length) return ''
  const subject = acknowledgementSubject(options)
  const verb = subject === 'I' || subject === 'We' ? 'acknowledge and respect' : 'acknowledges and respects'
  return `${subject} ${mode === 'formal' ? 'respectfully ' : ''}${verb} ${formatList([...new Set(nationNames)])}.`
}

/** Regional recognition never implies attendance, residence, or operations across a region. */
export function buildRegionalAcknowledgement(
  mode: WordingMode,
  options: { perspective?: SpeakerPerspective; organizationName?: string; regionName?: string } = {},
) {
  const subject = acknowledgementSubject(options)
  const verb = subject === 'I' || subject === 'We' ? 'acknowledge' : 'acknowledges'
  return `${subject} ${mode === 'formal' ? 'respectfully ' : ''}${verb} the traditional territories of First Nations across ${options.regionName?.trim() || 'British Columbia'}.`
}

export type AcknowledgementLocation = {
  label: string
  match: MatchedRelationshipPlace | null
  selectedIds: string[]
  /** What the selected Nations are called, for those no graph record names. */
  names?: Record<string, string>
}

/**
 * The place a claim is about: what the matched record speaks for, never a wider area. A city's own
 * statement speaks for the city; anything else keeps the address or the site's name.
 */
export function placePhrase({ label, match }: Pick<AcknowledgementLocation, 'label' | 'match'>) {
  if (!match || match.place.type === 'boundary_reference_area') return `At ${label}`
  const { name, type } = match.place
  if (type === 'municipality') return `In ${withPlaceArticle(name.replace(/^(?:City|Town|Village) of /, ''))}`
  return `${type === 'regional_district' ? 'In' : 'At'} ${withPlaceArticle(name)}`
}

/** "the Peace River Regional District" and "the City of Kelowna", but "Metro Vancouver". */
export function withPlaceArticle(name: string) {
  return /^(?:City|Town|Village|District|Township|Resort|Regional|University)\b|\b(?:District|Municipality)$/i.test(
    name,
  )
    ? `the ${name}`
    : name
}

/** Splits a selection into what the matched record documents and what it does not. */
function splitSelection({ match, selectedIds }: AcknowledgementLocation, purpose: AcknowledgementPurpose) {
  const usable =
    !match || (match.place.type === 'operations_area' && purpose !== 'operations') ? [] : usableRelationships(match)
  const known = new Set(usable.flatMap((relation) => relation.nationIds))
  return { documented: selectedIds.filter((id) => known.has(id)), other: selectedIds.filter((id) => !known.has(id)) }
}

/**
 * Keep each location's facts together; callers explicitly choose a venue or a multi-location purpose.
 * A selected Nation without a documented relationship is recognized by name, and nothing more is said of it.
 */
export function buildLocatedAcknowledgement(
  mode: WordingMode,
  graph: RelationshipGraph,
  locations: AcknowledgementLocation[],
  options: WordingOptions = defaultWordingOptions,
) {
  const purpose = options.purpose ?? 'venue'
  if (!locations.length || (purpose === 'venue' && locations.length !== 1)) return ''
  const several = locations.length > 1
  const sentences = locations.map((location) => {
    const { documented, other } = splitSelection(location, purpose)
    const names = other.map((id) => location.names?.[id] ?? nationName(graph, id))
    const at = several || purpose === 'distributed' ? placePhrase(location) : undefined
    const text = documented.length
      ? buildRelationshipAcknowledgement(mode, graph, location.match!, documented, {
          ...options,
          at,
          alsoRecognize: names,
        })
      : ''
    if (text) return text
    if (!names.length) return ''
    const all = [...documented.map((id) => nationName(graph, id)), ...names].map(withArticle)
    const sentence = buildFallbackAcknowledgement(mode, all, options)
    return at ? `${at}, ${sentence.replace(/^We /, 'we ')}` : sentence
  })
  if (!sentences.every(Boolean)) return ''
  const intro = purpose === 'distributed' && several ? 'We are joining from different places. ' : ''
  return intro + sentences.join(' ')
}

/** Whether every selected Nation has a documented relationship behind the generated wording. */
export function selectionIsDocumented(location: AcknowledgementLocation, purpose: AcknowledgementPurpose = 'venue') {
  return splitSelection(location, purpose).other.length === 0
}

export function normalizeMatchText(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

const streetTypes: Record<string, string> = {
  ave: 'avenue',
  blvd: 'boulevard',
  cres: 'crescent',
  dr: 'drive',
  hwy: 'highway',
  ln: 'lane',
  rd: 'road',
  st: 'street',
}

function normalizeCivicAddress(value: string) {
  const [street, ...locality] = value.split(',')
  const civic = normalizeMatchText(street)
  // The geocoder abbreviates street types. Match the suffix on a civic street
  // line, leaving street and place names such as St. John intact.
  const expanded = /^\d/.test(civic)
    ? civic.replace(
        /\s(ave|blvd|cres|dr|hwy|ln|rd|st)(?=(?: [nsew]| [ns][ew])?$)/,
        (_, type: string) => ` ${streetTypes[type]}`,
      )
    : civic
  return [expanded, ...locality.map(normalizeMatchText)].join(' ')
}

export function relationshipPlaceScore(place: PlaceRecord, result: GeocodeLike, _addressInput: string) {
  const region = place.matchRegion
  if (
    !region ||
    !Number.isFinite(result.latitude) ||
    !Number.isFinite(result.longitude) ||
    haversineKm(region.latitude, region.longitude, result.latitude, result.longitude) > region.radiusKm
  )
    return 0
  // Do not concatenate strings: that can manufacture a match across their join.
  // Whole normalized tokens prevent 1499 George Street matching 499 George Street.
  const fullAddress = ` ${normalizeMatchText(result.fullAddress)} `
  const civicAddress = ` ${normalizeCivicAddress(result.fullAddress)} `
  const contains = (alias: string) => {
    const normalized = normalizeMatchText(alias)
    return normalized && fullAddress.includes(` ${normalized} `)
  }
  const addressScore = (place.addressAliases ?? []).reduce((score, alias) => {
    const normalized = normalizeCivicAddress(alias)
    return normalized && (contains(alias) || civicAddress.includes(` ${normalized} `))
      ? Math.max(score, normalized.length + (place.type === 'municipality' ? 0 : 1000))
      : score
  }, 0)
  return (
    addressScore ||
    [place.name, ...(place.locationNames ?? [])].reduce(
      (score, alias) => (contains(alias) ? Math.max(score, normalizeMatchText(alias).length) : score),
      0,
    )
  )
}

export function placeMatchType(place: PlaceRecord): MatchType {
  return place.type === 'boundary_reference_area'
    ? 'boundary'
    : place.type === 'municipality'
      ? 'municipality'
      : 'place'
}

export function matchRelationshipPlace(
  graph: RelationshipGraph,
  result: GeocodeLike,
  addressInput: string,
  enabledMatchTypes: Record<MatchType, boolean>,
): MatchedRelationshipPlace | null {
  const ranked = graph.places
    .filter((place) => enabledMatchTypes[placeMatchType(place)])
    .map((place) => ({ place, score: relationshipPlaceScore(place, result, addressInput) }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)

  const place = ranked[0]?.place
  if (!place || (ranked[1] && ranked[0].score === ranked[1].score)) return null

  const relationships = graph.placeRelationships.filter((relationship) => relationship.placeId === place.id)
  return relationships.length > 0 ? { place, relationships } : null
}

export async function relationshipReferencesPoint(
  graph: RelationshipGraph,
  relationship: PlaceRelationshipRecord,
  lat: number,
  lng: number,
  resolveGeometryUrl: GeometryUrlResolver,
  loadGeoJsonLayer: GeoJsonLoader,
) {
  const pt = point([lng, lat])
  const referenceAreas =
    relationship.referenceAreaIds
      ?.map((areaId) => graph.referenceAreas?.find((area) => area.id === areaId))
      .filter((area): area is ReferenceAreaRecord => Boolean(area?.geometrySource)) ?? []

  for (const area of referenceAreas) {
    const source = area.geometrySource
    if (!source) continue
    const url = resolveGeometryUrl(source)
    if (!url) continue
    const collection = await loadGeoJsonLayer(url)
    for (const feature of collection.features) {
      const properties = (feature.properties ?? {}) as FeatureProperties
      if (String(properties[source.property] ?? '') !== source.value) continue
      const geometry = feature.geometry
      if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) continue
      if (booleanPointInPolygon(pt, geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon)) return true
    }
  }

  return false
}

export async function matchBoundaryRelationshipPlace(
  graph: RelationshipGraph,
  result: GeocodeLike,
  resolveGeometryUrl: GeometryUrlResolver,
  loadGeoJsonLayer: GeoJsonLoader,
): Promise<MatchedRelationshipPlace | null> {
  const matches: MatchedRelationshipPlace[] = []
  for (const relationship of graph.placeRelationships) {
    if (!relationship.referenceAreaIds?.length) continue
    const place = graph.places.find((place) => place.id === relationship.placeId)
    // A boundary hit only proves the point sits inside a territory polygon — not
    // that it is at a specific campus. Resolve those to the generic territory
    // context places only, never to an institution/campus-specific place; that
    // way a point near (but not at) UBC reads as Musqueam territory, not "at UBC".
    if (!place || place.type !== 'boundary_reference_area') continue
    if (
      !(await relationshipReferencesPoint(
        graph,
        relationship,
        result.latitude,
        result.longitude,
        resolveGeometryUrl,
        loadGeoJsonLayer,
      ))
    )
      continue
    matches.push({ place, relationships: [relationship] })
  }
  if (!matches.length) return null
  return { place: matches[0].place, relationships: matches.flatMap((match) => match.relationships) }
}

export function uniqueMatches(matches: SourceMatch[]) {
  const seen = new Set<string>()
  return matches.filter((match) => {
    const key = `${match.source}:${normalizeName(match.name)}:${match.label}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function relationshipMatches(graph: RelationshipGraph, match: MatchedRelationshipPlace): SourceMatch[] {
  return uniqueMatches(
    match.relationships.flatMap((relationship) =>
      relationship.nationIds.map((nationId) => ({
        source: 'verified' as SourceKey,
        name: nationName(graph, nationId),
        label: `${match.place.name}: ${relationship.relationshipType.replace(/_/g, ' ')}`,
        detail: [
          ...relationship.sourceRefs.map((sourceRef) => sourceTitle(graph, sourceRef)),
          ...(relationship.referenceAreaIds ?? []).map((areaId) => referenceAreaLabel(graph, areaId)),
        ].join(' / '),
        verificationStatus: relationship.verificationStatus,
        ...(relationship.relationshipType === 'published_recognition' ? { recognitionOnly: true } : {}),
      })),
    ),
  )
}

export { haversineKm }

export type MultiPointInput = { latitude: number; longitude: number; nationNames: string[] }

export type MultiPointSummary = {
  /** Deduped union of Nation names across all points, in first-seen order. */
  nationNames: string[]
  pointCount: number
  distinctNationCount: number
  /** Largest pairwise distance between points, in km. */
  maxSpreadKm: number
  /** True when the footprint is wide/many-Nationed enough to prefer a regional statement. */
  suggestRegional: boolean
}

export type MultiPointAcknowledgementOptions = {
  perspective?: SpeakerPerspective
  organizationName?: string
  regionName?: string
  nationNames?: string[]
  forceRegional?: boolean
  forceSpecific?: boolean
}

/**
 * Fold a set of mapped points (each already resolved to its Nation names) into a
 * single relationship: the union of Nations, how spread out they are, and whether
 * that footprint is broad enough to recommend the region-wide template.
 */
export function summarizeMultiPoint(
  points: MultiPointInput[],
  opts: { maxNations?: number; maxSpreadKm?: number } = {},
): MultiPointSummary {
  const maxNations = opts.maxNations ?? 4
  const maxSpreadKm = opts.maxSpreadKm ?? 300

  const seen = new Set<string>()
  const nationNames: string[] = []
  for (const point of points) {
    for (const raw of point.nationNames) {
      const name = raw.trim()
      if (name && !seen.has(name)) {
        seen.add(name)
        nationNames.push(name)
      }
    }
  }

  let spread = 0
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      spread = Math.max(
        spread,
        haversineKm(points[i].latitude, points[i].longitude, points[j].latitude, points[j].longitude),
      )
    }
  }

  return {
    nationNames,
    pointCount: points.length,
    distinctNationCount: nationNames.length,
    maxSpreadKm: spread,
    suggestRegional: nationNames.length > maxNations || spread > maxSpreadKm,
  }
}

export function buildMultiPointAcknowledgement(
  mode: WordingMode,
  summary: MultiPointSummary,
  options: MultiPointAcknowledgementOptions = {},
) {
  const { nationNames = summary.nationNames, forceRegional, ...wordingOptions } = options
  if (forceRegional) {
    return buildRegionalAcknowledgement(mode, wordingOptions)
  }
  return buildFallbackAcknowledgement(mode, nationNames, wordingOptions)
}

function nameMatches(a: string, b: string) {
  if (!a || !b) return false
  if (a === b) return true
  if (a.includes(b) && b.length >= 4) return true
  if (b.includes(a) && a.length >= 4) return true
  return false
}

export type NationSetComparison = {
  /** Expected Nations our resolution did surface. */
  matched: string[]
  /** Expected Nations our resolution missed. */
  missed: string[]
  /** Nations our resolution surfaced that the org does not name (noise / over-resolution). */
  extra: string[]
}

/**
 * Compare what an organization names (`expected`) against what our engine
 * resolved (`actual`), using normalized fuzzy matching so e.g. "Musqueam"
 * lines up with "xʷməθkʷəy̓əm (Musqueam)".
 */
export function compareNationSets(expected: string[], actual: string[]): NationSetComparison {
  const normActual = actual.map((value) => bareNameKey(value))
  const normExpected = expected.map((value) => bareNameKey(value))

  const matched: string[] = []
  const missed: string[] = []
  expected.forEach((name, index) => {
    ;(normActual.some((value) => nameMatches(value, normExpected[index])) ? matched : missed).push(name)
  })
  const extra = actual.filter((_, index) => !normExpected.some((value) => nameMatches(value, normActual[index])))
  return { matched, missed, extra }
}
