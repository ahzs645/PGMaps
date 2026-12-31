import { lazy, Suspense, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Poster, usePoster } from './usePoster'

const PosterSaveForm = lazy(() => import('./PosterSaveForm'))
const SignEditor = lazy(() => import('./SignEditor'))

interface PosterSaveProps {
  poster: Poster | null
  hillId: string
  title: string
  sign?: Pick<ReturnType<typeof usePoster>, 'original' | 'edits' | 'setEdits'>
}

/** The poster's files, through the export the printed map sheets share. `poster`: null until it is painted. */
export function PosterSave({ poster, sign, ...props }: PosterSaveProps) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  return (
    <>
      {sign && (
        <Button
          size="sm"
          variant="outline"
          className="h-auto bg-background shadow-sm"
          disabled={!poster}
          onClick={() => setEditing(true)}
        >
          Edit sign
        </Button>
      )}
      {editing && sign?.original && (
        <Suspense fallback={<span role="status">Opening…</span>}>
          <SignEditor
            hillId={props.hillId}
            original={sign.original}
            edits={sign.edits}
            onClose={() => setEditing(false)}
            onApply={(edits) => {
              sign.setEdits(edits)
              setEditing(false)
            }}
          />
        </Suspense>
      )}
      <Popover open={open && !!poster} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button size="sm" variant="outline" className="h-auto bg-background shadow-sm" disabled={!poster}>
            <Download aria-hidden />
            Export
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto p-3"
        >
          <Suspense fallback={<p className="text-xs text-muted-foreground">Opening…</p>}>
            {poster && <PosterSaveForm {...props} poster={poster} />}
          </Suspense>
        </PopoverContent>
      </Popover>
    </>
  )
}
