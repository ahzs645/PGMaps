import { Link } from 'react-router-dom'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import type { AreaScores } from '@/lib/areaMeasures/areaScores'
import { formatNumber } from '@/lib/format'

const LAB = '/score-builder'
const LINK = 'underline underline-offset-2 hover:text-foreground'

type Props = {
  index: AreaScores | null
  /** People in areas the index has no score for. */
  without: number
  working: boolean
  failed: boolean
  onLow: (low: boolean) => void
  onClear: () => void
}

/** Whose rides count for more in the build order: everyone's alike, or by an index from the Index Lab. */
export function IndexChoice({ index, without, working, failed, onLow, onClear }: Props) {
  if (!index)
    return (
      <p className="mt-2 text-xs leading-5 text-muted-foreground">
        Everyone counts the same. To count some areas for more,{' '}
        <Link to={`${LAB}?src=census&level=da`} className={LINK}>
          make an index in the Index Lab
        </Link>{' '}
        and choose “Order cycle links by this index” above its list of regions.
      </p>
    )
  return (
    <div className="mt-3 space-y-2 border-l-2 border-primary pl-3">
      <p className="text-xs font-medium">People count by “{index.title}”</p>
      <SegmentedControl
        label="Who counts for more"
        size="sm"
        value={index.low ? 'low' : 'high'}
        options={[
          { value: 'high', label: 'High scores' },
          { value: 'low', label: 'Low scores' },
        ]}
        onChange={(value) => onLow(value === 'low')}
      />
      <p className="text-xs leading-5 text-muted-foreground">
        Someone in an area scoring {index.low ? 20 : 80} counts for 0.8 of a person, by{' '}
        {index.level === 'da' ? 'dissemination area' : 'census block'}.
        {without > 0 && ` ${formatNumber(without)} people live where the index has no score, and do not count.`}
      </p>
      {failed && (
        <InlineAlert tone="warning">The links could not be ordered by it. This is the usual order.</InlineAlert>
      )}
      {working && <p className="text-xs text-muted-foreground">Working out the order…</p>}
      <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        <Link to={`${LAB}?${index.lab || 'src=census&level=da'}`} className={LINK}>
          Open the index
        </Link>
        <TextButton onClick={onClear}>Count everyone the same</TextButton>
      </p>
    </div>
  )
}
