import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { matchRelationshipPlace, relationshipCorePhrase, type RelationshipGraph } from '@/lib/acknowledgement/engine'
import { findLocalGovernment, readStatement } from '@/lib/acknowledgement/publishedStatements'
import {
  areaLabel,
  connectOrganizations,
  hasStatement,
  statementPlace,
  statementsAt,
  type LocalAreas,
} from './localGovernments'
import { organizations, type OrgRecord } from './organizations'
import { createNationResolver } from './organizations/nations'

const read = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../public/data/${path}`, import.meta.url), 'utf8'))
const graph = read('acknowledgement/relationship-graph.json') as RelationshipGraph
const areas: LocalAreas = {
  municipalities: read('boundaries/BC/municipalities.geojson'),
  regionalDistricts: read('boundaries/BC/regional_districts.geojson'),
}
const connected = connectOrganizations(graph)
const municipalities = organizations.filter((org) => org.sector === 'municipality')
const districts = organizations.filter((org) => org.sector === 'regional-district')
const byId = new Map(organizations.map((org) => [org.id, org]))
const areaNames = (areas: GeoJSON.FeatureCollection) => [
  ...new Set(areas.features.map((item) => String(item.properties!.ADMIN_AREA_NAME))),
]
const relationshipsOf = (id: string) =>
  connected.graph.placeRelationships.filter((item) => item.placeId === `statement:${id}`)
const phrase = (id: string) =>
  relationshipsOf(id)
    .map((item) => relationshipCorePhrase(connected.graph, item))
    .filter(Boolean)
    .join('; ')

describe('local government records', () => {
  it.each([
    ['municipality', municipalities, areaNames(areas.municipalities)],
    ['regional district', districts, areaNames(areas.regionalDistricts)],
  ] as Array<[string, OrgRecord[], string[]]>)('has one record for every %s boundary', (_kind, orgs, names) => {
    const found = names.map((name) => [name, findLocalGovernment(name, orgs, (org) => org.name)?.id] as const)
    // The Stikine Region has no local government; Okanagan Falls is newer than the boundary file.
    const missing = found.filter(([, id]) => !id).map(([name]) => name)
    expect(missing.filter((name) => name !== 'Stikine Region (Unincorporated)')).toEqual([])
    expect(new Set(found.map(([, id]) => id)).size).toBe(names.length)
    const used = new Set(found.map(([, id]) => id))
    expect(orgs.map(({ id }) => id).filter((id) => !used.has(id) && id !== 'district-of-okanagan-falls')).toEqual([])
  })

  it('resolves every name to a Nation or people on file, never to a treaty', () => {
    const resolve = createNationResolver(graph)
    const names = [...municipalities, ...districts].flatMap((org) =>
      org.acknowledges.map((name) => ({ org: org.id, name, status: resolve(name).status })),
    )
    expect(names.filter(({ status }) => status === 'unlisted')).toEqual([])
    expect(names.filter(({ name }) => /treaty/i.test(name))).toEqual([])
  })

  it('names only what the quoted statement names, and holders only from those', () => {
    for (const org of [...municipalities, ...districts]) {
      for (const name of org.territoryOf ?? []) expect(org.acknowledges, org.id).toContain(name)
      if (org.territoryExcerpt) expect(org.statement, org.id).toContain(org.territoryExcerpt)
      for (const { names, excerpt } of org.alsoTerritoryOf ?? []) {
        expect(org.statement, org.id).toContain(excerpt)
        expect(readStatement(excerpt).landTerm, org.id).not.toBeNull()
        for (const name of names) {
          expect(org.acknowledges, org.id).toContain(name)
          expect(org.territoryOf, org.id).not.toContain(name)
        }
      }
      if (org.statementKind === 'not_found') expect(org.acknowledges, org.id).toEqual([])
    }
  })
})

describe('connectOrganizations', () => {
  it('repeats a statement’s own claim and no more', () => {
    expect(phrase('city-of-kelowna')).toBe('the traditional, ancestral, unceded territory of the Syilx Okanagan Nation')
    expect(phrase('village-of-harrison-hot-springs')).toBe('the traditional territory of Sts’ailes')
    // Names Treaty 8 and no Nation, so nothing can be said about whose land it is.
    expect(phrase('district-of-chetwynd')).toBe('')
    expect(phrase('city-of-new-westminster')).toBe('')
  })

  it.each([
    // The Stó:lō territory is "unceded, ancestral, and shared"; these Nations' are "traditional".
    [
      'city-of-mission',
      /^the ancestral, shared, unceded territory of the Stó:lō; the traditional territories of the Leq.*Katzie/,
    ],
    // "Tk̓emlúps te Secwépemc territory, within the unceded ancestral lands of the Secwépemc Nation".
    ['city-of-kamloops', /^the territory of Tk.*; the ancestral, unceded lands of the Secwépemc$/],
    // "The traditional keepers of this land" describes the keepers.
    ['town-of-ladysmith', /^the territory of the Stz/],
    ['village-of-hazelton', /^the unceded territory of the Gitxsan/],
    ['village-of-sayward', /^the unceded territory of the K/],
    ['village-of-belcarra', /^the unceded territory of the Coast Salish Peoples; the territory of səl/],
    ['city-of-williams-lake', /^the traditional territory of the Secwépemc; the ancestral lands of T/],
    [
      'city-of-white-rock',
      /^the traditional, unceded territories of the Semiahmoo.*; the territory of the Coast Salish/,
    ],
    ['city-of-salmon-arm', /^the traditional territories of .*; the traditional territory of the Secwépemc$/],
    // Lhtako Dene's are "ancestral"; what all three have is "a shared territory".
    ['district-of-wells', /^the shared territory of the Lhtako/],
    // The "Clan of the Witsuwit'en", not the clan and the whole people.
    ['village-of-telkwa', /^the traditional territory of the Gidimt’en Clan$/],
    // "Ancestral" describes the land the speakers live on.
    ['district-of-central-saanich', /^the traditional territories of the Tsartlip/],
    // "Unceded land" these peoples "call home": no one's territory is named.
    ['village-of-kaslo', /^$/],
  ])('describes each Nation’s land only as %s does', (id, expected) => {
    expect(phrase(id)).toMatch(expected)
  })

  it('makes no territorial claim from a whole district, a plan, a draft or minutes', () => {
    for (const org of [...municipalities, ...districts])
      if (org.statementBasis || org.sector === 'regional-district') expect(phrase(org.id), org.id).toBe('')
  })

  it('recognizes Métis people without placing them on the territory', () => {
    const [land, recognition] = relationshipsOf('town-of-golden')
    expect(land.nationIds.join()).not.toMatch(/tis/)
    expect(recognition.relationshipType).toBe('published_recognition')
    expect(recognition.nationIds.join()).toMatch(/tis/)
  })

  it('never lets a plan, a draft, minutes or a whole district select a Nation', () => {
    for (const org of [...municipalities, ...districts]) {
      if (!org.statementBasis && org.sector === 'municipality') continue
      for (const relation of relationshipsOf(org.id)) {
        expect(relation.verificationStatus, org.id).toBe('verified_institutional_context')
      }
    }
  })

  it('claims nothing about land from a statement that does not', () => {
    for (const org of [...municipalities, ...districts].filter(hasStatement)) {
      const readings = [
        org.territoryExcerpt ?? org.statement!,
        ...(org.alsoTerritoryOf ?? []).map(({ excerpt }) => excerpt),
      ].map(readStatement)
      for (const relation of relationshipsOf(org.id)) {
        if (!relation.landTerm) continue
        const unceded = relation.territoryStatus === 'unceded'
        expect(
          readings.some((reading) => reading.landTerm === relation.landTerm && reading.unceded === unceded),
          org.id,
        ).toBe(true)
      }
    }
  })

  it('leaves the curated places matching as before', () => {
    const unbc = { fullAddress: '3333 University Way, Prince George, BC', latitude: 53.8925, longitude: -122.8145 }
    expect(
      matchRelationshipPlace(connected.graph, unbc, '', { place: true, municipality: true, boundary: true })?.place.id,
    ).toBe('unbc-prince-george-campuses')
  })
})

describe('statementsAt', () => {
  const at = (latitude: number, longitude: number) => statementsAt({ latitude, longitude }, areas, connected)

  it('puts the municipality first, then its district, then organizations nearby', () => {
    const { statements } = at(49.886, -119.4947)
    expect(statements.slice(0, 2).map((item) => item.scope)).toEqual(['municipality', 'regional-district'])
    expect(statements[0].orgId).toBe('city-of-kelowna')
    const nearby = statements.filter((item) => item.scope === 'nearby').map((item) => item.distanceKm!)
    expect(nearby).toEqual([...nearby].sort((a, b) => a - b))
    expect(Math.max(...nearby)).toBeLessThanOrEqual(10)
  })

  it('tells the two Langleys and the two North Vancouvers apart', () => {
    expect(at(49.104, -122.66).statements[0].orgId).toBe('city-of-langley')
    expect(at(49.15, -122.58).statements[0].orgId).toBe('township-of-langley')
    expect(at(49.32, -123.072).statements[0].orgId).toBe('city-of-north-vancouver')
    expect(at(49.345, -123.04).statements[0].orgId).toBe('district-of-north-vancouver')
  })

  it('finds only the regional district for a rural point', () => {
    const { statements, municipality } = at(54.6, -124.6)
    expect(municipality).toBeNull()
    expect(statements[0].scope).toBe('regional-district')
    expect(byId.get(statements[0].orgId)?.sector).toBe('regional-district')
    expect(statementPlace(connected.graph, statements, 'municipality')).toBeNull()
  })

  it('names a municipality the way people do', () => {
    const { municipality } = at(49.4928, -117.2948)
    expect(areaLabel(String(municipality?.properties?.ADMIN_AREA_NAME))).toBe('City of Nelson')
    expect(areaLabel('Corporation of the Village of Tofino')).toBe('Village of Tofino')
    expect(areaLabel('Bowen Island Municipality')).toBe('Bowen Island Municipality')
  })

  it('has nothing to say outside British Columbia', () => {
    expect(at(51.05, -114.07)).toEqual({ municipality: null, regionalDistrict: null, statements: [] })
  })
})
