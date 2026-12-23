/**
 * Joins the organization records to a place. An address inside a municipality takes that
 * municipality's own published acknowledgment; elsewhere the regional district's is context. Adding a
 * local government's JSON file to `organizations/` is all it takes to connect its area.
 */
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { point } from '@turf/helpers'
import { candidateId, nationName, withPlaceArticle } from '@/lib/acknowledgement/engine'
import type {
  MatchedRelationshipPlace,
  NationRecord,
  PlaceRelationshipRecord,
  RelationshipGraph,
} from '@/lib/acknowledgement/engine'
import { findLocalGovernment, isRecognitionOnlyName, readStatement } from '@/lib/acknowledgement/publishedStatements'
import { haversineKm } from '@/lib/geo'
import { organizations as allOrganizations, type OrgRecord } from './organizations'
import { createNationResolver, nationRegistry } from './organizations/nations'
import type { SourceMatch } from './types'

/** Published statements from organizations with a site this close are shown beside a location. */
export const NEARBY_ORGANIZATION_KM = 10

export type StatementScope = 'municipality' | 'regional-district' | 'nearby'

/** One organization's published wording, as it bears on one location. */
export type LocationStatement = {
  orgId: string
  scope: StatementScope
  nationIds: string[]
  /** The site that is near, for a `nearby` organization. */
  site?: string
  distanceKm?: number
}

export type LocalAreas = {
  municipalities: GeoJSON.FeatureCollection
  regionalDistricts: GeoJSON.FeatureCollection
}

const placeId = (org: Pick<OrgRecord, 'id'>) => `statement:${org.id}`
const isLocalGovernment = (org: OrgRecord) => org.sector === 'municipality' || org.sector === 'regional-district'
const areaName = (feature: GeoJSON.Feature) => String(feature.properties?.ADMIN_AREA_NAME ?? '')
/** A boundary's name as people say it: "City of Nelson", not "The Corporation of the City of Nelson". */
export const areaLabel = (name: string) => name.replace(/^(?:the )?corporation of the /i, '')

/** An organization whose recorded wording can be quoted. */
export const hasStatement = (org: OrgRecord) =>
  Boolean(org.statement) && (org.statementKind === 'exact_statement' || org.statementKind === 'exact_excerpt')

/** An organization's exact words with who said them, for a place where nothing supports a claim of one's own. */
export function quoteStatement(org: OrgRecord) {
  const name = withPlaceArticle(org.name)
  const from = {
    plan_text: `From a plan of ${name}`,
    draft: `From a draft document of ${name}`,
    minutes: `From meeting minutes of ${name}`,
    none: `From the acknowledgment of ${name}`,
  }[org.statementBasis ?? 'none']
  return `${from}: “${org.statement}”`
}

export type ConnectedGraph = {
  graph: RelationshipGraph
  /** The Nation ids an organization's written names stand for, added to the graph where missing. */
  nationIdsFor: (names: string[]) => string[]
}

/**
 * The curated graph with every registry Nation and every local government statement in it, so all
 * sources resolve a name to one identity and a statement goes through the same matching, selection
 * and wording as a curated relationship.
 */
