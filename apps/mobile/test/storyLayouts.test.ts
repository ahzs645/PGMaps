import { expect, it } from 'vitest'
import { storyLayout, storyPlaces, tourMarker } from '@/lib/mapApps/storyNavigation'
import { storyViewport, stopGroup } from '../src/projects/reading'

const deck = storyLayout({ layout: 'sidecar', sidecarVariant: 'slideshow', storyTheme: 'ink' }, false)
const slides = storyLayout({ layout: 'slides', slidesSwipeHint: 'pane', legendCollapsed: 'never' }, false)
const scrolly = storyLayout({ layout: 'scrolly', mapControls: 'hidden' }, false)
it('keeps phone sidecars continuous through mixed presentations but pages a complete slideshow', () => {
  expect(deck).toMatchObject({ layout: 'sidecar', theme: 'ink', paged: true, chapters: true, hint: 'off' })
  expect(storyLayout({ layout: 'sidecar', sidecarVariant: 'slideshow' }, true).paged).toBe(false)
  expect(storyLayout({ layout: 'sidecar', chapterNavigation: false }, false).chapters).toBe(false)
  for (const sidecarVariant of ['floating', 'docked'] as const) {
    const layout = storyLayout({ layout: 'sidecar', sidecarVariant }, false)
    const stage = storyViewport(874, 62, false, false, layout)
    expect(stage.bottom).toBe(stage.top + Math.round((874 - stage.top) * 0.38))
    expect(stage.mode.paged).toBe(false)
  }
})
it('honours panel detents and keeps the camera still as the sheet expands over it', () => {
  const panel = storyLayout(
    { layout: 'panel', mobileSheet: 'collapsed', mobilePeekSceneText: true, mobilePeekTicker: true },
    false,
  )
  const start = storyViewport(874, 62, false, false, panel, false, undefined, 34)
  expect(start.mode).toMatchObject({ excerpt: true, ticker: true, legend: 'mobile' })
  expect(start.bottom).toBe(874 - 34 - start.compact)
  const half = storyViewport(874, 62, false, false, panel, false, 'half')
  expect(half.bottom).toBeLessThan(start.bottom)
  expect(storyViewport(874, 62, false, false, panel, false, 'full').bottom).toBe(half.bottom)
  expect(storyViewport(874, 62, true, false, panel).bottom).toBe(874)
})
it('uses the tallest measured slide and leaves a map visible even for large text', () => {
  const size = (content: number) => storyViewport(874, 62, false, false, slides, false, undefined, 34, content)
  expect(slides).toMatchObject({ paged: true, chapters: false, hint: 'pane', legend: false })
  expect(size(208).bottom).toBe(874 - 208 - 48 - 34)
  expect(size(2000).bottom).toBe(size(1500).bottom)
  expect(size(2000).bottom - size(2000).top).toBeGreaterThan(300)
})
it('can read continuously or expand the map without losing the authored layout', () => {
  const original = storyViewport(874, 62, false, false, scrolly)
  expect(original).toMatchObject({ overlay: true, bottom: 874, mode: { hideControls: true } })
  expect(storyViewport(874, 62, true, false, scrolly).articleTop).toBe(original.articleTop)
  for (const layout of [slides, deck, scrolly]) {
    const article = storyViewport(874, 62, false, false, layout, true)
    expect(article.mode).toEqual(storyLayout({ layout: 'panel' }, false, true))
    expect(article.mode.chapters).toBe(true)
    expect(article.authored).toEqual(layout)
    expect(article.overlay).toBe(false)
    expect(article.articleTop).toBe(article.bottom)
  }
})

it('puts stops inside the map and preserves the article layout in full map', () => {
  for (const layout of [deck, slides, storyLayout(undefined, false, true)]) {
    const reading = storyViewport(874, 62, false, false, layout, false, undefined, 34)
    const full = storyViewport(874, 62, true, false, layout, false, undefined, 34)
    expect(874 - reading.stopBottom).toBe(reading.bottom - 6)
    expect(full.stopBottom).toBe(34 + 6)
    expect(full.articleTop).toBe(reading.articleTop)
  }
})
it('keeps authored pins in order and restarts numbering for each tour, separate from comparisons', () => {
  const places = [{ id: 'pg' }, { id: 'wl' }, { id: 'other' }]
  expect(storyPlaces(places, ['wl', 'pg', 'wl'])).toEqual(places.slice(0, 2))
  expect(storyPlaces(places)).toEqual([])
  const stops = ['first', 'first', undefined, 'second'].map((tourId, index) => ({
    tourId,
    label: 'place',
    choice: index + 1,
    number: tourId ? (index === 1 ? 2 : 1) : undefined,
    point: undefined,
  }))
  expect(stopGroup(stops, 2)).toEqual(stops.slice(0, 2))
  expect(stopGroup(stops, 3)).toEqual([stops[2]])
  const [next] = stopGroup(stops, 4)
  expect(tourMarker(next.number!, next.label, true)).toMatchObject({ label: 'Tour stop 1: place', size: 32 })
  expect(tourMarker(1, next.label, false).size).toBe(27)
  expect(stopGroup([], 0)).toEqual([])
})

it('uses the full reading area for a download without a map or basemap', () => {
  const layout = storyViewport(874, 62, false, false, { ...deck, articleOnly: true })
  expect(layout.articleTop).toBe(layout.top)
  expect(layout.mode).toMatchObject({ layout: 'article', theme: 'ink', chapters: true, paged: false })
})
