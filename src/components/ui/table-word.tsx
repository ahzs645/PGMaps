import { FileText } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { Button } from '@/components/ui/button'
import { wordLayout, type WordField, type WordLayout, type WordTableOptions } from '@/lib/tableWord/layout'

const WordDialog = lazy(() => import('./table-word-dialog'))

type WordSource<Row> = {
  title: string
  rows: readonly Row[]
  fields: readonly WordField<Row>[]
  options?: WordTableOptions<Row>
}

/** Freeze the projection on open. A late map update cannot change which records are being reviewed. */
export function useWordTable() {
  const [source, setSource] = useState<{ title: string; count: number; defaults: WordLayout }>()
  function open<Row>({ title, rows, fields, options }: WordSource<Row>) {
    setSource({ title: options?.title || title, count: rows.length, defaults: wordLayout(rows, fields, options) })
  }
  const dialog = source && (
    <Suspense fallback={null}>
      <WordDialog {...source} onClose={() => setSource(undefined)} />
    </Suspense>
  )
  return { open, dialog }
}

export function TableWordButton<Row>(props: WordSource<Row>) {
  const word = useWordTable()
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        disabled={!props.rows.length}
        onClick={() => word.open(props)}
        aria-label={`Export ${props.title} to Word`}
      >
        <FileText aria-hidden />
        Word
      </Button>
      {word.dialog}
    </>
  )
}