export function connectOrganizations(base: RelationshipGraph, orgs: OrgRecord[] = allOrganizations): ConnectedGraph {
  const graph: RelationshipGraph = {
    ...base,
    sources: [...base.sources],
    nations: base.nations.map((nation) => ({ ...nation })),
    places: [...base.places],
    placeRelationships: [...base.placeRelationships],
  }
  const byId = new Map(graph.nations.map((nation) => [nation.id, nation]))
  const add = (nation: NationRecord) => {
    if (!byId.has(nation.id)) {
      byId.set(nation.id, nation)
      graph.nations.push(nation)
    }
    return nation.id
  }
  for (const entry of nationRegistry) {
    const existing = entry.graphNationId ? byId.get(entry.graphNationId) : undefined
    if (existing) {
      existing.alternateNames = [
        ...new Set([...(existing.alternateNames ?? []), entry.canonical, ...(entry.aliases ?? [])]),
      ]
      if (entry.article) existing.article = true
    } else if (entry.kind === 'nation') {
      add({
        id: candidateId(entry.canonical),
        preferredName: entry.canonical,
        alternateNames: entry.aliases,
        ...(entry.article ? { article: true } : {}),
      })
    }
  }

  const resolve = createNationResolver(base)
  const nationIdFor = (name: string) => {
    const found = resolve(name)
    if (found.status === 'nation') {
      return found.id && byId.has(found.id)
        ? found.id
        : add({ id: candidateId(found.canonical), preferredName: found.canonical })
    }
    // A people named by a statement stays that people. It is never swapped for one of its Nations.
    const group = base.peopleGroups.find((item) => item.id === found.id)
    const entry = nationRegistry.find((item) => item.canonical === found.canonical)
    return add({
      id: `people-${found.id ?? candidateId(found.canonical)}`,
      preferredName: found.canonical,
      alternateNames: [group?.preferredName, ...(group?.alternateNames ?? []), ...(entry?.aliases ?? [])].filter(
        (value) => value !== undefined,
      ),
      article: true,
    })
  }
  const nationIdsFor = (names: string[]) => [...new Set(names.map(nationIdFor))]

  for (const org of orgs) {
    if (!isLocalGovernment(org) || !hasStatement(org) || !org.acknowledges.length) continue
    const holds = (name: string) => (org.territoryOf ? org.territoryOf.includes(name) : !isRecognitionOnlyName(name))
    const holders = nationIdsFor(org.acknowledges.filter(holds))
    const regional = org.sector === 'regional-district'
    // A district's words are about its whole area, and a plan's, draft's or minutes' were not adopted as an
    // acknowledgment: their names can be recognized, never turned into "this place is on their territory".
    const placed = !regional && !org.statementBasis
    // Each people's land in the words the statement uses for it, in the statement's order.
    const lands = !placed
      ? []
      : [
          { nationIds: holders, excerpt: org.territoryExcerpt ?? org.statement! },
          ...(org.alsoTerritoryOf ?? []).map(({ names, excerpt }) => ({ nationIds: nationIdsFor(names), excerpt })),
        ]
          .map((land) => ({ ...land, reading: readStatement(land.excerpt) }))
          .filter(({ nationIds, reading }) => nationIds.length && (reading.landTerm || reading.treatyName))
          .sort((left, right) => org.statement!.indexOf(left.excerpt) - org.statement!.indexOf(right.excerpt))
    graph.sources.push({
      id: placeId(org),
      title: `${org.name}: published acknowledgment`,
      url: org.sourceUrl,
      sourceType: 'local_government_statement',
    })
    graph.places.push({ id: placeId(org), name: org.name, type: regional ? 'regional_district' : 'municipality' })
    const relation = (
      suffix: string,
      relationshipType: PlaceRelationshipRecord['relationshipType'],
      nationIds: string[],
    ): PlaceRelationshipRecord => ({
      id: `${placeId(org)}:${suffix}`,
      placeId: placeId(org),
      relationshipType,
      nationIds,
      sourceRefs: [placeId(org)],
      // A district's statement covers thousands of square kilometres: which of its Nations hold this
      // one place is a question for the person, not a default. Nor do a plan's or a draft's words decide.
      verificationStatus: regional || org.statementBasis ? 'verified_institutional_context' : 'verified_institutional',
    })
    lands.forEach(({ nationIds, reading }, index) =>
      graph.placeRelationships.push({
        ...relation(index ? `land-${index + 1}` : 'land', 'published_statement', nationIds),
        ...(reading.landTerm ? { landTerm: reading.landTerm } : {}),
        ...(reading.unceded ? { territoryStatus: 'unceded' as const } : {}),
        ...(reading.treatyName ? { treatyName: reading.treatyName } : {}),
        territoryQualifiers: reading.qualifiers,
      }),
    )
    // "On Treaty 8 territory" says nothing of whose land it is, so those Nations are recognized as well.
    const located = new Set(lands.flatMap(({ nationIds, reading }) => (reading.landTerm ? nationIds : [])))
    const named = nationIdsFor(org.acknowledges).filter((id) => !located.has(id))
    if (named.length)
      graph.placeRelationships.push({
        ...relation('recognition', 'published_recognition', named),
        ...(org.territoryIncludes && holders.length === 1 && located.has(holders[0]) ? { includedIn: holders[0] } : {}),
      })
  }
  return { graph, nationIdsFor }
}

