import { describe, expect, it } from 'vitest'
import {
  DANGER_RATING_COLOURS,
  dangerColour,
  dangerLabel,
  formatForecastTime,
  forecastUrls,
  readForecastMap,
  htmlToText,
  joinForecastAreas,
  parseForecastAreas,
  parseForecastMetadata,
  parseForecastProduct,
} from './forecast'

const metadataEntry = (overrides: Record<string, unknown> = {}) => ({
  product: { id: 'product-1', slug: 's', type: 'avalancheforecast', title: 'Title', reportId: 'r' },
  area: { id: 'area-1', name: 'North-South', bbox: [-120, 50, -119, 51] },
  icons: [
    {
      type: 'ratings',
      from: '0001-01-01T00:00:00Z',
      to: '9999-12-31T00:00:00Z',
      ratings: { alp: 'considerable', tln: 'moderate', btl: 'low' },
    },
  ],
  centroid: { longitude: -119.5, latitude: 50.5 },
  url: 'https://avalanche.ca/forecasts/product-1',
  owner: { value: 'avalanche-canada', display: 'Avalanche Canada', isExternal: false },
  highestDanger: { value: 'considerable', display: '3 - Considerable', colour: 'orange' },
  ...overrides,
})

const areaFeature = (id: string) => ({
  type: 'Feature',
  id,
  bbox: [-120, 50, -119, 51],
  geometry: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [-120, 50],
          [-119, 50],
          [-119, 51],
          [-120, 51],
          [-120, 50],
        ],
      ],
    ],
  },
  properties: { id, centroid: [-119.5, 50.5] },
})

describe('dangerColour', () => {
  it('colours by the danger level and the API’s own colour otherwise', () => {
    expect(dangerColour('low')).toBe(DANGER_RATING_COLOURS.low)
    expect(dangerColour('high')).toBe(DANGER_RATING_COLOURS.high)
    expect(dangerColour('norating')).toBe(DANGER_RATING_COLOURS.norating)
    expect(dangerColour('unknown', 'orange')).toBe(DANGER_RATING_COLOURS.considerable)
    expect(dangerColour('earlyseason', '#0072C6')).toBe('#0072c6')
    expect(dangerColour('unknown', 'not-a-colour')).toBe(DANGER_RATING_COLOURS.norating)
    expect(dangerColour(null)).toBe(DANGER_RATING_COLOURS.norating)
  })
})

describe('dangerLabel', () => {
  it('uses the API’s display text and names the known levels without one', () => {
    expect(dangerLabel('considerable', '3 - Considerable')).toBe('3 - Considerable')
    expect(dangerLabel('norating')).toBe('No Rating')
    expect(dangerLabel('something new')).toBe('something new')
  })
})

describe('htmlToText', () => {
  it('keeps paragraphs, bullets and entities, and drops tags', () => {
    const html =
      '<p>Very large <strong>persistent slabs</strong> &amp; wind.</p><ul><li><p>One</p></li><li>Two</li></ul>'
    expect(htmlToText(html)).toBe('Very large persistent slabs & wind.\n• One\n• Two')
    expect(htmlToText('<p>line<br>break &#8211; dash</p>')).toBe('line\nbreak – dash')
    expect(htmlToText('  <p> </p> ')).toBe('')
  })
})

