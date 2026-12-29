import type { ProjectStoryOptionsDef } from '@pgmaps/geo-toolkit/projects/storyTypes'

// Keep authored place order even if the view lists its IDs in another order.
export function storyPlaces<T extends { id: string }>(places: readonly T[], ids?: readonly string[]) {
  const visible = new Set(ids)
  return places.filter((place) => visible.has(place.id))
}

export const storyPin = { diameter: 14, border: 2, gap: 4, labelSize: 12 } as const

/** Tour numbering restarts at each tour, independent of map choice indices. */
export function tourMarker(number: number, label: string, selected: boolean) {
  return {
    number,
    selected,
    label: 'Tour stop ' + number + (label ? ': ' + label : ''),
    size: selected ? 32 : 27,
    border: 2,
  }
}

// The same intent threshold and reading position apply to web cards and native chapters.
export const READING_LINE_FRACTION = 0.35
export function chapterSwipe(dx: number, dy: number) {
  return Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5 ? (dx < 0 ? 1 : -1) : 0
}
export type ChapterBox = { top: number; bottom: number }

/** A mixed sidecar stays scrollable through every section. A linked
 * document owns its own layout even if its package has panel defaults. */
export function storyLayout(options: Partial<ProjectStoryOptionsDef> | undefined, mixed: boolean, document = false) {
  const settings = normalizeStoryOptions(options)
  const layout = document ? 'article' : settings.layout
  const sidecar = layout === 'sidecar'
  return {
    layout,
    paged: layout === 'slides' || (sidecar && settings.sidecarVariant === 'slideshow' && !mixed),
    chapters: layout === 'article' || (sidecar && settings.chapterNavigation),
    theme: sidecar ? settings.storyTheme : undefined,
    hint: layout === 'slides' ? settings.slidesSwipeHint : ('off' as const),
    panel: layout === 'panel' ? settings.mobileSheet : undefined,
    excerpt: layout === 'panel' && settings.mobilePeekSceneText,
    ticker: layout === 'panel' && settings.mobilePeekTicker,
    hideControls: !document && settings.mapControls === 'hidden',
    legend:
      document || settings.legendCollapsed === 'auto' ? ('mobile' as const) : settings.legendCollapsed === 'always',
  }
}
export type StoryLayout = ReturnType<typeof storyLayout>
export function readingChapter(boxes: readonly (ChapterBox | undefined)[], scrollTop: number, height: number) {
  const line = scrollTop + height * READING_LINE_FRACTION
  let best = -1,
    distance = Infinity
  boxes.forEach((box, i) => {
    if (!box) return
    const gap = Math.max(0, box.top - line, line - box.bottom)
    if (gap < distance) {
      best = i
      distance = gap
    }
  })
  return best
}

export function normalizeStoryOptions(value: unknown): ProjectStoryOptionsDef {
  const raw = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  return {
    layout: raw.layout === 'scrolly' || raw.layout === 'slides' || raw.layout === 'sidecar' ? raw.layout : 'panel',
    sidecarVariant:
      raw.sidecarVariant === 'floating' || raw.sidecarVariant === 'slideshow' ? raw.sidecarVariant : 'docked',
    storyTheme: raw.storyTheme === 'ink' ? 'ink' : 'paper',
    storyCover: raw.storyCover !== false,
    chapterNavigation: raw.chapterNavigation !== false,
    sectionUrl: raw.sectionUrl === true,
    narrativeSide: raw.narrativeSide === 'right' ? 'right' : 'left',
    narrativeWidth: raw.narrativeWidth === 'large' ? 'large' : 'medium',
    sceneTransition: raw.sceneTransition === 'fly' || raw.sceneTransition === 'jump' ? raw.sceneTransition : 'ease',
    sceneTransitionMs:
      typeof raw.sceneTransitionMs === 'number' && Number.isFinite(raw.sceneTransitionMs)
        ? Math.max(0, Math.min(5000, Math.round(raw.sceneTransitionMs)))
        : 1150,
    mobileSheet: raw.mobileSheet === 'collapsed' || raw.mobileSheet === 'full' ? raw.mobileSheet : 'half',
    mobilePeekSceneText: raw.mobilePeekSceneText === true,
    mobilePeekTicker: raw.mobilePeekTicker === true,
    legendCollapsed: raw.legendCollapsed === 'always' || raw.legendCollapsed === 'never' ? raw.legendCollapsed : 'auto',
    mapControls: raw.mapControls === 'hidden' ? 'hidden' : 'auto',
    cameraFit: raw.cameraFit === 'off' ? 'off' : 'auto',
    slidesSwipeHint:
      raw.slidesSwipeHint === true || raw.slidesSwipeHint === 'fullscreen'
        ? 'fullscreen'
        : raw.slidesSwipeHint === 'pane'
          ? 'pane'
          : 'off',
  }
}

export type StoryMove = { motion?: StoryMotion }
export type StoryMotion = Pick<ProjectStoryOptionsDef, 'sceneTransition' | 'sceneTransitionMs'>

/** Chapter links can fly. In-chapter actions ease to the next view. */
export function storyMotion(options: StoryMotion, action: boolean): StoryMotion {
  const { sceneTransition, sceneTransitionMs } = options
  return { sceneTransition: action && sceneTransition === 'fly' ? 'ease' : sceneTransition, sceneTransitionMs }
}
