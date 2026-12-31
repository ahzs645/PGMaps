/**
 * The phone's half of the field review loop, held to the road designer's own code at both ends:
 * a pack written by the designer's `fieldPackKml` is read by the app, observations are recorded,
 * and the app's export is read back by the designer's `parseKml`, `readSpatialFile` and
 * `readObservations` with the right ids, places, notes and checks.
 */
import { describe, expect, it } from 'vitest'
import { offsetCoordinate } from '@/pages/dev-forestry-roads/engine'
import {
  crossingCheckDrafts,
  fieldPackKml,
  issueRoad,
  readObservation,
  readObservations,
  type FieldIssue,
  type FieldReviewState,
} from '@/pages/dev-forestry-roads/fieldReview'
import { parseKml, readSpatialFile } from '@/pages/dev-forestry-roads/surveyInterchange'
import type { Alignment, Coordinate } from '@/pages/dev-forestry-roads/types'
import { readFieldPack } from '../src/pack/readPack'
import { describeStation, makeObservation, previewObservation, type PhoneObservation } from '../src/observations/model'
import { observationsKml } from '../src/observations/exportKml'
import { observationsKmz } from '../src/observations/kmz'
import {
  EMPTY_STATE,
  parseAppState,
  readPacks,
  serializeAppState,
  withObservation,
  withPack,
  withoutPack,
} from '../src/storage/state'

const origin: Coordinate = [-122.8, 53.9]
const north = (m: number, from = origin) => offsetCoordinate(from, 0, m)
const east = (m: number, from = origin) => offsetCoordinate(from, 90, m)

function road(points: Coordinate[], id = 'r'): Alignment {
  return {
    id,
    name: `Road ${id}`,
    color: '#16817a',
    points: points.map((coordinate, i) => ({ id: `${id}${i}`, coordinate, radiusM: 0 })),
    vertical: [{ id: 's', chainage: 0, elevation: 800, curveLength: 0 }],
    // Issuing reads only the plan geometry; the section template is not used (and terrain.ts, which
    // holds the designer's default, is a web module that reaches the map and network code).
    template: {} as Alignment['template'],
    overrides: [],
  }
}
const station = (s: number) => `${Math.floor(s / 1000)}+${String(Math.round(s % 1000)).padStart(3, '0')}`

function designerIssue(label = 'FR-01', prefix = 'a'): FieldIssue {
  let n = 0
  return issueRoad({
    alignment: road([origin, north(400), east(150, north(400))]),
    label,
    revision: 'B',
    issuedOn: '2026-12-01',
    terrain: { name: 'LiDAR 1 m', verticalReference: 'CGVD2013' },
    checks: [
      ...crossingCheckDrafts([
        { id: 'x1', chainage: 120, name: 'Mapped stream A' },
        { id: 'x2', chainage: 300, name: 'Mapped stream B' },
      ]),
      { kind: 'landing', chainage: 520 },
      { kind: 'rock', chainage: 200, endChainage: 260 },
    ],
    station,
    id: () => `${prefix}-${++n}`,
  })
}

let seq = 0
const phoneId = () => `phone-${++seq}`
const at = (minute: number) => new Date(Date.UTC(2026, 11, 8, 17, minute, 30))

