import { describe, expect, it } from 'vitest'
import { ALL_ZOOM, comeInAt, placesQuery, readPlaces, type NearbyPlace } from './places'
import { readSavedSquares, savedSquaresText } from './saved'
import { MAX_VIEW_SQUARES, serverOf, squareAt, squaresInView } from './squares'
import { readTransit, transitFeatures, transitQuery } from './transit'

const route = (id: number, tags: Record<string, string>, ways: number[], role = '') => ({
  type: 'relation',
  id,
  tags: { type: 'route', route: 'train', ...tags },
  members: ways.map((ref) => ({ type: 'way', ref, role })),
})
const way = (id: number, ...points: [number, number][]) => ({
  type: 'way',
  id,
  geometry: points.map(([lon, lat]) => ({ lon, lat })),
})
const node = (id: number, lon: number, lat: number, tags: Record<string, string>) => ({
  type: 'node',
  id,
  lon,
  lat,
  tags,
})

describe('squares of the map', () => {
  const city = { west: 139.6, east: 139.9, south: 35.6, north: 35.8, zoom: 11 }
  it('asks for those in view, the middle first, and for none from far out', () => {
    const squares = squaresInView('rail', city)
    expect(squares).toHaveLength(4)
    expect(squares[0]).toEqual({ kind: 'rail', x: 558, y: 142 })
    expect(squaresInView('rail', { ...city, zoom: 9 })).toEqual([])
    expect(squaresInView('bus', city)).toEqual([])
    expect(squaresInView('rail', { west: 100, east: 140, south: 20, north: 50, zoom: 12 })).toHaveLength(
      MAX_VIEW_SQUARES,
    )
  })
  it('names the square and what runs in it', () => {
    expect(transitQuery({ kind: 'rail', x: 558, y: 142 })).toContain('(35.50,139.50,35.75,139.75)')
    expect(transitQuery({ kind: 'bus', x: -1, y: 0 })).toContain('^(bus|trolleybus)$"](0.00,-0.10,0.10,0.00)')
    expect(transitQuery({ kind: 'bus', x: 0, y: 0 })).not.toContain('station')
  })
})

describe('what OpenStreetMap answers', () => {
  const answer = {
    elements: [
      route(1, { ref: 'JY', colour: '#B1CB39', 'name:en': 'JR Yamanote Line (Outer)' }, [10, 11]),
      route(2, { ref: 'JY', colour: '#b1cb39', 'name:en': 'JR Yamanote Line (Inner)' }, [10]),
      route(3, { ref: 'JK', colour: '#00BFFF', 'name:en': 'JR Keihin-Tohoku Line Local (Omiya → Ofuna)' }, [10]),
      route(4, { 'name:en': 'Kodama (Nagoya => Tokyo)' }, [10, 12]),
      route(5, { 'name:en': 'Nozomi' }, [12]),
      route(6, { ref: 'X', colour: '#123456' }, [13], 'platform'),
      way(10, [139.7, 35.7], [139.6, 35.7]),
      way(11, [139.6, 35.7], [139.7, 35.8]),
      way(12, [139.5, 35.7], [139.6, 35.7]),
      way(13, [139.5, 35.7], [139.6, 35.7]),
      node(20, 139.7, 35.69, { 'name:en': 'Shinjuku', name: '新宿' }),
      node(21, 139.701, 35.691, { 'name:en': 'Shinjuku' }),
      node(22, 139.8, 35.7, { name: '両国' }),
    ],
  }
  const cell = readTransit(answer)

  it('draws a track once, with a stroke for each colour on it and its lines by name', () => {
    expect(cell.ways.map(({ id, strokes, title }) => ({ id, strokes, title }))).toEqual([
      { id: 10, strokes: ['#00bfff', '#b1cb39'], title: 'JR Keihin-Tohoku Line Local (JK), JR Yamanote Line (JY)' },
      { id: 11, strokes: ['#b1cb39'], title: 'JR Yamanote Line (JY)' },
      { id: 12, strokes: [null], title: 'Kodama, Nozomi' },
    ])
    // The same way round as its neighbours.
    expect(cell.ways[0].at[0]).toEqual([139.6, 35.7])
  })

  it('names a station once, in English where it can', () => {
    expect(cell.stations.map(({ name }) => name)).toEqual(['Shinjuku', '両国'])
  })

  it('draws what two squares share once, its strokes on either side of the track', () => {
    const { lines, stations } = transitFeatures([cell, cell])
    expect(lines.features.map(({ properties }) => [properties?.id, properties?.side])).toEqual([
      ['10/0', -0.5],
      ['10/1', 0.5],
      ['11/0', 0],
      ['12/0', 0],
    ])
    expect(stations.features).toHaveLength(2)
  })

  it('takes a colour it cannot read as none, and refuses half an answer', () => {
    const odd = readTransit({ elements: [route(1, { ref: '1', colour: 'url(x)' }, [10]), way(10, [0, 0], [1, 1])] })
    expect(odd.ways[0].strokes).toEqual([null])
    expect(() => readTransit({ elements: [], remark: 'runtime error: Query timed out' })).toThrow('in full')
    expect(() => readTransit('<html>')).toThrow()
  })
})

