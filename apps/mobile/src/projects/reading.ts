import type { Book } from './book'

export type ReadingMode = 'peek' | 'half' | 'full'
export const compactLineHeight = 24
export const headlineInset = 4

function chapterControlsHeight(fontScale: number) {
  return Math.max(44, Math.ceil(21 * fontScale) + 8)
}

/** Leave the native title, chapter controls and a bottom inset outside the reading area. */
export function chapterBodyHeight(sheetHeight: number, fontScale: number) {
  const chrome = 76 + chapterControlsHeight(fontScale) + 24
  return Math.max(64, Math.floor(sheetHeight - chrome))
}

// Fit the measured headline up to the native medium stop. Longer titles
// scroll independently of the controls. The camera uses the same sheet height.
export function chapterPeekLayout(fontScale: number, headlineHeight: number, availableHeight: number) {
  // The chapter picker grows beyond the 44 pt arrow buttons at larger sizes.
  const controls = chapterControlsHeight(fontScale)
  const chrome = 78 + controls
  const limit = Math.max(1, Math.floor(availableHeight / 2) - 8 - chrome)
  const line = compactLineHeight * fontScale
  const inset = 2 * headlineInset
  const minimum = Math.ceil(2 * Math.max(compactLineHeight, line) + inset)
  const overflow = headlineHeight > limit
  // Stop on a complete line when a title needs its own scroll area.
  const rows = Math.floor((limit - inset) / line)
  const viewport =
    overflow && rows > 0 ? Math.ceil(rows * line + inset) : Math.min(limit, Math.max(minimum, headlineHeight))
  // Keep the arrows at the top for accessibility sizes. Basing their position
  // on measured text would move the row during layout and trigger another measure.
  return { height: chrome + viewport, viewport, overflow, line, controlsFirst: fontScale > 1.5 }
}

/** Interpret authored story layouts as native reading positions, one pane for the map and one for the text. */
export function chapterPosition(book: Book, index: number): ReadingMode {
  const { options } = book.workspace
  const scene = book.scenes[index]
  if (!scene) return 'half'
  if (
    !scene.camera &&
    !scene.visibleLayerIds.length &&
    !scene.placeIds?.length &&
    !book.views?.length &&
    !book.options?.[index]?.length
  )
    return 'full'
  if (options?.layout === 'scrolly') return 'peek'
  if (options?.layout === 'sidecar')
    return (scene.presentation ?? options.sidecarVariant) === 'floating' ? 'peek' : 'half'
  if (options?.layout === 'slides') return 'half'
  return options?.mobileSheet === 'collapsed' ? 'peek' : options?.mobileSheet === 'full' ? 'full' : 'half'
}
