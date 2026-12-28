/** A VRI volume estimate in a few lines: the total, the density, what it covers and leaves out. */
import { DEFAULT_LOCALE } from '@/lib/format'
import { estimateDensity, type VolumeEstimate } from '@/lib/forestry/timberVolume/types'

const n0 = (v: number) => Math.round(v).toLocaleString(DEFAULT_LOCALE)
const n1 = (v: number) => v.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 1, minimumFractionDigits: 1 })

export function AreaVolumeSummary({ estimate }: { estimate: VolumeEstimate }) {
  const density = estimateDensity(estimate)
  const leftOut = estimate.excluded.reduce((s, x) => s + x.ha, 0)
  return (
    <div className="space-y-1 text-xs" data-testid="area-volume-summary">
      <p className="text-base font-semibold tabular-nums">
        {estimate.totalM3 === null ? 'No volume at this utilization' : `${n0(estimate.totalM3)} m³`}
        {density !== null && (
          <span className="ml-2 text-xs font-normal text-muted-foreground">{n0(density)} m³/ha</span>
        )}
      </p>
      <p className="text-muted-foreground">
        {n1(estimate.areaHa)} ha area · {n1(estimate.supportedHa)} ha with volume
        {leftOut > 0.05 && ` · ${n1(leftOut)} ha left out (non-treed or young)`}
        {estimate.missingHa > 0.05 && ` · ${n1(estimate.missingHa)} ha with no value`}
      </p>
      <p className="text-2xs text-muted-foreground">{estimate.definition}</p>
      {estimate.partial.map((p) => (
        <p key={p} className="text-2xs text-warning">
          {p}
        </p>
      ))}
    </div>
  )
}
