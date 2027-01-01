import type { GroundCoverage } from '@pgmaps/geo-toolkit/point-clouds/survey'
import { KeyValueRows, MapSwatch } from '@/components/ui/map-panels'
import { formatNumber } from '@/lib/format'
import { GROUND_CLASSES } from '@/lib/lidar/groundClasses'

/** Each caller labels the extent its counts cover, including the missing cells. */
export function GroundCoverageRows({ coverage, colors }: { coverage: GroundCoverage; colors?: readonly string[] }) {
  return (
    <KeyValueRows
      variant="divided"
      valueClassName="tabular-nums"
      rows={[coverage.measured, coverage.interpolated, coverage.missing].map(({ cells, percent }, i) => ({
        label: (
          <span className="flex items-center gap-1.5">
            {colors && <MapSwatch color={colors[i]} />}
            {GROUND_CLASSES[i]}
          </span>
        ),
        value: (
          <>
            {percent.toFixed(2)}%
            {cells !== null && <span className="text-muted-foreground"> · {formatNumber(cells)} cells</span>}
          </>
        ),
      }))}
    />
  )
}
