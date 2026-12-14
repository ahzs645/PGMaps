import type { useAtlas } from './src/useAtlas'
import type { Tract } from './src/model'
import type { LegendProps } from './src/drawing'

export function LinkedCard(
  props: Pick<ReturnType<typeof useAtlas>, 'cam' | 'scene' | 'spot' | 'pinned' | 'control'> & {
    index: number
    Legend?: import('react').ComponentType<LegendProps>
    tract?: Tract
    hideExpand: boolean
    focus: boolean
    expand: (index: number) => void
  },
): import('react').JSX.Element
