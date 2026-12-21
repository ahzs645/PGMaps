import { describe, expect, it } from 'vitest'
import {
  commuteFeatureState,
  commuteFocus,
  commuteLensClasses,
  parseCommutingDocument,
  regionCsd,
  type CommutingData,
} from './commuteLens'

const document = {
  csds: {
    '5953023': ['Prince George', 'CY'],
    '5953009': ['Fraser-Fort George D', 'RDA'],
    '5951043': ['Vanderhoof', 'DM'],
  },
  flows: [
    ['5953023', '5953023', 900],
    ['5953023', '5953009', 80],
    ['5953023', '5951043', 20],
    ['5953009', '5953023', 300],
    ['5953009', '5953009', 100],
    ['5951043', '5951043', 0],
  ],
  daCsd: { '59530001': '5953023', '59530002': '5953023', '59530500': '5953009' },
}

const data = parseCommutingDocument(document) as CommutingData

const regions = [
  { id: 'census:csd:5953023', level: 'csd', code: '5953023' },
  { id: 'census:csd:5953009', level: 'csd', code: '5953009' },
  { id: 'census:csd:5951043', level: 'csd', code: '5951043' },
  { id: 'census:csd:5915022', level: 'csd', code: '5915022' },
]

describe('parseCommutingDocument', () => {
  it('indexes flows both ways and drops empty ones', () => {
    expect(data.outTotal.get('5953023')).toBe(1000)
    expect(data.inTotal.get('5953023')).toBe(1200)
    expect(data.in.get('5953023')?.get('5953009')).toBe(300)
    expect(data.out.has('5951043')).toBe(false)
  })

  it('rejects other documents', () => {
    expect(parseCommutingDocument('<html>')).toBeNull()
    expect(parseCommutingDocument({ flows: 'x' })).toBeNull()
  })
})

describe('regionCsd', () => {
  it('finds a CSD for CSDs, DAs and blocks, and none for other levels', () => {
    expect(regionCsd({ level: 'csd', code: '5953023' }, data)).toBe('5953023')
    expect(regionCsd({ level: 'bcDaSimplified', code: '59530500' }, data)).toBe('5953009')
    expect(regionCsd({ level: 'db', code: '59530002003' }, data)).toBe('5953023')
    expect(regionCsd({ level: 'ct', code: '9700001.00' }, data)).toBeNull()
  })
})

describe('commuteFeatureState', () => {
  it('classes each region by the share of the active CSD’s commuters', () => {
    const state = commuteFeatureState('commuteOut', regions, 'census:csd:5953023', data)
    expect(state['census:csd:5953023']).toEqual({ relClass: -2 })
    expect(state['census:csd:5953009']).toEqual({ relClass: 3 }) // 8%
    expect(state['census:csd:5951043']).toEqual({ relClass: 2 }) // 2% is the upper bound of 0.5-2%
    expect(state['census:csd:5915022']).toEqual({ relClass: 0 })
  })

  it('reads workers by where they live in the other direction', () => {
    const state = commuteFeatureState('commuteIn', regions, 'census:csd:5953023', data)
    expect(state['census:csd:5953009']).toEqual({ relClass: 4 }) // 25%
  })

  it('colours every DA of a CSD alike, including the active DA’s neighbours', () => {
    const das = [
      { id: 'a', level: 'da', code: '59530001' },
      { id: 'b', level: 'da', code: '59530002' },
      { id: 'c', level: 'da', code: '59530500' },
      { id: 'd', level: 'da', code: '59999999' },
    ]
    const state = commuteFeatureState('commuteOut', das, 'a', data)
    expect(state).toEqual({ a: { relClass: -2 }, b: { relClass: 5 }, c: { relClass: 3 } })
  })

  it('is empty without an active region with flows', () => {
    expect(commuteFeatureState('commuteOut', regions, null, data)).toEqual({})
    expect(commuteFeatureState('commuteOut', regions, 'census:csd:5915022', data)).toEqual({})
  })
})

describe('commuteFocus and classes', () => {
  it('summarizes the active CSD', () => {
    expect(commuteFocus('commuteOut', '5953023', data)).toEqual({
      csd: '5953023',
      name: 'Prince George',
      workers: 1000,
      ownShare: 0.9,
    })
    expect(commuteFocus('commuteOut', null, data)).toBeNull()
  })

  it('has one label per colour', () => {
    const classes = commuteLensClasses('commuteIn')
    expect(classes.labels).toHaveLength(classes.colors.length)
    expect(classes.breaks).toHaveLength(classes.colors.length - 1)
  })
})
