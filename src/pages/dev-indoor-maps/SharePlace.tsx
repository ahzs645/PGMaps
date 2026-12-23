import { lazy, Suspense, useState } from 'react'
import { Link2, QrCode } from 'lucide-react'
import { useHref } from 'react-router-dom'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { placeNumber, type OfficePlace, type WalkPlace } from './offices'
import { INDOOR_PATH } from './path'
import { placeParams } from './routeLink'

const QrDialog = lazy(() => import('./QrDialog'))

/** A place's own link, and the same as a code to print. */
export function SharePlace({ place, start }: { place: OfficePlace; start?: WalkPlace }) {
  const [open, setOpen] = useState(false)
  const page = useHref(INDOOR_PATH)
  const url = (query: URLSearchParams) => new URL(page + '?' + query, window.location.origin).href
  const name = 'number' in place ? place.number : place.name
  return (
    <div className="flex gap-1 border-t px-1 py-0.5">
      <CopyButton className={buttonVariants({ size: 'xs', variant: 'ghost' })} text={() => url(placeParams(place))}>
        <Link2 /> Copy link
      </CopyButton>
      <Button size="xs" variant="ghost" onClick={() => setOpen(true)}>
        <QrCode /> QR code
      </Button>
      {open && (
        <Suspense>
          <QrDialog
            name={name}
            file={placeNumber(place)}
            room={url(placeParams(place))}
            start={start && { url: url(placeParams(start, true)), at: start.name }}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      )}
    </div>
  )
}
