import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { saveForm, readForm, toRows } from './forms'
import { formFromQgisQml } from './qgisForm'

const trimmed = readFileSync(new URL('./testdata/dff-form_fhap-trimmed.qml', import.meta.url), 'utf8')
const target = { id: 'fhap', title: 'Fish habitat assessment (FHAP)' }

describe('a QGIS attribute form as a PGMaps field form', () => {
  it("reads New Graph's FHAP form widget by widget", () => {
    const { form, notes } = formFromQgisQml(trimmed, target)
    expect(form).toMatchObject({ id: 'fhap', version: 1, title: 'Fish habitat assessment (FHAP)' })
    expect(form.fields.map((q) => [q.id, q.label, q.type])).toEqual([
      ['site', 'Site', 'text'],
      ['reach_number', 'Reach', 'text'],
      ['type_hab_unit', 'Type hab unit', 'choice'],
      ['cat', 'Cat', 'choice'],
      ['spawning_gravel', 'Spawning gravel', 'choice'],
      ['date', 'Survey date start', 'date'],
      ['waypoint_start', 'Waypoint start', 'number'],
      ['comments', 'Comments on barriers or any other info relevant to survey', 'text'],
    ])
    // The value map's shown names, in QGIS's order; its stored codes stay in QGIS.
    expect(form.fields[2].choices).toEqual(['Pool', 'Glide', 'Riffle', 'Cascade', 'Other'])
    // A SpinBox without limits is written with the 32-bit extremes, which are not limits.
    expect(form.fields[6]).not.toHaveProperty('min')
    expect(notes).toEqual([
      'Photo top: a photo or file field; PGMaps Field takes photos with each observation instead.',
    ])
  })

  it('makes a hard not-null field required and leaves a soft one optional', () => {
    const hard = trimmed.replace(
      /<constraint field="site"[^>]*\/>/,
      '<constraint field="site" exp_strength="0" constraints="1" notnull_strength="1" unique_strength="0"/>',
    )
    expect(formFromQgisQml(hard, target).form.fields[0].required).toBe(true)
    const soft = hard.replace('constraints="1" notnull_strength="1"', 'constraints="1" notnull_strength="2"')
    expect(formFromQgisQml(soft, target).form.fields[0].required).toBeUndefined()
  })

  it('round-trips through the form sheet and the form JSON the phone opens', () => {
    const { form } = formFromQgisQml(trimmed, target)
    expect(readForm(saveForm(form))).toEqual(form)
    expect(toRows(form).split('\n')[2]).toBe(
      'type_hab_unit | Type hab unit | choice | Pool, Glide, Riffle, Cascade, Other',
    )
  })

  it('says why a style without a form cannot be read', () => {
    expect(() => formFromQgisQml('<qgis version="3.28"><renderer-v2/></qgis>', target)).toThrow(/no attribute form/)
    expect(() => formFromQgisQml('<qgis><fieldConfiguration/></qgis>', target)).toThrow(/No field/)
  })

  // The whole FHAP form (60 fields) from a local checkout of dff-2022, too large to commit.
  const full = process.env.DFF_FORM_QML
  it.runIf(!!full && existsSync(full))('keeps the first 40 questions of a larger form and says so', () => {
    const { form, notes } = formFromQgisQml(readFileSync(full!, 'utf8'), target)
    expect(form.fields).toHaveLength(40)
    expect(notes.some((n) => /questions; PGMaps forms hold 40/.test(n))).toBe(true)
    console.log(`${form.fields.length} questions, ${notes.length} notes:\n${notes.join('\n')}`)
  })
})