describe('parseForecastMetadata', () => {
  it('keys regions by area id with their danger, colour, bands and product', () => {
    const regions = parseForecastMetadata(
      [
        metadataEntry(),
        metadataEntry({
          area: { id: 'area-2', name: 'Other' },
          product: { id: 'product-2' },
          highestDanger: { value: 'norating', display: 'No Rating', colour: 'white' },
          icons: [{ type: 'ratings', from: '0001-01-01T00:00:00Z', to: '9999-12-31T00:00:00Z', ratings: {} }],
        }),
      ],
      new Date('2026-12-18T12:00:00Z'),
    )
    expect([...regions.keys()]).toEqual(['area-1', 'area-2'])
    const first = regions.get('area-1')!
    expect(first.name).toBe('North-South')
    expect(first.productId).toBe('product-1')
    expect(first.highest).toEqual({
      value: 'considerable',
      display: '3 - Considerable',
      colour: DANGER_RATING_COLOURS.considerable,
    })
    expect(first.bands).toEqual({ alp: 'considerable', tln: 'moderate', btl: 'low' })
    const second = regions.get('area-2')!
    expect(second.highest.colour).toBe(DANGER_RATING_COLOURS.norating)
    expect(second.bands).toEqual({ alp: null, tln: null, btl: null })
  })

  it('uses the ratings icon active at the chosen time, and skips malformed entries', () => {
    const icons = [
      { type: 'ratings', from: '2026-12-17T00:00:00Z', to: '2026-12-18T00:00:00Z', ratings: { alp: 'low' } },
      {
        type: 'ratings',
        from: '2026-12-18T00:00:00Z',
        to: '2026-12-19T00:00:00Z',
        ratings: { alp: 'high', tln: 'high' },
      },
    ]
    expect(
      parseForecastMetadata([null, {}, metadataEntry({ icons })], new Date('2026-12-18T12:00:00Z')).get('area-1')?.bands
        .alp,
    ).toBe('high')
    expect(
      parseForecastMetadata([metadataEntry({ icons })], new Date('2026-12-17T12:00:00Z')).get('area-1')?.bands.alp,
    ).toBe('low')
  })
})

describe('parseForecastAreas and joinForecastAreas', () => {
  it('shares named areas and regional danger ratings across web and mobile clients', async () => {
    const calls: string[] = []
    const { regions, areas } = await readForecastMap(async (url) => {
      calls.push(url)
      if (url === forecastUrls.metadata) return [metadataEntry()]
      return { type: 'FeatureCollection', features: [areaFeature('area-1')] }
    })
    expect(calls).toEqual([forecastUrls.areas, forecastUrls.metadata])
    expect(areas.features[0].properties.productId).toBe(regions.get('area-1')?.productId)
    expect(areas.features[0].properties.name).toBe('North-South')
    expect(forecastUrls.point(-119.5, 50.5)).toContain('/products/point?lat=50.5&long=-119.5')
    expect(forecastUrls.product('A/B')).toBe(forecastUrls.products + '/A%2FB')
  })
  it('reads polygons, rejects non-collections, and joins each area to its danger metadata', () => {
    const areas = parseForecastAreas({
      type: 'FeatureCollection',
      features: [areaFeature('area-1'), areaFeature('area-2')],
    })
    expect(areas.map((area) => area.id)).toEqual(['area-1', 'area-2'])
    expect(areas[0].centroid).toEqual([-119.5, 50.5])
    expect(() => parseForecastAreas({ type: 'Feature' })).toThrow()
    const regions = parseForecastMetadata([metadataEntry()])
    const joined = joinForecastAreas(areas, regions)
    expect(joined.features).toHaveLength(2)
    expect(joined.features[0].properties).toMatchObject({
      id: 'area-1',
      name: 'North-South',
      rating: 'considerable',
      danger: '3 - Considerable',
      dangerColor: DANGER_RATING_COLOURS.considerable,
      productId: 'product-1',
      url: 'https://avalanche.ca/forecasts/product-1',
      alp: 'considerable',
    })
    // An area the metadata does not list stays on the map as no rating, without a forecast to open.
    expect(joined.features[1].properties).toMatchObject({
      id: 'area-2',
      name: null,
      rating: 'norating',
      dangerColor: DANGER_RATING_COLOURS.norating,
      productId: null,
    })
  })
})

