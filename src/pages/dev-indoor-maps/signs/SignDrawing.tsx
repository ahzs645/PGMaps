import { memo, useMemo } from 'react'
import { cn } from '@/lib/utils'
import type { SignDesign } from './signArt'
import { drawingOf, faceBox } from './signSvg'

/** A sign as a small picture. One on a post shows only its plates. */
export const SignDrawing = memo(function SignDrawing({
  design,
  says,
  className,
}: {
  design: SignDesign
  says?: readonly string[]
  className?: string
}) {
  const { box, parts } = useMemo(() => {
    const drawing = drawingOf(design, says)
    return design.post === undefined ? drawing : { ...drawing, box: faceBox(design, says) }
  }, [design, says])
  return (
    <svg viewBox={box.join(' ')} className={cn('block', className)} role="img" aria-label={design.name}>
      {parts.map(({ d, fill }, i) => (
        <path key={i} d={d} fill={fill} />
      ))}
    </svg>
  )
})
