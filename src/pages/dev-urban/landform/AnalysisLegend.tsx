import { ScaleLegend } from '@pgmaps/geo-toolkit/ui/scale-legend'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, KeyValueRows, LegendItem } from '@/components/ui/map-panels'
import { formatMeasure, formatNumber, formatPercent } from '@/lib/format'
import { NO_STORAGE, POSITIONS, storageMeasure, type PositionSettings, type TerrainAnalysis } from './analysis'
import { flowArea } from './drainage'

const radii = [1, 2, 5, 10, 25, 50, 100, 150, 200, 300, 500, 1000, 2000, 5000, 10000]

export function AnalysisLegend({
  layer,
  coveredCells,
  onPosition,
}: {
  layer: TerrainAnalysis
  coveredCells: number
  onPosition: (position: PositionSettings) => void
}) {
  if (layer.kind === 'storage') {
    const { areaM2, volumeM3, maxDepthM } = layer
    return (
      <>
        <KeyValueRows
          rows={[
            { label: 'Depression storage', value: storageMeasure(volumeM3, 'm³') },
            { label: 'Depression area', value: flowArea(areaM2) },
            { label: 'Maximum depth', value: storageMeasure(maxDepthM) },
          ]}
        />
        {maxDepthM > 0 ? (
          <>
            <ScaleLegend
              legend={layer.legend}
              showMissing={false}
              formatValue={(n) =>
                formatNumber(n, { maximumSignificantDigits: 3, notation: n < 0.001 ? 'scientific' : 'standard' })
              }
            />
            <LegendItem color={NO_STORAGE} label="No storage · 0 m" />
          </>
        ) : (
          <InlineAlert>
            No closed depressions on this preview grid. A finer source may reveal smaller hollows.
          </InlineAlert>
        )}
        <p className="leading-5 text-muted-foreground">
          This estimates static capacity up to each spill level. Water can escape through edges and gaps, including
          diagonally. Interpolation can create or hide depressions. This excludes rain, infiltration and drains.
        </p>
      </>
    )
  }

  const { radiusM, thresholdM, counts } = layer
  const valid = counts.ridge + counts.neutral + counts.hollow
  const threshold = formatMeasure(thresholdM, 'm', { maximumFractionDigits: 2 })
  return (
    <>
      <p className="leading-5 text-muted-foreground">
        Ridges and hollows mark cells above or below the mean elevation of their neighbours within the radius.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <SelectField
          label="Search radius"
          value={radiusM}
          onChange={(event) => onPosition({ thresholdM, radiusM: Number(event.target.value) })}
        >
          {radii.map((r) => (
            <option key={r} value={r} disabled={r < layer.minRadius}>
              {formatMeasure(r, 'm')}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Relief threshold"
          value={thresholdM}
          onChange={(event) => onPosition({ radiusM, thresholdM: Number(event.target.value) })}
        >
          {[0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10].map((t) => (
            <option key={t} value={t}>
              {formatMeasure(t, 'm', { maximumFractionDigits: 2 })}
            </option>
          ))}
        </SelectField>
      </div>
      {valid > 0 ? (
        <>
          <div className="space-y-1">
            <LegendItem
              color={POSITIONS.ridge.color}
              label={`Ridge ≥ +${threshold} · ${formatPercent(counts.ridge / valid)}`}
            />
            <LegendItem
              color={POSITIONS.neutral.color}
              label={`Near mean · ${formatPercent(counts.neutral / valid)}`}
            />
            <LegendItem
              color={POSITIONS.hollow.color}
              label={`Hollow ≤ −${threshold} · ${formatPercent(counts.hollow / valid)}`}
            />
          </div>
          <p className="text-muted-foreground">
            {formatPercent(valid / coveredCells)} of sampled cells have a full neighbourhood. Shares exclude edges and
            gaps. Small gaps are bridged from the ground around them.
          </p>
        </>
      ) : (
        <InlineAlert>
          {radiusM < layer.minRadius
            ? 'Choose a radius at least as large as the source and preview spacing.'
            : 'No full neighbourhoods. Try a smaller radius or a larger site.'}
        </InlineAlert>
      )}
    </>
  )
}
