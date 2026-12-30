/** The open photo as large as its panel, under one line with its name. The zoom is in the picture's corner. */
import { useRef, type ReactNode } from 'react'
import { TilePane } from '@/components/ui/tiled-workspace'
import { OpenInTabButton, useOpenInTab } from '@/components/ui/viewer-toolbar'
import { ZoomPan } from '@/components/ui/zoom-pan'
import { useElementSize } from '@/hooks/useElementSize'
import { useSizeFold } from '@/hooks/useSizeFold'
import { stateOf, states, type LibraryPhoto } from '../library'

/** Narrower than this, the photo's name needs the room that the date and the button would take. */
const ROOM = 620

export function PhotoPane({
  photo,
  url,
  count,
  children,
}: {
  photo?: LibraryPhoto
  /** Its own file, or its small picture. */
  url?: string
  /** "3 of 188". */
  count?: string
  /** Shown while no photo is open. */
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(box)
  const narrow = useSizeFold(width, { foldBelow: ROOM, unfoldFrom: ROOM + 24 })
  const openInTab = useOpenInTab()
  const open = () => url && openInTab(url)
  const title = photo ? (photo.title ?? photo.name) : 'Photo'
  const about = photo && !narrow && [photo.taken, states[stateOf(photo)]]
  return (
    <TilePane
      title={title}
      aside={[...(about || []), count].filter(Boolean).join(' · ')}
      actions={
        !!url &&
        !narrow && (
          <span className="ml-2">
            <OpenInTabButton onOpen={open} />
          </span>
        )
      }
      menuActions={
        url && narrow ? [{ id: 'open', label: 'Open in a new tab', onSelect: () => void open() }] : undefined
      }
    >
      {() => (
        <div ref={box} className="relative min-h-0 flex-1 overflow-hidden rounded-md bg-muted/60">
          {photo && url ? (
            <ZoomPan label="photo" resetKey={photo.id} doubleClick keys className="absolute inset-0">
              <img
                src={url}
                alt={title}
                draggable={false}
                className="max-h-full max-w-full select-none object-contain"
              />
            </ZoomPan>
          ) : photo ? (
            <p className="p-3 text-sm">Its picture is not kept here. Add the photo file to see it.</p>
          ) : (
            children
          )}
        </div>
      )}
    </TilePane>
  )
}
