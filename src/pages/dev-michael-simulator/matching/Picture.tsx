import { useMemo } from 'react'
import type { Pixels } from '@/lib/photoMatching/skylineFit'
import { PixelPicture } from '@/components/photo-matching/PhotoRow'

export const asImageData = (pixels: Pixels) =>
  pixels instanceof ImageData ? pixels : new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height)

export function Picture({ pixels }: { pixels: Pixels }) {
  const image = useMemo(() => asImageData(pixels), [pixels])
  return <PixelPicture pixels={image} className="block object-contain" />
}
