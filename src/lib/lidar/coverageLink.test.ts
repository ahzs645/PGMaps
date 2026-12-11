import { describe, expect, it } from 'vitest'

import { coverageLinkHref, readCoverageLink } from './coverageLink'

const AREA = 'https://maps.gov.bc.ca/arcgis/rest/services/whse/x/MapServer/24/query?where=ID%3D76&f=geojson'

describe('readCoverageLink', () => {
  it('reads an area, its name and a survey', () => {
    const href = coverageLinkHref('/dev/lidar/coverage/', { area: AREA, name: 'Lois', survey: '2020|BCTS TPG-TKA' })
    expect(readCoverageLink(href.slice(href.indexOf('?')))).toEqual({
      area: AREA,
      name: 'Lois',
      survey: '2020|BCTS TPG-TKA',
      error: '',
    })
  })

  it('reads an area only from this site or the Province’s map services', () => {
    expect(readCoverageLink('?area=/data/bc/a.geojson').area).toBe('/data/bc/a.geojson')
    expect(readCoverageLink('?area=/data/../secret').area).toBeNull()
    for (const area of ['https://example.com/a.geojson', 'http://maps.gov.bc.ca/a', '//maps.gov.bc.ca/a']) {
      const read = readCoverageLink(new URLSearchParams({ area }))
      expect(read.area).toBeNull()
      expect(read.error).not.toBe('')
    }
  })

  it('ignores a survey that is not year|project and cuts a long name', () => {
    const read = readCoverageLink(new URLSearchParams({ area: AREA, survey: 'latest', name: 'x'.repeat(500) }))
    expect(read.survey).toBeNull()
    expect(read.name).toHaveLength(120)
  })

  it('reads nothing from an address without an area', () => {
    expect(readCoverageLink('')).toEqual({ area: null, name: null, survey: null, error: '' })
  })
})