function areaAt(areas: GeoJSON.FeatureCollection, latitude: number, longitude: number): GeoJSON.Feature | null {
  const pt = point([longitude, latitude])
  return (
    areas.features.find(
      ({ geometry }) =>
        (geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon') &&
        booleanPointInPolygon(pt, geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon),
    ) ?? null
  )
}

export type LocalGovernmentAnswer = {
  municipality: GeoJSON.Feature | null
  regionalDistrict: GeoJSON.Feature | null
  statements: LocationStatement[]
}

/** Which published statements bear on a point, nearest scope first. */
export function statementsAt(
  { latitude, longitude }: { latitude: number; longitude: number },
  areas: LocalAreas,
  connected: ConnectedGraph,
  orgs: OrgRecord[] = allOrganizations,
): LocalGovernmentAnswer {
  const municipality = areaAt(areas.municipalities, latitude, longitude)
  const regionalDistrict = areaAt(areas.regionalDistricts, latitude, longitude)
  const statements: LocationStatement[] = []
  const governments: Array<[GeoJSON.Feature | null, 'municipality' | 'regional-district']> = [
    [municipality, 'municipality'],
    [regionalDistrict, 'regional-district'],
  ]
  for (const [area, sector] of governments) {
    if (!area) continue
    const org = findLocalGovernment(
      areaName(area),
      orgs.filter((item) => item.sector === sector),
      (item) => item.name,
    )
    if (org) statements.push({ orgId: org.id, scope: sector, nationIds: connected.nationIdsFor(org.acknowledges) })
  }

  const nearby: LocationStatement[] = []
  for (const org of orgs) {
    if (isLocalGovernment(org)) continue
    let best: LocationStatement | null = null
    for (const site of org.campuses) {
      const distanceKm = haversineKm(latitude, longitude, site.latitude, site.longitude)
      if (distanceKm > NEARBY_ORGANIZATION_KM || (best && distanceKm >= best.distanceKm!)) continue
      // An organization's combined list covers all its sites, so it stands for one only when it has one.
      const names = site.acknowledges.length
        ? site.acknowledges
        : org.campuses.length === 1 && org.framing === 'single_specific'
          ? org.acknowledges
          : []
      if (!names.length) continue
      best = {
        orgId: org.id,
        scope: 'nearby',
        nationIds: connected.nationIdsFor(names),
        site: site.name,
        distanceKm,
      }
    }
    if (best) nearby.push(best)
  }
  nearby.sort((left, right) => left.distanceKm! - right.distanceKm!)
  return { municipality, regionalDistrict, statements: [...statements, ...nearby] }
}

/** The relationship a local government's statement supplies for a location inside it. */
export function statementPlace(
  graph: RelationshipGraph,
  statements: LocationStatement[],
  scope: 'municipality' | 'regional-district',
): MatchedRelationshipPlace | null {
  const statement = statements.find((item) => item.scope === scope)
  const place = statement && graph.places.find((item) => item.id === `statement:${statement.orgId}`)
  if (!place) return null
  const relationships = graph.placeRelationships.filter((relation) => relation.placeId === place.id)
  return relationships.length ? { place, relationships } : null
}

/** Statements that were not the matched place itself, as one source match per Nation they name. */
export function publishedMatches(
  graph: RelationshipGraph,
  statements: LocationStatement[],
  match: MatchedRelationshipPlace | null,
  orgs: OrgRecord[] = allOrganizations,
): SourceMatch[] {
  const names = new Map(orgs.map((org) => [org.id, org.name]))
  const byNation = new Map<string, string[]>()
  for (const statement of statements) {
    if (match?.place.id === `statement:${statement.orgId}`) continue
    for (const id of statement.nationIds)
      byNation.set(id, [...(byNation.get(id) ?? []), names.get(statement.orgId) ?? statement.orgId])
  }
  return [...byNation].map(([id, by]) => ({
    source: 'published' as const,
    name: nationName(graph, id),
    label: 'Named in published statements',
    detail: by.length > 4 ? `${by.slice(0, 4).join(', ')} and ${by.length - 4} more` : by.join(', '),
  }))
}
