/** The measured ground as a small picture: raised red, sunk blue, with the outline and the point asked about. */
import { useEffect, useRef } from 'react'
import type { LandformPicture } from '@pgmaps/geo-toolkit/terrain/landform'
import { RELIEF_BLUE_RED, reliefRgba } from '@pgmaps/geo-toolkit/terrain/relief'
import { cn } from '@/lib/utils'
import { horizontalText } from './describeLandform'

/** Drawn at this many pixels a side and sized by CSS, so it is sharp on a phone's dense screen. */
const PIXELS = 320

function draw(canvas: HTMLCanvasElement, picture: LandformPicture) {
  const context = canvas.getContext('2d')
  // One canvas pixel a cell first, then enlarged; made in the canvas's own document for a popped-out panel.
  const cells = canvas.ownerDocument.createElement('canvas')
  cells.width = picture.width
  cells.height = picture.height
  const small = cells.getContext('2d')
  if (!context || !small) return
  const { relief: value, width, height, rangeMeters: range } = picture
  const image = small.createImageData(width, height)
  image.data.set(
    reliefRgba(
      { view: 'local-relief', width, height, value },
      { range: [-range, range], gamma: 1, ramp: RELIEF_BLUE_RED },
    ),
  )
  small.putImageData(image, 0, 0)

  const scale = PIXELS / Math.max(width, height)
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  context.imageSmoothingQuality = 'high'
  context.drawImage(cells, 0, 0, canvas.width, canvas.height)
  // A cell's position is its centre, half a cell in from the picture's corner.
  const at = ([col, row]: readonly [number, number]) => [(col + 0.5) * scale, (row + 0.5) * scale] as const

  // A white line under a dark one shows on red, blue and the pale middle alike.
  const twice = (line: () => void) => {
    for (const [width, color] of [
      [7, 'rgba(255, 255, 255, 0.85)'],
      [3, '#111827'],
    ] as const) {
      context.lineWidth = width
      context.strokeStyle = color
      context.beginPath()
      line()
      context.stroke()
    }
  }
  context.lineJoin = 'round'
  if (picture.outline.length > 2)
    twice(() => {
      for (const position of picture.outline) context.lineTo(...at(position))
      context.closePath()
    })
  const [x, y] = at(picture.point)
  twice(() => {
    context.moveTo(x - 9, y)
    context.lineTo(x + 9, y)
    context.moveTo(x, y - 9)
    context.lineTo(x, y + 9)
  })
}

export function LandformThumbnail({
  picture,
  label,
  className,
}: {
  picture: LandformPicture
  /** What it shows, for a screen reader. */
  label: string
  className?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (ref.current) draw(ref.current, picture)
  }, [picture])
  return (
    <figure className={cn('space-y-1', className)}>
      <canvas ref={ref} role="img" aria-label={label} className="block aspect-square w-full rounded-md border" />
      <figcaption className="text-3xs leading-4 text-muted-foreground">
        {horizontalText(picture.width * picture.cellSizeMeters, picture.cellSizeMeters)} wide, north up
      </figcaption>
    </figure>
  )
}
