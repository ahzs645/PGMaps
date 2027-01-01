import { ReadoutGrid } from '@/components/ui/readout-grid'
import type { CatchmentChange } from '@/lib/watershed/catchments'

const area = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 4 })
const hectares = (value: number) => `${area.format(value)} ha`

/** Comparison values always refer to a single snapped outlet and common terrain grid. */
export function CatchmentComparison({ change }: { change: CatchmentChange }) {
  return (
    <div className="space-y-2 border-t pt-2" role="group" aria-label="Catchment change at the same outlet">
      <h4 className="font-medium">Drainage at the same outlet</h4>
      <ReadoutGrid
        minColumnWidth="8rem"
        items={[
          { label: 'Existing ground', value: hectares(change.existingAreaHa) },
          { label: 'Design surface', value: hectares(change.designAreaHa) },
          { label: 'Area gained', value: hectares(change.gainedHa) },
          { label: 'Area lost', value: hectares(change.lostHa) },
          { label: 'Overlap', value: `${(change.overlapFraction * 100).toFixed(1)}%` },
        ]}
      />
      <p className="text-muted-foreground">
        Overlap is the shared area divided by the combined area. The outlet stays fixed on both surfaces.
        {change.comparisonTruncated &&
          ' At least one catchment touches the sample edge or a gap. Compare a larger area before relying on the change.'}
      </p>
    </div>
  )
}
