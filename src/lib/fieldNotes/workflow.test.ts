import { describe, it, expect } from 'vitest'
import { addForm, answer, formError, fromRows, readForm, saveForm, templates, toRows, type Submission } from './forms'
import { album, mark, photos, validInk } from './markup'
import { fieldLink, readFieldLink } from './links'
import { readNotes, serializeNotes, type FieldNote, photoData } from './notebook'
import { openMappingFile, gisCollection, gpx } from './interchange'
import { snapVertex, geometryError } from './geometry'
import { phoneLink, readPhoneLink } from '@/lib/mapApps/links'

const form = fromRows(
  'site',
  'Site',
  'width | Width | number* | 0,10\nstream | Stream | yesno*\nvisit | Visit | date\nkind | Type | choice | A, B',
)
const submission = { form, answers: { width: 0, stream: false, kind: 'B' } }
const camera = { lng: 1, lat: 2, z: 12 }
const at = '2026-12-11T01:00:00.000Z'
const base: FieldNote = {
  id: 'local',
  title: 'A & B',
  kind: 'point',
  at,
  category: 'Water',
  note: 'Look <here> 🌲',
  points: [[1, 2]],
  submission,
}
const image = photoData('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR42mNkAAAAAgABSK+kcQAAAABJRU5ErkJggg==')
const line: FieldNote = {
  ...base,
  id: 'line',
  kind: 'line',
  points: [
    [1, 2],
    [2, 3],
  ],
  arrow: true,
  color: '#2563eb',
}
const id = () => 'next'
describe('field workflow', () => {
  it('round-trips blank templates, retaining IDs and locking conflicting versions', () => {
    for (const f of [form, ...templates]) {
      expect(readForm(saveForm(f))).toEqual(f)
      expect(fromRows(f.id, f.title, toRows(f), f.version)).toEqual(f)
    }
    expect(addForm([form], form)).toEqual([form])
    expect(() => addForm([form], { ...form, title: 'Different' })).toThrow(/version/)
    expect(() => fromRows('bad', 'Bad', 'constructor | A | text')).toThrow()
    expect(() => fromRows('bad', 'Bad', 'a | A | text\na | B | text')).toThrow()
    expect(() => fromRows('bad', 'Bad', 'a | A | choice | Yes, Yes')).toThrow()
    expect(() => saveForm({ ...form, answers: {} } as typeof form)).toThrow()
  })
  it('accepts false and zero, rejects unsupported types, unknown answers and invalid dates', () => {
    expect(formError(submission)).toBeUndefined()
    expect(formError({ ...submission, answers: {} })).toMatch(/required/)
    expect(answer(submission, form.fields[1], 'No').answers.stream).toBe(false)
    const invalidAnswers: Submission['answers'][] = [
      { kind: 'other' },
      { visit: '2026-02-29' },
      { width: -1 },
      { width: '1' },
      { stream: 0 },
      { extra: true },
    ]
    for (const invalid of invalidAnswers)
      expect(formError({ form, answers: { ...submission.answers, ...invalid } })).toBeTruthy()
  })
  it('keeps per-photo markup and form answers, rejects invalid coordinates and oversized albums', () => {
    const ink = [
      mark('Arrow', '#2563eb', '', [
        [0, 0],
        [1, 1],
      ]),
      mark('Text', '#16a34a', 'Tree', [[0.5, 0.5]]),
    ]
    const pictures = [
      { image, ink },
      { image, caption: 'East' },
    ]
    const note = { ...base, ...album('image', pictures) }
    const [saved] = readNotes(serializeNotes([note]))
    expect(saved).toEqual(note)
    expect(photos('image', saved)).toEqual(pictures)
    expect(validInk([mark('Text', '#123456', 'Tree', [[1, 2]])])).toBe(false)
    expect(() => serializeNotes([{ ...note, morePhotos: [...pictures, ...pictures] }])).toThrow()
    expect(() => serializeNotes([{ ...note, morePhotos: [{ image: 'file:///local' }] }])).toThrow()
  })
  it('exchanges a scoped camera, styles and drawings, with fresh IDs and no photos or answers', () => {
    const url = fieldLink({ camera, notes: [{ ...base, image, caption: 'Private' }, line] })
    let i = 0
    const copy = readFieldLink(url, () => String(i++))
    expect(copy.camera).toEqual(camera)
    expect(copy.notes?.[0]).toEqual({ ...base, submission: undefined, id: '0' })
    expect(copy.notes?.[1]).toEqual({ ...line, submission: undefined, id: '1' })
    expect(readFieldLink('pgmaps-field-dev://field#' + url.split('#')[1], () => String(i++)).notes?.[0].id).toBe('2')
    expect(readFieldLink(fieldLink({ form }), id)).toEqual({ form })
    expect(readFieldLink(fieldLink({ camera, notes: [] }), id)).toEqual({ camera, notes: [] })
    expect(readPhoneLink(phoneLink({ id: 'food', camera }))).toEqual({ id: 'food', camera })
    for (const bad of [url.slice(0, -2), url.replace('https://pgmaps', 'https://untrusted'), url + '1234'])
      expect(() => readFieldLink(bad, id)).toThrow()
    expect(() => fieldLink({ camera, notes: Array(101).fill(base) })).toThrow(/file/)
  })
  it('imports only annotations from a road project and regenerates decorative arrowheads', () => {
    const project = {
      schema: 'pgmaps-road-project-v1',
      notes: [
        {
          kind: 'line',
          id: 'plan',
          color: line.color,
          text: line.note,
          createdAt: at,
          points: line.points,
          arrow: true,
        },
      ],
      terrain: { data: 'private' },
    }
    const notes = openMappingFile(JSON.stringify(project), id, at)
    expect(notes).toEqual([
      { kind: 'line', points: line.points, color: line.color, arrow: true, note: line.note, id: 'plan', at },
    ])
    expect(() =>
      openMappingFile(JSON.stringify({ ...project, notes: [{ ...project.notes[0], color: 'javascript:' }] }), id, at),
    ).toThrow()
    const simple = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [3, 4] },
          properties: { name: 'Point', image: 'file:///private' },
        },
      ],
    }
    expect(openMappingFile(JSON.stringify(simple), id, at)).toEqual([
      { kind: 'point', points: [[3, 4]], title: 'Point', id: 'next', note: '', at },
    ])
  })
  it('checks manual shapes, preserves track crossings and snaps only to near vertices', () => {
    expect(
      geometryError({
        kind: 'polygon',
        points: [
          [0, 0],
          [1, 1],
          [0, 1],
          [1, 0],
        ],
      }),
    ).toMatch(/cross/)
    expect(
      geometryError({
        kind: 'polygon',
        points: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
      }),
    ).toBeUndefined()
    expect(
      geometryError({
        kind: 'track',
        points: [
          [0, 0],
          [1, 1],
          [0, 1],
          [1, 0],
        ],
      }),
    ).toBeUndefined()
    expect(snapVertex([1, 2.00001], [base])).toEqual([1, 2])
    expect(snapVertex([1, 2.001], [base])).toEqual([1, 2.001])
  })
  it('exports typed form columns and GPX waypoint order, escaping and polygon boundaries', () => {
    const polygon: FieldNote = {
      ...base,
      kind: 'polygon',
      points: [
        [0, 0],
        [1, 0],
        [1, 1],
      ],
    }
    const xml = gpx([polygon, base])
    expect(xml.indexOf('<wpt ')).toBeLessThan(xml.indexOf('<trk>'))
    expect(xml).toContain('A &amp; B')
    expect(xml).toContain('Look &lt;here&gt; 🌲')
    expect(xml.match(/<trkpt /g)).toHaveLength(4)
    expect(gisCollection([{ ...base, image }]).features[0].properties).toMatchObject({
      q_site_v1_width: 0,
      q_site_v1_stream: false,
    })
    expect(JSON.stringify(gisCollection([{ ...base, image }]))).not.toContain('base64')
  })
})

