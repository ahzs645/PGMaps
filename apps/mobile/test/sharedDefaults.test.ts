import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { areaOpacity, areaOpacityOf, DEFAULT_AREA_OPACITY } from '@/lib/mapApps/explorer'
import { DEFAULT_DATED_FEED, TILED_IMAGERY_FEEDS } from '@/lib/imageryFeeds'
import { defaultComparisonFrom, historicalExhibit } from '@/maps/bcassessment/bylaws/parcelComparisonCore'
import { hiddenParkLayers, openingHidden, parksWebLink } from '../src/maps/mapExtras'

it('opens the Parks map on the layers the site opens it on, and no other map with one hidden', () => {
  expect(openingHidden('parks')).toEqual(['Amenities'])
  expect(openingHidden('explorer')).toEqual([])
})

it('carries the Parks layers on show between the site and the phone', () => {
  const url = 'https://example.org/parks'
  expect(parksWebLink(url, ['Amenities'])).toBe(url)
  expect(hiddenParkLayers(new URL(parksWebLink(url, [])).searchParams.get('layers'))).toEqual([])
  expect(hiddenParkLayers(new URL(parksWebLink(url, ['Parks', 'Trails'])).searchParams.get('layers'))).toEqual([
    'Parks',
    'Trails',
  ])
  expect(hiddenParkLayers(null)).toEqual(['Amenities'])
  expect(hiddenParkLayers('')).toEqual(['Amenities'])
})

it('shades areas as the site does', () => {
  expect(areaOpacityOf('census')).toBe(areaOpacity.census)
  expect(areaOpacityOf('water')).toBe(DEFAULT_AREA_OPACITY)
  // The map reads the shared table, never a number of its own.
  expect(readFileSync(new URL('../src/maps/MapLayers.tsx', import.meta.url), 'utf8')).toContain('areaOpacityOf(')
})

it('opens dated imagery on a source the phone can draw', () => {
  expect(TILED_IMAGERY_FEEDS).toContain(DEFAULT_DATED_FEED)
})

it('compares a parcel from the first dated copy, and from the exhibit only without one', () => {
  const exhibit = {} as NonNullable<ReturnType<typeof historicalExhibit>>
  expect(defaultComparisonFrom([{ observedAt: '2026-10-01' }, { observedAt: '2026-11-01' }], exhibit)).toBe(
    '2026-10-01',
  )
  expect(defaultComparisonFrom([], exhibit)).toBe('exhibit')
  expect(defaultComparisonFrom([], undefined)).toBe('')
  expect(defaultComparisonFrom(undefined, exhibit)).toBe('')
})
