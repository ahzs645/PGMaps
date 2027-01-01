import { storySelection, type StoryLocation } from '@/lib/mapApps/links'
import type { Book } from './book'

type Bookmark = { index: number; step?: number; choice?: number }

/** Resolve only ids present in this revision. A stop has two destinations:
 * a paragraph for the reader and, when available, an initial map view. */
export function storyStart(book?: Book, target?: StoryLocation): Bookmark | undefined {
  if (!book || !target) return
  if (target.section && book.sectionIds) {
    const index = book.sectionIds.indexOf(target.section)
    if (index >= 0 && book.scenes[index]) return { index }
    for (const [i, steps] of (book.steps ?? []).entries()) {
      const step = steps.findIndex((s) => s.type === 'text' && s.sectionId === target.section)
      const anchor = steps[step]
      if (anchor?.type === 'text') return { index: i, step, choice: anchor.follow }
    }
  } else if (target.scene) {
    const index = book.scenes.findIndex((s) => s.id === target.scene)
    if (index >= 0) return { index }
  }
}

export function storyAddress(book: Book, index: number, step?: number, lang?: string) {
  const anchor = step != null ? book.steps?.[index]?.[step] : undefined
  const section = (anchor?.type === 'text' && anchor.sectionId) || book.sectionIds?.[index]
  return storySelection({ section, scene: book.scenes[index]?.id, lang })
}
