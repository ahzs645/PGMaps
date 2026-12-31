import type { DocumentArchive } from '../offline/storyMedia'
import type { Book } from './book'
import type { ProjectSceneInteractionDef } from '@pgmaps/geo-toolkit/projects/storyTypes'
import type { StoryChapter } from '@/lib/mapApps/insights'
import {
  storyLayout,
  type StoryLayout,
  READING_LINE_FRACTION,
  readingChapter,
  type ChapterBox,
} from '@/lib/mapApps/storyNavigation'

export type ReadingMode = 'half' | 'full'
export type ReadingPosition = { chapters: StoryChapter[]; index: number; offset: number; step?: number }
export type SceneAction = (chapter: number, choice: number, follow?: boolean) => void

/** The article and the native chart both follow the authored scene link.
 * Prefer stable IDs for translated stories. Older packages link by label. */
export function storyLinks(scenes: Book['scenes'], interaction: ProjectSceneInteractionDef) {
  return interaction.items.flatMap((item) => {
    const chapter = scenes.findIndex((s) =>
      item.sceneId != null ? s.id === item.sceneId : s.label === item.sceneLabel,
    )
    return chapter < 0 ? [] : [{ ...item, chapter }]
  })
}

/** A map stays on screen through the whole accompanying paragraph or tour stop.
 * At the end even the last short step can become active. */
export function readingChoice(tops: readonly number[], y: number, height: number, contentHeight: number) {
  const line = y > 0 && y + height >= contentHeight - 1 ? contentHeight : y + height * READING_LINE_FRACTION
  let choice = -1
  tops.forEach((top, i) => {
    if (top <= line && (choice === -1 || top > tops[choice])) choice = i
  })
  return choice
}

/** Stops are keyed by map choice, not array position. A comparison uses
 * two choices but has only one paragraph in the article. */
export function storyStops(book: Book | DocumentArchive | undefined, chapter: number) {
  const places = book && ('places' in book ? book.places : book.workspace.places)
  return (book?.steps?.[chapter] ?? []).flatMap((step) => {
    if (step.type !== 'text' || step.follow == null) return []
    const option = book?.options?.[chapter]?.[step.follow]
    if (!option) return []
    const place = step.tourId && places?.find((p) => option.scene.placeIds?.includes(p.id))
    return [
      {
        choice: step.follow,
        label: option.label,
        tourId: step.tourId,
        number: step.stopNumber,
        point: place ? place.coordinates : undefined,
      },
    ]
  })
}

export type StoryStop = ReturnType<typeof storyStops>[number]
export type StoryTour = { chapter: number; stops: StoryStop[]; choice: number; jump(choice: number): void }

/** A single chapter can include several independent tours and a map
 * comparison. Each tour owns its pins and starts numbering at one. */
export function stopGroup(stops: StoryStop[], choice: number) {
  const selected = stops.find((s) => s.choice === choice) ?? stops[0]
  return stops.filter((s) => s.tourId === selected?.tourId)
}

/** Standalone comparisons belong to the whole scene. In a linked
 * document each pair follows its own paragraph. Manual sides stay solo. */
export function storyPair(book: Book, index: number, choice: number) {
  if (choice === 0 && book.scenes[index]?.comparison && !book.steps?.[index]?.length) return 0
  for (const step of book.steps?.[index] ?? []) {
    if (step.type === 'text' && step.follow === choice && step.pair != null) return step.pair
  }
}

/** The web reading line chooses the chapter. A chapter's own map stops use
 * local positions, even when the first heading is still below the reader. */
export function storyPosition(
  boxes: readonly (ChapterBox | undefined)[],
  anchors: readonly (readonly number[] | undefined)[],
  scrollTop: number,
  height: number,
  contentHeight: number,
) {
  if (height <= 0 || contentHeight <= 0) return
  const y = Math.max(0, Math.min(scrollTop, contentHeight - height))
  const index = readingChapter(boxes, y, height)
  const box = boxes[index]
  if (!box) return
  const offset = y - box.top
  const tops = anchors[index]
  const choice = tops ? readingChoice(tops, offset, height, contentHeight - box.top) : -1
  return { index, offset, choice }
}

/** Keep the map and article in place even across text-only introductions,
 * handoffs to a slideshow and short closing chapters. */
export function storyOpeningMode(book: Book): ReadingMode {
  return book.workspace.map || book.workspace.layers.length || book.scenes.some((s) => s.camera || s.placeIds?.length)
    ? 'half'
    : 'full'
}

export type PanelHeight = NonNullable<StoryLayout['panel']>
const article = storyLayout(undefined, false, true)

/** The same bounds drive scrolling, camera fitting, comparisons and controls.
 * The overlay leaves the entire map behind the article. A fully expanded
 * sheet keeps the last half-height framing until its map is visible again. */
export function storyViewport(
  height: number,
  safeTop: number,
  mapOnly: boolean,
  tools: boolean,
  authored: StoryLayout & { articleOnly?: boolean } = article,
  continuous = false,
  detent: PanelHeight | undefined = authored.panel,
  safeBottom = 0,
  slideHeight = 0,
) {
  const articleOnly = !!authored.articleOnly
  const mode = articleOnly ? { ...article, theme: authored.theme } : continuous ? article : authored
  const toolbar = 48
  const tabs = 44
  const header = toolbar + (mapOnly || !mode.chapters ? 0 : tabs)
  const top = safeTop + header
  const readingTop = safeTop + toolbar + (mode.chapters ? tabs : 0)
  const available = height - readingTop
  const compact = mode.excerpt ? 144 : 82
  const half = Math.round((height - safeTop) / 2)
  const overlay = mode.layout === 'scrolly'
  // Like the mobile website, fit the tallest slide once. Long text can
  // scroll inside the reader without resizing the map at each step.
  const slidePanel = slideHeight
    ? Math.min(Math.round(available * 0.58), Math.max(200, slideHeight + 48 + safeBottom))
    : Math.round(available * 0.56)
  const storyBottom = overlay
    ? height
    : mode.panel
      ? detent === 'collapsed'
        ? height - compact - safeBottom
        : half
      : mode.layout === 'sidecar'
        ? readingTop + Math.round(available * 0.38)
        : mode.paged
          ? height - slidePanel
          : readingTop + Math.round(Math.min(320, Math.max(198, available * 0.32)))
  const bottom = mapOnly ? (tools ? half : height) : storyBottom
  return {
    toolbar,
    tabs,
    header,
    top,
    bottom,
    compact,
    detent,
    mode,
    continuous,
    authored,
    overlay,
    articleOnly,
    articleTop: articleOnly ? top : overlay ? readingTop + 58 : storyBottom,
    stopBottom: height - bottom + (mapOnly ? safeBottom : 0) + 6,
  }
}
