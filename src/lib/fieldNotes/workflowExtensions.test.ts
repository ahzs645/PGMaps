import { describe, it, expect } from 'vitest'
import { buildForm, designForm, editQuestions, moveQuestion, questions, changeQuestion, conditions } from './designer'
import { answer, formError, fromRows, visibleQuestion, saveForm, readForm, toRows, type Submission } from './forms'
import { readNotes, serializeNotes, type FieldNote } from './notebook'
import { mergePlan, toField, parseMapNotes } from './roadExchange'
import { mapNotesGeoJson } from './mapNotes'
import { demoScene, readScene, terrainMesh, localRings } from './scene'
import { readRevisions, writeRevision, incomingCopies } from './revisions'
import { openMappingFile } from './interchange'
import { unpackGeometry, readPackage } from './packageReader'
const at = '2026-12-11T12:00:00.000Z'
const form = fromRows(
  'site',
  'Site',
  'a | Flooded | yesno*\nb | Depth | choice* | Deep, Shallow | a=Yes\nc | Width | number* | 0, | b=Deep',
)
const line: FieldNote = {
  id: 'stable',
  kind: 'line',
  at,
  points: [
    [0, 0],
    [1, 1],
  ],
  note: 'Existing',
  submission: { form, answers: { a: false } },
  color: '#112233',
  arrow: true,
  image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA',
  ink: [{ kind: 'pin', text: 'Here', color: '#ff0000', points: [[0.1, 0.2]] }],
}
describe('shared field workflows', () => {
  it('reveals required questions in sequence and clears a whole hidden branch', () => {
    let s: Submission = { form, answers: {} }
    expect(formError(s)).toMatch(/Flooded/)
    s = answer(s, form.fields[0], 'Yes')
    expect(formError(s)).toMatch(/Depth/)
    s = answer(s, form.fields[1], 'Deep')
    expect(visibleQuestion(s, form.fields[2])).toBe(true)
    s = answer(s, form.fields[2], '0')
    expect(formError(s)).toBeUndefined()
    s = answer(s, form.fields[0], 'No')
    expect(s.answers).toEqual({ a: false })
    expect(formError(s)).toBeUndefined()
    expect(formError({ ...s, answers: { a: false, c: 2 } })).toMatch(/hidden/)
  })
  it('edits, renames and reorders the same conditional template', () => {
    expect(readForm(saveForm(form))).toEqual(form)
    expect(fromRows('site', 'Site', toRows(form))).toEqual(form)
    const d = designForm(form),
      items = questions(d)
    expect(conditions(items, 2)).toContainEqual({ value: 'b=Deep', label: 'Depth = Deep' })
    expect(buildForm(editQuestions(d, changeQuestion(items, 0, { id: 'water' }))).fields[1].when?.field).toBe('water')
    expect(() => buildForm(editQuestions(d, moveQuestion(items, 0, 2)))).toThrow(/earlier/)
    expect(() => fromRows('a', 'A', 'x | X | yesno | | x=Yes')).toThrow()
  })
  it('updates one project note and keeps field metadata out of the map source', () => {
    const first = mergePlan([], [line])
    expect(mapNotesGeoJson(first).features[0].properties).not.toHaveProperty('field')
    const saved = parseMapNotes(JSON.parse(JSON.stringify(first)))
    expect(toField(saved)).toEqual([line])
    const returned = mergePlan(saved, [{ ...line, note: 'Revised' }])
    expect(returned).toHaveLength(1)
    expect(toField(returned)[0].note).toBe('Revised')
    expect(() => parseMapNotes([{ ...first[0], field: { image: 'file:///local' } }])).toThrow()
    expect(() => mergePlan(first, [{ ...line, note: 'x'.repeat(1001) }])).toThrow()
    expect(() =>
      openMappingFile(
        JSON.stringify({ schema: 'pgmaps-road-project-v1', terrain: { localPlane: {} }, notes: first }),
        () => '',
        at,
      ),
    ).toThrow(/Local/)
  })
  it('keeps prior snapshots and copies matching items without leaking history in an ordinary export', () => {
    const v1 = readRevisions(writeRevision([line], [], at))
    const v2 = readRevisions(writeRevision([{ ...line, note: 'Updated' }], v1, at))
    expect(v2.map((v) => v.notes[0].note)).toEqual(['Updated', 'Existing'])
    expect(incomingCopies([line], ['stable'], () => 'copy')[0].id).toBe('copy')
    expect(readNotes(serializeNotes(v2[0].notes))).toEqual(v2[0].notes)
    expect(() => readRevisions('{"pgmaps":"pgmaps-team-notes/v1","revisions":[{}]}')).toThrow()
  })
  it('projects geographic areas into the same local metres and clips unavailable terrain', () => {
    const scene = readScene(JSON.stringify({ ...demoScene(), version: 1, format: 'pgmaps-forest-scene' }))
    expect(localRings(scene, [[[0, 0.001]]])[0][0][1]).toBeCloseTo(111.195, 2)
    const mesh = terrainMesh(scene, [
      [
        [0, 0.001],
        [0.001, 0.002],
        [0, 0.002],
      ],
    ])
    expect(mesh.terrain.length).toBeGreaterThan(0)
    expect(mesh.outlines).toContain(3)
    expect(mesh.outlines).toContain(2)
    scene.terrain.heights.fill(null)
    expect(() => terrainMesh(scene, [])).toThrow()
    expect(() => readScene('{"format":"pgmaps-forest-scene","version":5}')).toThrow()
  })
  it('rejects empty, projected and multipart geometries and non-tables', async () => {
    const bytes = new Uint8Array(29),
      view = new DataView(bytes.buffer)
    bytes.set([71, 80, 0, 1, 230, 16, 0, 0, 1, 1])
    view.setFloat64(13, 3, true)
    view.setFloat64(21, 4, true)
    expect(unpackGeometry(bytes)).toEqual({ kind: 'point', points: [[3, 4]] })
    for (const [i, b] of [
      [3, 17],
      [4, 1],
      [9, 6],
    ]) {
      const copy = bytes.slice()
      copy[i] = b
      expect(() => unpackGeometry(copy)).toThrow()
    }
    await expect(
      readPackage(
        async (sql) => (sql.includes('application_id') ? [{ application_id: 0x47504b47 }] : []),
        () => '',
        at,
      ),
    ).rejects.toThrow()
  })
})
