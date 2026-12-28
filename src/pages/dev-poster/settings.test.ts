import { describe, expect, it } from 'vitest'
import { posterTheme } from '@pgmaps/poster-studio/themes'
import {
  DEFAULT_SETTINGS,
  PLACES,
  posterCredit,
  posterPaint,
  posterPreset,
  posterWords,
  PRINCE_GEORGE,
  slug,
  startingSettings,
  surpriseCity,
} from './settings'

const theme = posterTheme(DEFAULT_SETTINGS.themeId)
const willowBay = PLACES.find((city) => city.source === 'willow-bay')!

describe('the poster an address opens', () => {
  it('starts on Prince George', () => {
    expect(startingSettings('', null)).toEqual(DEFAULT_SETTINGS)
    expect(PLACES[0]).toBe(PRINCE_GEORGE)
    expect(new Set(PLACES.map((city) => city.id)).size).toBe(PLACES.length)
  })

  it('reads the city, theme, size and layout, and ignores what it does not know', () => {
    const settings = startingSettings('?city=vancouver&theme=noir-gold&size=social-square&layout=full-bleed', null)
    expect(settings).toMatchObject({
      cityId: 'vancouver',
      themeId: 'noir-gold',
      presetId: 'social-square',
      category: 'social',
      layout: 'full-bleed',
    })
    expect(startingSettings('?city=atlantis&theme=none&size=huge&layout=x', null)).toEqual(DEFAULT_SETTINGS)
  })

  it('lets a share link win over the address', () => {
    expect(startingSettings('?city=paris', { settings: { cityId: 'tokyo', title: 'Ours' } })).toMatchObject({
      cityId: 'tokyo',
      title: 'Ours',
    })
  })

  it('falls back to a size of the category', () => {
    expect(posterPreset({ presetId: 'gone', category: 'wallpaper' }).category).toBe('wallpaper')
  })
})

describe('the sheet', () => {
  it('prints the place until words are typed, and always credits OpenStreetMap', () => {
    expect(posterWords(DEFAULT_SETTINGS, PRINCE_GEORGE)).toEqual({
      title: 'Prince George',
      subtitle: 'British Columbia, Canada',
      signature: '© OpenStreetMap contributors',
    })
    const typed = { ...DEFAULT_SETTINGS, title: ' Home ', signature: 'A. Mapper', showCoordinates: false }
    const { content } = posterPaint(typed, theme, PRINCE_GEORGE, '53.9° N')
    expect(content).toMatchObject({
      title: 'Home',
      coordinates: '',
      signature: 'A. Mapper · © OpenStreetMap contributors',
    })
    expect(posterCredit(willowBay)).not.toContain('OpenStreetMap')
  })

  it('takes a text colour only where the title sits on the map', () => {
    const light = { ...DEFAULT_SETTINGS, textColour: 'light' as const }
    expect(posterPaint(light, theme, PRINCE_GEORGE, '').colors.text).toBe(theme.text)
    const bleed = posterPaint({ ...light, layout: 'full-bleed' }, theme, PRINCE_GEORGE, '')
    expect(bleed.colors.text).not.toBe(theme.text)
  })
})

it('picks a surprise that is a real place and not the one shown', () => {
  for (const roll of [0, 0.5, 0.999]) {
    const city = surpriseCity(PRINCE_GEORGE.id, () => roll)
    expect(city.id).not.toBe(PRINCE_GEORGE.id)
    expect(city.source).toBe('openfreemap')
  }
})

it('makes file names from any place name', () => {
  expect(slug('Montréal, Québec')).toBe('montreal-quebec')
  expect(slug('京都')).toBe('map')
})
