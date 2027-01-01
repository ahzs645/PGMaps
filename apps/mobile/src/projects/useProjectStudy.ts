import { useMemo, useState } from 'react'
import { baseEdits, modelFor, type Edits } from './model'
import type { Book } from './book'
import { acceptsStudy, projectStudy } from './projectStudy'
import { presetBook, withStudyFactors } from './presets'

export function boundaryBook(original: Book, boundary?: string) {
  if (!boundary || !original.model || original.model.slug === boundary) return original
  const target = modelFor(boundary)
  if (!target?.recipe) return
  return presetBook(target.recipe, original.scenes, boundary, undefined, target)
}

export function useProjectStudy(published: Book, stored?: Edits) {
  const saved = useMemo(() => {
    if (!stored || !published.model) return
    const source = boundaryBook(published, stored.boundary)?.model
    return source && acceptsStudy(source, stored) ? stored : undefined
  }, [published, stored])
  const [edits, setEdits] = useState(saved ?? baseEdits)
  const book = useMemo(() => boundaryBook(published, edits.boundary) ?? published, [published, edits.boundary])
  const model = useMemo(
    () => book.model && projectStudy(book.model, edits.study, edits.points, edits.recipes),
    [book.model, edits.study, edits.points, edits.recipes],
  )
  const display = useMemo(() => withStudyFactors(book, model), [book, model])
  return { book: display, sourceModel: book.model, model, edits, setEdits, saved }
}
