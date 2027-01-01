import { ProfileCanvas } from '../ProfileCanvas'
import { DEFAULT_PROFILE, pointKey } from '../treeInspection'
import type { IsolatedPoint, TreeCrop } from '../treeIsolation'

export function ComparisonProfile({
  crop,
  assignments,
  angle,
  height,
  radius,
  picked,
  onPick,
  colour,
  minHeight,
}: {
  crop: TreeCrop
  assignments: Record<string, string>
  angle: number
  height: number
  radius: number
  picked: IsolatedPoint | null
  onPick: (p: IsolatedPoint | null) => void
  minHeight?: number
  colour?: 'height' | 'segment' | 'black'
}) {
  // Matched samples include near-ground returns below the interpolated terrain.
  const belowGround = Math.max(0, -(minHeight ?? DEFAULT_PROFILE.minHeight))
  return (
    <ProfileCanvas
      crop={crop}
      assignments={assignments}
      settings={{
        ...DEFAULT_PROFILE,
        angle,
        panY: belowGround,
        colour: colour ?? (Object.keys(assignments).length ? 'segment' : 'height'),
        minHeight: minHeight ?? DEFAULT_PROFILE.minHeight,
        maxHeight: Math.max(DEFAULT_PROFILE.maxHeight, height),
        showRejected: true,
      }}
      picked={picked ? pointKey(picked) : null}
      selected={new Set()}
      seeds={[]}
      interaction="pick"
      onPick={onPick}
      onSelection={() => {}}
      onSeed={() => {}}
      onView={() => {}}
      sharedHeight={height + belowGround}
      sharedRadius={radius}
    />
  )
}
