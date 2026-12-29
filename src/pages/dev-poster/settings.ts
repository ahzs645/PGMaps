/**
 * What a poster is made of, and how it starts: the design a person edits, the places the list offers,
 * and the sheet's paint settings worked out from both. The map style, the export and the marks are the
 * toolkit's city poster studio (`@pgmaps/poster-studio/*`, docs/city-poster.md).
 */
import {
  findPosterPreset,
  POSTER_LAYOUTS,
  posterPresetsIn,
  type PosterFontId,
  type PosterLayoutId,
  type PosterOrnament,
  type PosterSizeCategory,
  type PosterTitlePosition,
} from '@pgmaps/geo-toolkit/poster'
import { POSTER_CITIES, SURPRISE_CITIES, type PosterCity } from '@pgmaps/poster-studio/cities'
import type { PinSettings } from '@pgmaps/poster-studio/marks'
import type { PaintSettings } from '@pgmaps/poster-studio/posterExport'
import type { Mockup } from '@pgmaps/poster-studio/PosterPreview'
import type { SkySettings } from '@pgmaps/poster-studio/SkyPanel'
import { POSTER_THEMES, type PosterTheme } from '@pgmaps/poster-studio/themes'

export type TextColour = 'auto' | 'dark' | 'light'

export interface PosterSettings {
  cityId: string
  themeId: string
  /** Blank prints the place's own name. */
  title: string
  subtitle: string
  showTitle: boolean
  showCoordinates: boolean
  font: PosterFontId
  titlePosition: PosterTitlePosition
  textColour: TextColour
  backdrop: number
  placeLabels: boolean
  roadLabels: boolean
  poiLabels: boolean
  relief: boolean
  /** 0 standard, 1 fine, 2 finest: the map is laid out at 2^detail times its frame. */
  detail: number
  pitch: number
  bearing: number
  buildings3d: boolean
  signature: string
  layout: PosterLayoutId
  mockup: Mockup
  category: PosterSizeCategory
  presetId: string
  greeting: string
  ornament: PosterOrnament
  /** The holiday card's accent; null follows the theme. */
  accent: string | null
}

export const PRINCE_GEORGE: PosterCity = {
  id: 'prince-george',
  name: 'Prince George',
  subtitle: 'British Columbia, Canada',
  center: [-122.765, 53.913],
  zoom: 11.6,
  source: 'openfreemap',
  timeZone: 'America/Vancouver',
}

/** Prince George first; Willow Bay, the made-up town that needs no network, last. */
export const PLACES: readonly PosterCity[] = [
  PRINCE_GEORGE,
  ...POSTER_CITIES.filter((city) => city.source === 'openfreemap'),
  ...POSTER_CITIES.filter((city) => city.source !== 'openfreemap'),
]

/** A real place other than the one shown, for the holiday card. */
export function surpriseCity(currentId: string, random: () => number = Math.random): PosterCity {
  const pool = [...PLACES.filter((city) => city.source === 'openfreemap'), ...SURPRISE_CITIES].filter(
    (city) => city.id !== currentId,
  )
  return pool[Math.floor(random() * pool.length)]
}

export const DEFAULT_SETTINGS: PosterSettings = {
  cityId: PRINCE_GEORGE.id,
  themeId: 'atlas',
  title: '',
  subtitle: '',
  showTitle: true,
  showCoordinates: true,
  font: 'modern-sans',
  titlePosition: 'bc',
  textColour: 'auto',
  backdrop: 0.7,
  placeLabels: false,
  roadLabels: false,
  poiLabels: false,
  relief: true,
  detail: 1,
  pitch: 0,
  bearing: 0,
  buildings3d: false,
  signature: '',
  layout: 'gallery-mat',
  mockup: 'unframed',
  category: 'print',
  presetId: 'a3',
  greeting: 'Happy Holidays',
  ornament: 'bauble',
  accent: null,
}

/** What a share link or a saved map holds. */
export interface SharedPoster {
  settings: Partial<PosterSettings>
  view?: { center: [number, number]; zoom: number }
  /** A searched place, which the list does not hold. */
  city?: PosterCity
  pin?: PinSettings | null
  sky?: SkySettings
}

/** The design an address opens: `?city=`, `?theme=`, `?size=` and `?layout=`, under a share link's own. */
export function startingSettings(search: string, shared: Partial<SharedPoster> | null): PosterSettings {
  const params = new URLSearchParams(search)
  const city = PLACES.find((entry) => entry.id === params.get('city'))
  const theme = POSTER_THEMES.find((entry) => entry.id === params.get('theme'))
  const preset = findPosterPreset(params.get('size') ?? '')
  const layout = POSTER_LAYOUTS.find((entry) => entry.id === params.get('layout'))
  return {
    ...DEFAULT_SETTINGS,
    ...(city ? { cityId: city.id } : {}),
    ...(theme ? { themeId: theme.id } : {}),
    ...(preset ? { presetId: preset.id, category: preset.category } : {}),
    ...(layout ? { layout: layout.id } : {}),
    ...shared?.settings,
  }
}

export function posterPreset(settings: Pick<PosterSettings, 'presetId' | 'category'>) {
  return findPosterPreset(settings.presetId) ?? posterPresetsIn(settings.category)[0]
}

/**
 * The line of small print. OpenStreetMap's licence asks for its credit wherever the map is shown, so
 * the credit is part of every real place's sheet and has no switch.
 */
/** The zoom level the OpenMapTiles data starts carrying buildings at. */
export const BUILDINGS_ZOOM = 13

export function posterCredit(city: PosterCity) {
  return city.source === 'openfreemap' ? '© OpenStreetMap contributors' : 'Willow Bay · fictional'
}

export function posterWords(settings: PosterSettings, city: PosterCity) {
  return {
    title: settings.showTitle ? settings.title.trim() || city.name : '',
    subtitle: settings.showTitle ? settings.subtitle.trim() || city.subtitle : '',
    signature: [settings.signature.trim(), posterCredit(city)].filter(Boolean).join(' · '),
  }
}

const DARK_INK = '#1b1d20'
const LIGHT_INK = '#f5f3ee'
const LIGHT_PAPER = '#f7f5f0'
const DARK_PAPER = '#15171a'

/** The sheet as the preview and the export both paint it. */
export function posterPaint(
  settings: PosterSettings,
  theme: PosterTheme,
  city: PosterCity,
  coordinates: string,
): PaintSettings {
  const holiday = settings.layout === 'holiday-card'
  // Only a full-bleed map takes a text colour of its own; the others print on the theme's paper.
  const chosen = settings.layout === 'full-bleed' ? settings.textColour : 'auto'
  const text = chosen === 'dark' ? DARK_INK : chosen === 'light' ? LIGHT_INK : theme.text
  return {
    layout: settings.layout,
    colors: {
      paper: chosen === 'dark' ? LIGHT_PAPER : chosen === 'light' ? DARK_PAPER : theme.paper,
      text,
      muted: chosen === 'auto' ? theme.muted : text,
      accent: settings.accent ?? theme.text,
    },
    content: {
      ...posterWords(settings, city),
      coordinates: settings.showCoordinates ? coordinates : '',
      greeting: holiday ? settings.greeting : '',
    },
    font: settings.font,
    titlePosition: settings.titlePosition,
    backdrop: settings.backdrop,
    ornament: settings.ornament,
  }
}

/** A file name's part from any text. */
export function slug(text: string) {
  return (
    text
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'map'
  )
}
