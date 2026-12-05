import { LegendItem } from '@/components/ui/map-panels'
import { HAZARD_HEX_COLORS } from '@/maps/foodmap/hazard'
import { FOOD_RISK_RATINGS, type FoodRiskPoints } from '../lib/foodRiskPoints'

/**
 * Key for the restaurant points drawn while food risk is in the equation: one row per
 * hazard rating with its count. Unrated facilities are drawn grey and the food risk
 * term leaves them out, so the row says so.
 */
export function FoodRiskLegendKey({ counts }: { counts: FoodRiskPoints['counts'] }) {
  return (
    <div className="mt-2 border-t border-border pt-2">
      <div className="mb-1 text-xs font-medium text-foreground">Food facilities by hazard rating</div>
      <div className="space-y-0.5 text-xs">
        {FOOD_RISK_RATINGS.filter((rating) => rating !== 'High' || counts.High > 0).map((rating) => (
          <LegendItem
            key={rating}
            color={HAZARD_HEX_COLORS.light[rating]}
            label={rating === 'Unknown' ? 'Unrated (left out)' : rating}
            value={counts[rating].toLocaleString()}
          />
        ))}
      </div>
    </div>
  )
}
