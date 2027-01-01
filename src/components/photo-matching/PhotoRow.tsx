/**
 * The open photos as small pictures, each with a dot for what it needs. A click opens that photo where the person is.
 * The picture is the caller's: a stored thumbnail, or the working pixels (`PixelPicture`), never the whole photo, which
 * a row of would decode at full size.
 */
import { useCallback, type ReactNode } from 'react'

import { cn } from '@/lib/utils'

import { PHOTO_TONE_DOT, type PhotoStripTone } from './photoTone'

export type RowPhoto = {
  id: string
  /** The button's name. Whether it is open is `aria-pressed`. */
  label: string
  title: string
  tone: PhotoStripTone
  picture: ReactNode
  /** Drawn on the picture's corner: its number. */
  badge?: string
}

export function PhotoRow({
  photos,
  activeId,
  onOpen,
  wrap = false,
  className,
}: {
  photos: readonly RowPhoto[]
  activeId: string | null
  onOpen: (id: string) => void
  /** Rows of pictures in a sidebar, rather than one row that scrolls sideways. */
  wrap?: boolean
  className?: string
}) {
  return (
    <ol
      className={cn(wrap ? 'grid grid-cols-4 gap-1.5' : 'flex gap-1.5 overflow-x-auto py-0.5', className)}
      aria-label="Photos in the set"
    >
      {photos.map((photo) => {
        const active = photo.id === activeId
        return (
          <li key={photo.id} className={wrap ? 'min-w-0' : 'shrink-0'}>
            <button
              type="button"
              onClick={() => onOpen(photo.id)}
              aria-pressed={active}
              aria-label={photo.label}
              title={photo.title}
              className={cn(
                'relative block h-10 overflow-hidden rounded-sm border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:h-11',
                wrap ? 'w-full' : 'w-14 touch:w-16',
                active ? 'border-primary ring-2 ring-primary/40' : 'border-border hover:border-primary/60',
              )}
            >
              {photo.picture}
              {photo.badge && (
                <span className="absolute bottom-0 left-0 rounded-tr-sm bg-background/90 px-1 text-2xs text-foreground tabular-nums">
                  {photo.badge}
                </span>
              )}
              <span
                className={cn(
                  'absolute bottom-0.5 right-0.5 h-2.5 w-2.5 rounded-full ring-1 ring-background',
                  PHOTO_TONE_DOT[photo.tone],
                )}
                aria-hidden
              />
            </button>
          </li>
        )
      })}
    </ol>
  )
}

/** A photo's working pixels as a small picture. */
export function PixelPicture({ pixels, className }: { pixels: ImageData; className?: string }) {
  const draw = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      canvas?.getContext('2d')?.putImageData(pixels, 0, 0)
    },
    [pixels],
  )
  return (
    <canvas
      ref={draw}
      width={pixels.width}
      height={pixels.height}
      className={cn('h-full w-full object-cover', className)}
      aria-hidden
    />
  )
}
