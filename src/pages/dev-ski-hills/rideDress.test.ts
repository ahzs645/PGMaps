import { describe, expect, it } from 'vitest'
import { CABIN_DESIGNS, CABIN_PAINTS } from '@hart-ski-hill/ride'
import { CABIN_COLOURS, CABINS, DEFAULT_DRESS, lightsNote, readDress, rideDress } from './rideDress'
import { skiMaps } from './skiDestinations'
import type { HillFloodlights } from './skiHill'

const { hart, revelstoke } = skiMaps

describe('how the ride is dressed', () => {
  it('offers every cabin and paint the game has', () => {
    expect(CABINS.map((option) => option.value)).toEqual([...CABIN_DESIGNS])
    expect(CABIN_COLOURS.map((option) => option.value)).toEqual([...CABIN_PAINTS])
  })

  it('reads back a choice, and the defaults for anything else', () => {
    const chosen = { floodlights: 'none', cabin: 'panorama', cabinPaint: 'yellow', others: 'many' } as const
    expect(readDress(JSON.stringify(chosen))).toEqual(chosen)
    for (const odd of [null, '', '{', '[]', '7', '{"cabin":"round"}']) expect(readDress(odd)).toEqual(DEFAULT_DRESS)
    // A choice kept from before there were others to choose stands, with the default for them.
    expect(readDress('{"cabin":"panorama"}')).toEqual({ ...DEFAULT_DRESS, cabin: 'panorama' })
    expect(rideDress(chosen, null, { runs: [] }).others).toBe('many')
  })

  it('lights a hill known to open after dark, and only the marked runs where the map marks any', () => {
    const lights = (...args: Parameters<typeof rideDress>) => rideDress(...args).floodlights
    expect(lights(DEFAULT_DRESS, hart.nightSkiing, { runs: [{}, {}] })).toBe('groomed')
    expect(lights(DEFAULT_DRESS, hart.nightSkiing, { runs: [{}], lampPosts: [{}] })).toBe('mapped')
    expect(lights(DEFAULT_DRESS, hart.nightSkiing, { runs: [{ lit: true }, {}] })).toBe('mapped')
    expect(lights(DEFAULT_DRESS, revelstoke.nightSkiing, { runs: [{}] })).toBe('mapped')
    expect(
      lights({ ...DEFAULT_DRESS, floodlights: 'none' }, hart.nightSkiing, { runs: [{ lit: true }], lampPosts: [{}] }),
    ).toBe('none')
  })

  it('says what the lights stand on', () => {
    expect(lightsNote('known', hart.nightSkiing, 0)).toMatch(/not published/)
    expect(lightsNote('known', null, 0)).toMatch(/No run here is mapped as lit/)
    expect(lightsNote('known', null, 1)).toMatch(/^1 run is/)
    expect(lightsNote('groomed', null, 0)).toMatch(/made up/)
    const posts = { date: '2026-05-05', credit: '', posts: [{ at: [0, 0] }, { at: [0, 0], probable: true }] } as const
    const read = { ...posts, posts: [...posts.posts] } as unknown as HillFloodlights
    expect(lightsNote('known', hart.nightSkiing, 0, read)).toMatch(
      /^2 lamp posts, read off the city's air photo of .*2026; 1 of them only probably lights\. How high .* assumed\.$/,
    )
    expect(lightsNote('groomed', null, 0, read)).toMatch(/between the real ones/)
  })
})
