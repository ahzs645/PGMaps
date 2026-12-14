import type { useAtlas } from './src/useAtlas'
import type { Tract } from './src/model'

export function LinkedCard(
  props: Pick<ReturnType<typeof useAtlas>, 'cam' | 'scene' | 'spot' | 'pinned' | 'control'> & {
    index: number
    tract?: Tract
    hideExpand: boolean
    focus: boolean
    expand: (index: number) => void
  },
): import('react').JSX.Element
