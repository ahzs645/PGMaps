import { useState } from 'react'
import { useMediaQuery } from '@/hooks/useMediaQuery'

type Size = { small: boolean; large: boolean }
type Choice = Partial<Record<'map' | 'scene', Size>>

// Keep the picture clear of northern route markers on small maps. Opening
// or hiding it there must not resize a driver's picture back in the scene.
export function useClipSize(onMap: boolean, src: string) {
  const compact = useMediaQuery('(max-width: 1040px), (max-height: 625px)')
  const [choice, setChoice] = useState<{ src: string; sizes: Choice }>({ src, sizes: {} })
  const mode = onMap ? 'map' : 'scene'
  const sizes = choice.src === src ? choice.sizes : {}
  const size = sizes[mode] ?? { small: onMap && compact, large: false }
  const set = (next: Size) => setChoice({ src, sizes: { ...sizes, [mode]: next } })
  return {
    ...size,
    hide: () => set({ ...size, small: true }),
    show: () => set({ ...size, small: false }),
    resize: () => set({ ...size, large: !size.large }),
  }
}