describe('parseForecastProduct', () => {
  const payload = {
    id: 'product-1',
    url: 'https://avalanche.ca/forecasts/product-1',
    type: 'avalancheforecast',
    area: { id: 'area-1', name: 'area-1', bbox: null },
    owner: { value: 'avalanche-canada', display: 'Avalanche Canada' },
    report: {
      title: 'North-South',
      forecaster: 'Avalanche Canada',
      dateIssued: '2026-12-18T23:00:00Z',
      validUntil: '2026-12-19T23:00:00Z',
      timezone: 'America/Vancouver',
      highlights: '<p>Choose simple terrain.</p>',
      confidence: { rating: { value: 'moderate', display: 'Moderate' }, statements: ['Uncertain.'] },
      dangerRatings: [
        {
          date: { value: '2026-12-19T23:00:00Z', display: 'Saturday' },
          ratings: {
            alp: { display: 'Alpine', rating: { value: 'considerable', display: '3 - Considerable' } },
            tln: { display: 'Treeline', rating: { value: 'considerable', display: '3 - Considerable' } },
            btl: { display: 'Below Treeline', rating: { value: 'moderate', display: '2 - Moderate' } },
          },
        },
      ],
      summaries: [{ type: { value: 'snowpack-summary', display: 'Snowpack Summary' }, content: '<p>Snow.</p>' }],
      problems: [
        {
          type: { value: 'persistentslab', display: 'Persistent Slab' },
          comment: '<p>Weak base.</p>',
          factors: [{ type: { display: 'Chances of Avalanches?' }, graphic: { alt: ' Likely' } }],
        },
      ],
      terrainAndTravelAdvice: ['Use conservative route selection.'],
    },
    notifications: [{ type: 'info', content: '<p>Closure.</p>' }],
  }

  it('reads the forecast, its bands, problems and summaries, as plain text', () => {
    const product = parseForecastProduct(payload)!
    expect(product.areaId).toBe('area-1')
    expect(product.title).toBe('North-South')
    expect(product.owner).toBe('Avalanche Canada')
    expect(product.issued).toBe('2026-12-18T23:00:00Z')
    expect(product.highlights).toBe('Choose simple terrain.')
    expect(product.confidence).toBe('Moderate — Uncertain.')
    expect(product.days).toHaveLength(1)
    expect(product.days[0]).toMatchObject({
      day: 'Saturday',
      alpine: { value: 'considerable', display: '3 - Considerable' },
      treeline: { value: 'considerable' },
      belowTreeline: { value: 'moderate', display: '2 - Moderate' },
    })
    expect(product.summaries).toEqual([{ title: 'Snowpack Summary', text: 'Snow.' }])
    expect(product.problems).toEqual([
      {
        title: 'Persistent Slab',
        comment: 'Weak base.',
        factors: [{ label: 'Chances of Avalanches', value: 'Likely' }],
      },
    ])
    expect(product.advice).toEqual(['Use conservative route selection.'])
    expect(product.notifications).toEqual(['Closure.'])
  })

  it('returns null for the empty point response outside every forecast area', () => {
    expect(
      parseForecastProduct({
        id: '',
        url: '',
        area: { id: '', name: '', bbox: null },
        report: { title: '', dangerRatings: [], summaries: null, problems: null },
      }),
    ).toBeNull()
    expect(parseForecastProduct(null)).toBeNull()
  })
})

describe('formatForecastTime', () => {
  it('prints in the forecast timezone and falls back when the zone is not known', () => {
    // A summer instant: newer time-zone data keeps BC on UTC−7 from November 2026, so a winter one prints
    // 3:00 or 4:00 depending on the Node version. Both agree on July.
    expect(formatForecastTime('2026-07-17T22:00:00Z', 'America/Vancouver')).toMatch(/Fri.*Jul 17.*3:00/)
    expect(formatForecastTime('2026-12-18T23:00:00Z', 'Not/AZone')).toMatch(/Dec 1[89]/)
    expect(formatForecastTime('not a date', 'America/Vancouver')).toBe('')
    expect(formatForecastTime(null)).toBe('')
  })
})
