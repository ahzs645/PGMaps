import { describe, expect, it } from 'vitest'
import { chooseOption, setStatus } from './edits'
import { GUIDE_SANDBOX, guideDocument, guidePictures, linkedFile, readGuideMessage } from './guides'
import { excerptOf, libraryPath, readLibraryPath, searchLibrary, tripLibrary, type LibraryAt } from './library'
import { readTripOptions, type TripOptions } from './model'
import { resolveTrip, tripDecisions } from './resolve'
import { sampleTrip } from './sample'

const GUIDES = [
  { id: 'baths', title: 'Baths', summary: 'Where tattoos are fine', file: 'travel/Baths.html' },
  { id: 'notes', title: 'Notes', file: 'Notes.md' },
]
const withGuides = (guides: unknown) => readTripOptions({ ...sampleTrip(), guides })
const library = (trip: TripOptions) => tripLibrary(trip, resolveTrip(trip))

describe('everything there is to read', () => {
  it('lists every guide, comparison and decision, settled ones too', () => {
    const trip = withGuides(GUIDES)
    const entries = library(trip)
    const of = (kind: string) => entries.filter(({ at }) => at.kind === kind)
    expect(of('guide').map(({ title }) => title)).toEqual(['Baths', 'Notes'])
    expect(of('compare')).toHaveLength(trip.comparisons.length)
    expect(of('decision')).toHaveLength(tripDecisions(trip).length)

    const [decision] = trip.decisions
    const settled = setStatus(
      chooseOption(trip, decision.id, decision.options[0].id, { by: 'You' }),
      decision.id,
      'settled',
      { by: 'You' },
    )
    const entry = library(settled).find(({ at }) => at.id === decision.id)
    expect(entry).toMatchObject({ status: 'settled', detail: decision.options[0].title })
    expect(entry?.lines.filter(({ at }) => at.item)).toHaveLength(decision.options.length)
  })

  it('finds an option by its name and opens on it', () => {
    const trip = withGuides(GUIDES)
    const decision = trip.decisions.find(({ options }) => options.length > 1)!
    const option = decision.options[1]
    const found = searchLibrary(library(trip), option.title.toUpperCase())
    const line = found.flatMap(({ lines }) => lines).find(({ at }) => at.item === option.id)
    expect(line?.at).toEqual({ kind: 'decision', id: decision.id, item: option.id })
    expect(searchLibrary(library(trip), 'tattoos').map(({ title }) => title)).toEqual(['Baths'])
    expect(searchLibrary(library(trip), 'zebra')).toEqual([])
    expect(searchLibrary(library(trip), '  ')).toHaveLength(library(trip).length)
  })

  it('keeps what is open in a word of the address', () => {
    const all: LibraryAt[] = [
      { kind: 'findings', id: undefined, item: undefined },
      { kind: 'things', id: 'walk', item: undefined },
      { kind: 'decision', id: 'stay', item: 'cabin' },
    ]
    for (const at of all) expect(readLibraryPath(libraryPath(at))).toEqual(at)
    expect(readLibraryPath('index')).toBeNull()
  })

  it('shows the words around what was found', () => {
    expect(excerptOf('Cold water', 'water')).toBe('Cold water')
    expect(excerptOf('a '.repeat(100) + 'pool ' + 'b '.repeat(200), 'pool')).toMatch(/^…a .*pool b.*…$/)
    expect(excerptOf('Cold water', 'tattoo')).toBeUndefined()
  })
})

describe('guide pages', () => {
  it('takes only pages inside the package', () => {
    const files = [
      '../secret.html',
      'https://a.example/x.html',
      '/etc/x.md',
      'a/../../x.html',
      'photo.png',
      'ok/x.html',
    ]
    expect(
      withGuides(files.map((file, i) => ({ id: `g${i}`, title: 'G', file }))).guides?.map(({ file }) => file),
    ).toEqual(['ok/x.html'])
    expect(withGuides(undefined).guides).toBeUndefined()
  })

  it('follows a link from the folder the guide is in, never out of the package', () => {
    expect(linkedFile('travel/Baths.html', '../Notes.md#stays')).toEqual({ file: 'Notes.md', hash: 'stays' })
    expect(linkedFile('travel/Baths.html', 'Tattoo%20rules.html')).toEqual({
      file: 'travel/Tattoo rules.html',
      hash: '',
    })
    for (const href of [
      '#top',
      '../../x.html',
      'https://a.example/',
      'javascript:alert(1)',
      '//a.example/x',
      '%E0%A4%A',
    ])
      expect(linkedFile('travel/Baths.html', href)).toBeNull()
  })

  it('runs a page with no origin and no network, its pictures written in', () => {
    expect(GUIDE_SANDBOX).not.toContain('same-origin')
    const html =
      '<img alt="" src="p/a.png"><img src="https://a.example/b.jpg"><img src="p/gone.png"><a href="x.html">x</a>'
    expect(guidePictures(html, 'travel/G.html')).toEqual(['travel/p/a.png', 'travel/p/gone.png'])
    const page = guideDocument(html, 'travel/G.html', new Map([['travel/p/a.png', new Uint8Array([1, 2, 3])]]))
    expect(page).toMatch(/^<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"/)
    expect(page).toContain("default-src 'none'")
    expect(page).toContain('src="data:image/png;base64,AQID"')
    expect(page).toContain('src="https://a.example/b.jpg"')
  })

  it('hears only a link from a guide', () => {
    expect(readGuideMessage({ guideLink: 'x.html' })).toBe('x.html')
    for (const other of [null, 'x', { guideLink: 3 }, { source: 'devtools' }])
      expect(readGuideMessage(other)).toBeNull()
  })
})
