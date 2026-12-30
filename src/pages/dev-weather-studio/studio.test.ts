import { describe, expect, it } from 'vitest'
import {
  activeClock,
  cameras,
  fieldTitle,
  hasForecast,
  isImagery,
  overlaps,
  preset,
  readScene,
  stormDomain,
} from './studio'
import { IMAGERY_LAYERS } from './imagery/catalogue'

describe('Weather Studio presets', () => {
  it('recognizes all scene links, ignoring prototype names and unrelated query parameters', () => {
    for (const name of Object.keys(cameras)) {
      expect(readScene('?x=2&scene=' + name)).toBe(name)
    }
    for (const query of ['', '?name=storm', '?scene=__proto__', '?scene=constructor', '?scene=off']) {
      expect(readScene(query)).toBe('cyclone')
    }
  })

  it('gives each preset a real timeline and a display layer', () => {
    for (const name of Object.keys(cameras)) {
      const scene = preset(readScene('?scene=' + name))
      const clock = activeClock(scene)
      if (isImagery(clock)) {
        expect(scene.imagery[clock]).toBeGreaterThan(0)
        expect(IMAGERY_LAYERS.some((item) => item.id === clock)).toBe(true)
      }
      if (clock === 'forecast') expect(hasForecast(scene.fields)).toBe(true)
      if (clock === 'cams') {
        expect(scene.cams).toBeGreaterThan(0)
        expect(hasForecast(scene.fields)).toBe(true)
      }
      if (clock === 'volume') {
        const count = name === 'fraser' ? 6 : name === 'milton-radar' ? 3 : 9
        expect(scene.radar.times).toHaveLength(count)
        const times = scene.radar.times.map((time) => Date.parse(time))
        expect(times.every((time, i) => Number.isFinite(time) && (i === 0 || time > times[i - 1]))).toBe(true)
      }
      if (clock === 'milton') expect(scene.hazards).toContain('hurricanes')
      if (clock === 'latest') expect(scene.hazards.length).toBeGreaterThan(0)
    }
  })

  it('keeps the map clock when entering and leaving a radar or model estimate', () => {
    const satellite = preset('satellite')
    expect(activeClock(satellite)).toBe('goes')
    expect(activeClock({ ...satellite, view: 'storm' })).toBe('volume')
    expect(activeClock({ ...satellite, view: 'storm', volumeSource: 'goes-east' })).toBe('goes-east')
    expect(activeClock({ ...satellite, view: 'storm', volumeSource: 'forecast' })).toBe('forecast')
    expect(activeClock(satellite)).toBe('goes')
  })

  it('keeps the orbit on seek and changes the camera domain for new sites or regions', () => {
    const storm = preset('storm')
    expect(stormDomain({ ...storm, times: { volume: 12 } })).toBe(stormDomain(storm))
    expect(stormDomain({ ...storm, radar: { ...storm.radar, site: 'KTBW' } })).not.toBe(stormDomain(storm))
    const tops = preset('clouds')
    expect(stormDomain({ ...tops, volumeSource: 'milton-tops' })).not.toBe(stormDomain(tops))
    const west = { ...tops, volumeSource: 'goes' as const }
    expect(stormDomain({ ...west, satelliteBounds: [-134, 45, -130, 50] })).not.toBe(stormDomain(west))
    const jet = preset('jet')
    const bounds = { ...jet.request.bounds, east: -98 }
    expect(stormDomain({ ...jet, request: { ...jet.request, bounds } })).not.toBe(stormDomain(jet))
  })

  it('locates a field in wrapped and repeated views across the dateline', () => {
    const grid = { west: -160, east: -100, north: 68, south: 34 }
    expect(overlaps({ ...grid, west: 170, east: -150 }, grid)).toBe(true)
    expect(overlaps({ ...grid, west: 230, east: 253 }, grid)).toBe(true)
    expect(overlaps({ ...grid, west: 10, east: 50 }, grid)).toBe(false)
    expect(overlaps({ ...grid, north: 1, south: -20 }, grid)).toBe(false)
  })

  it('names the actual wind level or duration of an accumulation', () => {
    const { fields } = preset('cyclone')
    expect(fieldTitle(fields, 'surface', 3)).toBe('Wind at 10 m')
    expect(fieldTitle(fields, 250, 3)).toBe('Wind at 250 hPa')
    expect(fieldTitle({ ...fields, scalar: 'rain' }, 250, 12, 'Rain')).toBe('Rain · 12 h')
    expect(fieldTitle({ ...fields, scalar: 'pressure' }, 250, 12, 'Pressure')).toBe('Pressure')
  })
})