describe('places near by', () => {
  const place = (id: number, tags: Record<string, string>) => ({ ...node(id, 135.7, 35, tags) })
  it('asks for places with an entry or made for visitors, and no chains', () => {
    const query = placesQuery({ kind: 'place', x: 1357, y: 350 })
    expect(query).toContain('nwr[amenity~"^(place_of_worship)$"][name][wikidata][!brand](35.00,135.70,35.10,135.80);')
    expect(query).toContain('nwr[amenity~"^(public_bath)$"][name][!wikidata][!brand](')
    expect(query).not.toContain('nwr[amenity~"^(place_of_worship)$"][name][!wikidata]')
  })
  it('says what each is, once, with links that are safe to follow', () => {
    const answer = {
      elements: [
        place(1, {
          name: '金閣寺',
          'name:en': 'Kinkaku-ji',
          amenity: 'place_of_worship',
          tourism: 'attraction',
          wikidata: 'Q1',
        }),
        {
          type: 'way',
          id: 2,
          center: { lon: 135.7, lat: 35 },
          tags: { name: '金閣寺', historic: 'monument', wikidata: 'Q1' },
        },
        place(3, { name: '小寺', amenity: 'place_of_worship', wikidata: 'Q3', wikipedia: 'ja:小寺 (京都市)' }),
        place(4, {
          name: 'Bath',
          amenity: 'public_bath',
          wikidata: 'Q4',
          website: 'javascript:alert(1)',
          opening_hours: '24/7',
        }),
        place(6, { name: 'Bath', amenity: 'public_bath' }),
        place(5, { name: 'A bench', amenity: 'bench', wikidata: 'Q5' }),
      ],
    }
    expect(readPlaces(answer)).toEqual([
      {
        id: 'node/1',
        name: 'Kinkaku-ji',
        local: '金閣寺',
        category: 'Temple or shrine',
        fame: 4,
        entry: 'Q1',
        at: [135.7, 35],
      },
      {
        id: 'node/3',
        name: '小寺',
        category: 'Temple or shrine',
        fame: 4,
        entry: 'Q3',
        at: [135.7, 35],
        article: 'https://ja.wikipedia.org/wiki/%E5%B0%8F%E5%AF%BA%20(%E4%BA%AC%E9%83%BD%E5%B8%82)',
      },
      { id: 'node/4', name: 'Bath', category: 'Bath', fame: 1, entry: 'Q4', at: [135.7, 35], hours: '24/7' },
    ])
  })

  it('gives the best known the room first, and everything its dot close up', () => {
    const at = (id: string, fame: number, lng: number): NearbyPlace => ({
      ...{ id, fame, at: [lng, 35], name: id, category: 'Sight' },
    })
    const from = comeInAt([
      at('small', 1, 135.7),
      at('famous', 40, 135.7001),
      at('far', 1, 135.9),
      at('twin', 0, 135.7001),
    ])
    expect(from.get('famous')).toBe(10)
    // Room of its own, but hardly known.
    expect(from.get('far')).toBe(13)
    expect(from.get('small')).toBeGreaterThan(14)
    expect(from.get('twin')).toBe(ALL_ZOOM)
  })
})

describe('squares in a file', () => {
  const spot = { id: 'node/1', name: 'A', category: 'Sight', at: [135.7, 35], fame: 1 }
  it('come back as they were, without those a map would trip over', () => {
    const squares = {
      'place/1357/350': [spot],
      'rail/542/140': { ways: [], stations: [] },
      'place/1/1': [{ ...spot, website: 'javascript:alert(1)' }],
      'place/2/2': [{ ...spot, at: ['x', 1] }],
      'other/3/3': [spot],
    }
    const saved = readSavedSquares(JSON.parse(savedSquaresText({ read: '2026-12-31', squares })))
    expect(saved?.read).toBe('2026-12-31')
    expect(Object.keys(saved?.squares ?? {})).toEqual(['place/1357/350', 'rail/542/140'])
    expect(readSavedSquares({ format: 'something else' })).toBeNull()
  })

  it('are asked of the part of the world they are in', () => {
    const part = (lng: number, lat: number) => /api(-\w+)?\//.exec(serverOf(squareAt('place', [lng, lat])))?.[1]
    expect(part(139.7, 35.6)).toBe('-as')
    expect(part(126.9, 37.5)).toBe('-as')
    expect(part(-122.7, 53.9)).toBe('-na')
    expect(part(-99.1, 19.4)).toBe('-na')
    expect(part(-84.1, 9.9)).toBe('-ca')
    expect(part(-70.6, -33.4)).toBe('-sa')
    expect(part(31.2, 30)).toBe('-af')
    expect(part(151.2, -33.8)).toBe('-oc')
    expect(part(2.3, 48.8)).toBeUndefined()
    expect(part(-3.7, 37.1)).toBeUndefined()
  })
})