describe('reading the designer’s field pack on the phone', () => {
  it('rebuilds the issue, its checks exactly as issued and its line', () => {
    const issue = designerIssue()
    const pack = readFieldPack(fieldPackKml(issue))
    expect(pack.issue.id).toBe(issue.id)
    expect(pack.issue.label).toBe('FR-01')
    expect(pack.issue.roadName).toBe('Road r')
    expect(pack.issue.revision).toBe('B')
    expect(pack.issue.issuedOn).toBe('2026-12-01')
    expect(pack.issue.centreline).toEqual(issue.centreline)
    expect(pack.issue.checks.map((c) => [c.id, c.label, c.kind, c.chainage, c.endChainage, c.station])).toEqual(
      issue.checks.map((c) => [c.id, c.label, c.kind, c.chainage, c.endChainage, c.station]),
    )
    expect(pack.issue.checks[0].question).toBe(issue.checks[0].question)
    expect(pack.issue.ticks.map((t) => t.label)).toEqual(issue.ticks.map((t) => t.label))
  })

  it('pins its measured chainages to the printed ticks, within a metre of the designer’s', () => {
    const issue = designerIssue()
    const pack = readFieldPack(fieldPackKml(issue))
    const worst = Math.max(...pack.issue.chainages.map((c, i) => Math.abs(c - issue.chainages[i])))
    expect(worst).toBeLessThan(1)
  })

  it('refuses a KML that is not a pack, naming what is missing', () => {
    const plain =
      '<?xml version="1.0"?><kml><Document><Placemark><name>x</name><Point><coordinates>-122,54</coordinates></Point></Placemark></Document></kml>'
    expect(() => readFieldPack(plain)).toThrow(/no issued centreline/)
  })
})

