import { useSearchParams } from 'react-router-dom'
import type { Cell } from './inventory'
import { headroom } from './recovery'

export function HybridGuide({ cell }: { cell?: Cell }) {
  const [params] = useSearchParams()
  const estimate = cell?.summary?.values.stems
  return (
    <details open={params.get('guide') === 'hybrid' || undefined} className="border-t px-3 py-2 text-xs">
      <summary className="cursor-pointer py-1.5 text-muted-foreground hover:text-foreground">
        How the hybrid inventory works
      </summary>
      <div className="mt-2 max-w-prose space-y-3 pb-2 leading-relaxed">
        <p>
          A tall crown can hide several smaller trees. One broad crown can also have several peaks. Counting dots alone
          can miss stems or count branches twice.
        </p>
        <p>
          <strong>Area-based inventory (ABA)</strong> measures canopy cover and the distribution of heights across each
          400 m² cell. This describes the whole patch, even where individual crowns overlap.
        </p>
        <p>
          <strong>Individual tree crowns (ITC)</strong> give us visible peaks, their heights and crown areas. Select a
          dot in Find more trees to inspect its location.
        </p>
        <p>
          <strong>Hybrid</strong> uses both sets of measurements to weight similar plots among 130 BC field plots. Those
          plots include trees hidden from above. Their measured stems help estimate the number of live standing trees
          over 10 m, timber volume, aboveground biomass and carbon for the area.
        </p>
        <div className="space-y-1 rounded-md bg-muted/60 p-3 tabular-nums">
          {cell && estimate != null ? (
            <>
              <strong>Selected cell · {cell.id}</strong>
              <p>
                {estimate.toFixed(1)} estimated stems · {cell.trees.length} original crowns
              </p>
              <p>The search allows up to {Math.floor(headroom(cell))} extra dots using the unrounded estimate.</p>
            </>
          ) : cell ? (
            <p>Cell {cell.id} has no hybrid estimate. The search adds no review dots here.</p>
          ) : (
            <>
              <strong>Quesnel example · H024</strong>
              <p>
                27.9 estimated stems − 19 original crowns ≈ 8.9. Only whole stems count for the search limit, so PGMaps
                can show up to 8 extra dots. The decimal comes from averaging field plots.
              </p>
            </>
          )}
          <p>Each extra dot needs a separate LiDAR peak. The search can return fewer dots or none.</p>
        </div>
        <p>
          <strong>Use the hybrid for area totals and the dots to check locations.</strong> The estimates overlap. Adding
          the review dots to the total would count trees twice. A peak still needs field confirmation.
        </p>
        <p>
          On 90 of 130 BC plots, the hybrid gave a closer estimate of biomass from field measurements than summing the
          original crowns did. Mean absolute error fell from 71.85 to 42.61 dry tonnes per hectare. This test cannot
          establish which stem belongs to a crown.
        </p>
      </div>
    </details>
  )
}
