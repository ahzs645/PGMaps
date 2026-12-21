import { expect, it } from 'vitest'
import { carrierStyles } from './carrierTiles'
import { networkLegend } from './networkLegend'
import { CRTC_COVERAGE_COLORS } from './wirelessCoverage'

it('presents the same ordered sections, colours and symbols in the full key and compact strip', () => {
  const carriers = carrierStyles('', ['telus', 'bell', 'rogers']).filter((layer) => layer.standard)
  const key = networkLegend({
    technologies: ['LTE', '5G'],
    carriers,
    sites: new Map([
      ['other', 3],
      ['Bell', 2],
      ['TELUS', 1],
    ]),
  })
  expect(key.sections.map((s) => [s.title, s.columns ?? 1])).toEqual([
    ['CRTC coverage', 2],
    ['Carrier layers', 1],
    ['Cell sites', 2],
  ])
  expect(key.bins.map((b) => b.label)).toEqual([
    '5G',
    'LTE',
    'TELUS LTE',
    'TELUS 5G',
    'Bell LTE',
    'Rogers 5G/5G+ only',
    'Bell',
    'TELUS',
    'Other licensees',
  ])
  expect(key.bins[0]).toMatchObject({ color: CRTC_COVERAGE_COLORS['5G'], symbol: 'area' })
  expect(key.bins[6]).toMatchObject({ count: 2, symbol: 'point' })
})

it('keeps independent sources when sites are unavailable, ignoring empty groups and hidden layers', () => {
  const sites = new Map([['Bell', 0]])
  const key = networkLegend({
    sites,
    technologies: ['LTE'],
    vectors: [{ label: 'Roads', symbol: 'line', color: '#111' }],
  })
  expect(key.sections.map((s) => s.title)).toEqual(['CRTC coverage', 'CRTC layers'])
  expect(key.bins.map((b) => b.label)).toEqual(['LTE', 'Roads'])
  expect(networkLegend({ sites }).sections).toEqual([])
  expect(networkLegend({ sites, carriers: carrierStyles('', ['bell']).slice(0, 1) }).bins.map((b) => b.label)).toEqual([
    'Bell LTE',
  ])
})
