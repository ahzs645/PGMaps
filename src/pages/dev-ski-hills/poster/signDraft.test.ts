import { expect, it } from 'vitest'
import { SIGN_SIDE, type PosterPicture } from './messages'
import { openSignDraft, signDraft } from './signDraft'
import type { SignEdits } from './signEdits'

const drawing: PosterPicture = {
  w: SIGN_SIDE,
  h: SIGN_SIDE,
  bearing: 90,
  areas: {},
  runs: {},
  lifts: { bar: { xy: [6000, 8000, 6100, 4000] } },
}
const edits: SignEdits = {
  logo: null,
  marks: [
    { type: 'place', kind: 'parking', at: [400, 500], label: '' },
    {
      type: 'trail',
      kind: 'proposed',
      path: [
        [500, 400],
        [600, 550],
      ],
      label: 'A & B',
    },
    { type: 'callout', at: [800, 820], centre: [930, 955], label: 'Base', services: ['tickets', 'food'] },
  ],
}
const saved = JSON.parse(signDraft('hill', drawing, edits))
const open = (file: unknown) => openSignDraft(file, 'hill', drawing)

it('reopens the additions without saving the terrain or another copy of the hill', () => {
  expect(saved).not.toHaveProperty('lifts')
  expect(open(saved)).toEqual({ ...edits, changed: false })
  expect(openSignDraft(saved, 'hill', { ...drawing, lifts: {} }).changed).toBe(true)
  expect(() => openSignDraft(saved, 'elsewhere', drawing)).toThrow(/another ski hill/)
  expect(() => openSignDraft(saved, 'hill', { ...drawing, bearing: 0 })).toThrow(/Looking east/)
})

it('rejects invalid positions, geometry, categories, labels and active logo content', () => {
  const [place, trail, callout] = edits.marks
  for (const mark of [
    { ...place, at: [500, SIGN_SIDE - 10] },
    { ...place, kind: 'unknown' },
    { ...place, kind: 'label' },
    { ...place, label: 'Line\nbreak' },
    { ...trail, path: [[400, 500]] },
    {
      ...trail,
      path: [
        [400, 500],
        [400, 500],
      ],
    },
    { ...trail, kind: 'easy', label: '' },
    { ...callout, centre: [400, SIGN_SIDE] },
    { ...callout, label: '' },
    { ...callout, services: ['parking', 'parking'] },
    { ...callout, services: ['label'] },
    { ...callout, services: ['unknown'] },
  ])
    expect(() => open({ ...saved, marks: [mark] })).toThrow()
  const logo = { name: 'logo', format: 'PNG', width: 10, height: 10 }
  for (const dataUrl of ['https://example.org/logo.png', 'data:image/svg+xml,<svg/>', 'data:image/png;base64,PHN2Zy8+'])
    expect(() => open({ ...saved, logo: { ...logo, dataUrl } })).toThrow()
})
