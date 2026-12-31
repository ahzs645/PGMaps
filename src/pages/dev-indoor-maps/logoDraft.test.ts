import { describe, expect, it } from 'vitest'
import {
  changeLogos,
  dropLogo,
  editLogo,
  freshLogoName,
  logoProblems,
  madeOf,
  readDraft,
  redoLogos,
  renameLogo,
  savedLists,
  savedPictures,
  startLogos,
  undoesLogos,
  undoLogos,
  type LogoDraft,
} from './logoDraft'
import type { Picture } from './logoSizes'

const svg = (name: string): Picture => ({ type: 'svg', data: `<svg viewBox="0 0 9 9"><title>${name}</title></svg>` })
const from = { source: 'https://example.com/', made: {} }
const added: LogoDraft = {
  fern: {
    added: true,
    source: 'Its members',
    made: { lists: { how: 'auto', box: [0, 0, 4, 4] } },
    files: { page: svg('fern'), lists: svg('f') },
  },
}

describe('changes to the logos', () => {
  it('go back and forth a step at a time, and name it', () => {
    const one = changeLogos(startLogos(), added)
    expect(undoesLogos(one)).toBe('add Fern')
    const typed = ['a', 'ab', 'abc'].reduce(
      (now, source) => changeLogos(now, editLogo(now.now, 'degrees', from, { source }), 'source'),
      one,
    )
    expect(typed.past).toHaveLength(2)
    expect(undoesLogos(typed)).toBe('change Degrees')
    expect(undoLogos(typed).now).toBe(one.now)
    expect(redoLogos(undoLogos(typed)).now.degrees.source).toBe('abc')
    expect(changeLogos(one, { ...one.now })).toBe(one)
    expect(dropLogo(typed.now, 'degrees')).toEqual(added)
  })
  it('keep the other sizes as they are', () => {
    const lists = editLogo({}, 'degrees', from, { made: { lists: { how: 'own' } }, files: { lists: svg('a') } })
    const map = editLogo(lists, 'degrees', from, { made: { map: { how: 'auto' } }, files: { map: null } })
    expect(map.degrees).toEqual({
      source: from.source,
      made: { lists: { how: 'own' }, map: { how: 'auto' } },
      files: { lists: svg('a'), map: null },
    })
  })
  it('take a picture nobody has said anything of for its own', () => {
    const file = { records: { cdi: { map: { how: 'crop', box: [0, 0, 1, 1] } } }, sources: {} } as const
    expect(madeOf('cdi', file, (size) => size === 'lists')).toEqual({
      lists: { how: 'own' },
      map: file.records.cdi.map,
    })
    expect(madeOf('nugss', file, () => false)).toEqual({ lists: { how: 'auto' }, map: { how: 'auto' } })
  })
})

describe('a new logo', () => {
  it('gets a name from its file that nothing has', () => {
    expect(freshLogoName('Khasdzoon Yusk’ut Logo.SVG', [])).toBe('khasdzoon-yuskut')
    expect(freshLogoName('Café_mark.png', ['cafe', 'cafe-2'])).toBe('cafe-3')
    expect(freshLogoName('標誌.png', [])).toBe('logo')
  })
  it('can be renamed until it is saved', () => {
    expect(Object.keys(renameLogo(added, 'fern', 'ferns'))).toEqual(['ferns'])
    const project = editLogo({}, 'degrees', from, { source: 'x' })
    expect(renameLogo(project, 'degrees', 'cafe')).toBe(project)
  })
  it('says what is missing', () => {
    expect(logoProblems(added)).toEqual([])
    const bare: LogoDraft = { fern: { added: true, source: ' ', made: {}, files: {} } }
    expect(logoProblems(bare).map((p) => p.message)).toEqual(['Say where it comes from.', 'It has no picture.'])
  })
})

describe('what is saved', () => {
  it('is the two lists by name, without what is plain', () => {
    const draft = editLogo(added, 'fern', from, { made: { map: { how: 'auto' } }, files: { map: null } })
    const lists = savedLists({ records: { nsc: { map: { how: 'own' } } }, sources: { nsc: 'b' } }, draft)
    expect(lists.records).toBe(
      '{\n  "fern": {"lists":{"how":"auto","box":[0,0,4,4]}},\n  "nsc": {"map":{"how":"own"}}\n}\n',
    )
    expect(JSON.parse(lists.sources)).toEqual({ fern: 'Its members', nsc: 'b' })
    expect(savedPictures(draft)).toEqual([
      ['fern', svg('fern')],
      ['fern-mark', svg('f')],
      ['fern-map', null],
    ])
  })
  it('reads back as it was, and refuses the rest', () => {
    expect(readDraft(JSON.parse(JSON.stringify(added)))).toEqual(added)
    const fern = added.fern
    for (const wrong of [
      [],
      { '../fern': fern },
      { fern: { ...fern, more: 1 } },
      { fern: { ...fern, files: { huge: svg('a') } } },
      { fern: { ...fern, files: { page: { type: 'svg', data: '<svg viewBox="0 0 1 1"><script/></svg>' } } } },
      { fern: { ...fern, made: { lists: { how: 'crop' } } } },
    ])
      expect(() => readDraft(wrong)).toThrow()
  })
})