it('reads GPX waypoints, routes and individual receiver segments with times and elevations', () => {
  let seq = 0
  const segment =
    '<trkseg><trkpt lat="1" lon="2"><ele>45.25</ele><time>' + at + '</time></trkpt><trkpt lat="3" lon="2"/></trkseg>'
  const log =
    '<gpx xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="4" lon="5"><name>Spot &amp; check</name></wpt><rte><rtept lat="1" lon="1"/><rtept lat="2" lon="2"/></rte><trk><name>Sample</name>' +
    segment +
    segment +
    '</trk></gpx>'
  const notes = openMappingFile(log, () => String(seq++), at)
  expect(notes.map((n) => n.kind)).toEqual(['point', 'line', 'track', 'track'])
  expect(notes[0].title).toBe('Spot & check')
  expect(notes[2].fixes).toEqual([{ time: at, elevationM: 45.25 }, {}])
  expect(openMappingFile(gpx([notes[2]]), id, at)[0].fixes).toEqual(notes[2].fixes)
  expect(() => openMappingFile('<!DOCTYPE gpx>' + log, id, at)).toThrow()
  expect(() => openMappingFile(log.replace('lat="4"', 'lat="400"'), id, at)).toThrow()
  expect(() => serializeNotes([{ ...notes[2], fixes: [] }])).toThrow()
})
