import { COLOR_SCALES } from '@/components/ui/map-styles'
import { useFetchData } from '@/hooks/useFetchData'
import type { MetricRecipe } from '@/maps/scorebuilder/lib/metricRecipes'
import { MAP_COLORS } from '../style'
import { destinations, educationRecipe, retailRecipe } from './model'

export const COLORS = {
  retail: COLOR_SCALES.amber[4],
  education: COLOR_SCALES.blue[3],
  stops: MAP_COLORS.stop,
  origin: MAP_COLORS.site,
}

function useDestinations(recipe: MetricRecipe | undefined, show: boolean) {
  const source = useFetchData(recipe?.sourcePath ?? null, {
    enabled: show,
    transform: (json) => destinations(json, recipe),
  })
  return recipe?.sourcePath ? source : { ...source, error: 'Missing recipe.' }
}

/** Both tools share the same cached requests, including concurrent loads.
 * Only the straight-line study needs a schedule, so GTFS stays separate. */
export function useDestinationInventory(show: boolean) {
  const retail = useDestinations(retailRecipe, show)
  const education = useDestinations(educationRecipe, show)
  const failures = [
    { label: 'Retail and services', source: retail },
    { label: 'Education', source: education },
  ].filter(({ source }) => source.error)
  return { retail: retail.data, education: education.data, loading: retail.loading || education.loading, failures }
}
