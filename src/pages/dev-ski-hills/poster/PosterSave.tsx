import { lazy, Suspense, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Poster } from './usePoster'

const PosterSaveForm = lazy(() => import('./PosterSaveForm'))

/** The poster's files, through the export the printed map sheets share. `poster`: null until it is painted. */
export function PosterSave({ poster, hillId, title }: { poster: Poster | null; hillId: string; title: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open && !!poster} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" className="h-auto bg-background shadow-sm" disabled={!poster}>
          <Download aria-hidden />
          Export
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3">
        <Suspense fallback={<p className="text-xs text-muted-foreground">Opening…</p>}>
          {poster && <PosterSaveForm poster={poster} hillId={hillId} title={title} />}
        </Suspense>
      </PopoverContent>
    </Popover>
  )
}