describe('recording on the phone and importing in the road designer', () => {
  function recorded() {
    const issue = designerIssue()
    let state = withPack(EMPTY_STATE, 'FR-01.kml', fieldPackKml(issue), at(0)).state
    const packs = readPacks(state).packs.map((p) => p.issue)
    const c01 = packs[0].checks.find((c) => c.label === 'C-01')!
    const l01 = packs[0].checks.find((c) => c.label === 'L-01')!
    const observations: PhoneObservation[] = [
      makeObservation(
        {
          issueId: issue.id,
          checkId: c01.id,
          note: '  Channel 1.2 m wide, 0.3 m deep, gravel.  ',
          coordinate: east(4, north(121)),
          source: 'gps',
          accuracyM: 4.27,
        },
        phoneId(),
        at(1),
      ),
      makeObservation(
        {
          issueId: issue.id,
          checkId: l01.id,
          note: 'Flat bench, good drainage.',
          coordinate: east(148, north(400)),
          source: 'map',
        },
        phoneId(),
        at(2),
      ),
      // A free note: answers no check, but still belongs to the issue.
      makeObservation(
        {
          issueId: issue.id,
          checkId: null,
          note: 'Old skid trail crosses here & <cuts> the slope',
          coordinate: east(-6, north(330)),
          source: 'gps',
          accuracyM: 8,
          photo: 'p1.jpg',
        },
        phoneId(),
        at(3),
      ),
    ]
    for (const o of observations) state = withObservation(state, o)
    return { issue, state, packs, observations }
  }

  it('previews on the phone the join the designer will make', () => {
    const { packs, observations } = recorded()
    const previews = observations.map((o) => previewObservation(packs, o))
    expect(previews.map((p) => p.joins?.label ?? null)).toEqual(['C-01', 'L-01', null])
    expect(previews.every((p) => !p.choiceLost)).toBe(true)
    expect(previews[0].stations[0].chainage).toBeCloseTo(121, 0)
    expect(describeStation(packs[0], previews[0].stations[0])).toBe(
      'about 121 m along FR-01 (between 0+100 and 0+200), 4 m right',
    )
  })

  it('exports a KML the designer reads back with each observation’s id, place, note and check', () => {
    const { issue, state, packs, observations } = recorded()
    const kml = observationsKml({ observations: state.observations, issues: packs, exportedAt: at(5).toISOString() })
    const designer: FieldReviewState = { issues: [issue], observations: [] }
    const read = readObservations(designer, parseKml(kml), 'field-observations-FR-01.kml')
    expect(read.duplicates).toBe(0)
    expect(read.skipped).toBe(0)
    expect(read.added).toHaveLength(3)
    const byPhone = new Map(read.added.map((o) => [o.attributes.obs_id, o]))
    for (const o of observations) {
      const back = byPhone.get(o.id)!
      expect(back, o.id).toBeDefined()
      expect(back.coordinate).toEqual(o.coordinate)
      expect(back.note).toBe(o.note)
      expect(back.recordedAt).toBe(o.recordedAt)
      expect(back.issueId).toBe(issue.id)
      expect(back.status).toBe('pending')
    }
    const [c, l, free] = observations.map((o) => byPhone.get(o.id)!)
    expect([c.checkId, c.match]).toEqual([issue.checks.find((k) => k.label === 'C-01')!.id, 'file'])
    expect([l.checkId, l.match]).toEqual([issue.checks.find((k) => k.label === 'L-01')!.id, 'file'])
    expect([free.checkId, free.match]).toEqual([null, null])
    expect(free.note).toBe('Old skid trail crosses here & <cuts> the slope')
    expect(free.attributes).toMatchObject({
      position: 'GPS',
      accuracy_m: '8',
      photo: 'photos/p1.jpg',
      issue_label: 'FR-01',
    })
    expect(c.attributes.accuracy_m).toBe('4.3')
    expect(l.attributes.position).toBe('Placed on map')
    // The designer's station reading lands where the crew stood.
    const reading = readObservation({ ...designer, observations: read.added }, c, null)
    expect(reading.issued[0].chainage).toBeCloseTo(121, 0)
    expect(reading.issued[0].offset).toBeCloseTo(4, 0)
  })

  it('uses valid XML IDs for every UUID prefix and recognizes returns saved before the change', () => {
    const { issue, packs, observations } = recorded()
    const all = Array.from('0123456789abcdef', (first) => ({
      ...observations[0],
      id: first + '0123456-1234-4123-8123-abcdef123456',
    }))
    const xml = observationsKml({ observations: all, issues: packs, exportedAt: at(5).toISOString() })
    const current = parseKml(xml)
    expect(current.features).toHaveLength(16)
    current.features.forEach(({ properties }, index) => {
      expect(properties?.kmlId).toMatch(/^[a-zA-Z_][a-zA-Z0-9_.-]*$/)
      expect(properties?.obs_id).toBe(all[index].id)
    })
    const legacy = parseKml(xml.replaceAll('Placemark id="obs-', 'Placemark id="'))
    const old = readObservations(undefined, legacy, 'old.kml')
    expect(old.added).toHaveLength(16)
    expect(readObservations({ issues: [issue], observations: old.added }, current, 'new.kml')).toMatchObject({
      added: [],
      duplicates: 16,
    })
  })

  it('adds nothing when the designer imports the same export twice, or a second export of the same observations', () => {
    const { issue, state, packs } = recorded()
    const kml = observationsKml({ observations: state.observations, issues: packs, exportedAt: at(5).toISOString() })
    const first = readObservations({ issues: [issue], observations: [] }, parseKml(kml), 'a.kml')
    const held: FieldReviewState = { issues: [issue], observations: first.added }
    const again = readObservations(held, parseKml(kml), 'a.kml')
    expect([again.added.length, again.duplicates]).toEqual([0, 3])
    // A later export, after the app restarted, writes the same observations the same way.
    const restarted = parseAppState(serializeAppState(state))
    const later = observationsKml({
      observations: restarted.observations,
      issues: readPacks(restarted).packs.map((p) => p.issue),
      exportedAt: at(40).toISOString(),
    })
    const third = readObservations(held, parseKml(later), 'b.kml')
    expect([third.added.length, third.duplicates]).toEqual([0, 3])
  })

  it('shows the crew when a free note will join a check its text names, as the designer then does', () => {
    const { issue, packs } = recorded()
    const note = makeObservation(
      {
        issueId: issue.id,
        checkId: null,
        note: 'Second look at C-02: dry channel.',
        coordinate: north(300),
        source: 'map',
      },
      phoneId(),
      at(9),
    )
    expect(previewObservation(packs, note).joins?.label).toBe('C-02')
    const kml = observationsKml({ observations: [note], issues: packs, exportedAt: at(10).toISOString() })
    const [back] = readObservations({ issues: [issue], observations: [] }, parseKml(kml), 'n.kml').added
    expect(back.checkId).toBe(issue.checks.find((c) => c.label === 'C-02')!.id)
  })

  it('keeps a return that names another project’s issue unmatched', () => {
    const { state, packs } = recorded()
    const other = designerIssue('FR-01', 'other')
    const kml = observationsKml({ observations: state.observations, issues: packs, exportedAt: at(5).toISOString() })
    const read = readObservations({ issues: [other], observations: [] }, parseKml(kml), 'x.kml')
    expect(read.added.map((o) => [o.issueId, o.checkId])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ])
  })

  it('exports a KMZ the designer opens, reporting the photos it does not keep', async () => {
    const { issue, state, packs } = recorded()
    const kml = observationsKml({ observations: state.observations, issues: packs, exportedAt: at(5).toISOString() })
    const bytes = await observationsKmz(kml, [{ name: 'p1.jpg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) }])
    let separate = -1
    const file = Object.assign(new Blob([bytes as BlobPart]), { name: 'field-observations.kmz' })
    const collection = (await readSpatialFile(file, (n) => (separate = n))) as GeoJSON.FeatureCollection
    expect(separate).toBe(1)
    const read = readObservations({ issues: [issue], observations: [] }, collection, 'field-observations.kmz')
    expect(read.added).toHaveLength(3)
    expect(read.added.filter((o) => o.match === 'file')).toHaveLength(2)
  })
})

describe('the phone’s kept data', () => {
  it('survives a restart and reopens a re-sent pack in place', () => {
    const issue = designerIssue()
    const opened = withPack(EMPTY_STATE, 'FR-01.kml', fieldPackKml(issue), at(0)).state
    const reopened = withPack(parseAppState(serializeAppState(opened)), 'FR-01 (1).kml', fieldPackKml(issue), at(9))
    expect(reopened.replaced).toBe(true)
    expect(reopened.state.packs).toHaveLength(1)
    expect(reopened.state.activeIssueId).toBe(issue.id)
  })

  it('refuses to drop a pack while observations are recorded under it', () => {
    const issue = designerIssue()
    let state = withPack(EMPTY_STATE, 'FR-01.kml', fieldPackKml(issue), at(0)).state
    state = withObservation(
      state,
      makeObservation(
        { issueId: issue.id, checkId: null, note: '', coordinate: north(10), source: 'map' },
        'k1',
        at(1),
      ),
    )
    expect(() => withoutPack(state, issue.id)).toThrow(/1 observation was recorded/)
  })

  it('selects the pack opened last when the selected pack is removed', () => {
    const [a, b, c] = [designerIssue('FR-01', 'a'), designerIssue('FR-02', 'b'), designerIssue('FR-03', 'c')]
    let state = withPack(EMPTY_STATE, 'a.kml', fieldPackKml(a), at(0)).state
    state = withPack(state, 'b.kml', fieldPackKml(b), at(2)).state
    state = withPack(state, 'c.kml', fieldPackKml(c), at(1)).state
    expect(state.activeIssueId).toBe(c.id)
    // Removing a pack that is not selected leaves the selection alone.
    expect(withoutPack(state, a.id).activeIssueId).toBe(c.id)
    const afterC = withoutPack(state, c.id)
    expect(afterC.activeIssueId).toBe(b.id)
    const afterB = withoutPack(afterC, b.id)
    expect(afterB.activeIssueId).toBe(a.id)
    expect(withoutPack(afterB, a.id).activeIssueId).toBeNull()
  })

  it('refuses saved data it cannot read whole', () => {
    const bad = { ...EMPTY_STATE, observations: [{ id: 'x', coordinate: [999, 0] }] }
    expect(() => parseAppState(JSON.stringify(bad))).toThrow(/observation/)
  })
})
