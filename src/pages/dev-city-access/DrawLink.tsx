import { useMemo } from 'react'
import { PencilLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import type { MapSketchController } from '@/components/ui/map-sketch'
import { MapToolCard } from '@/components/ui/map-tool-card'
import { useFetchData } from '@/hooks/useFetchData'
import { openNetwork } from '@/lib/cityAccess/drawnLink'
import type { BuildGoal, CityAccess, LonLat, RideNetwork } from '@/lib/cityAccess/types'
import { withBase } from '@/lib/dataUrl'
import { formatNumber } from '@/lib/format'

type Props = {
  city: CityAccess
  goal: BuildGoal
  /** How many of the plan's links are already built. */
  built: number
  sketch: MapSketchController
  onClose: () => void
}
type Lines = GeoJSON.FeatureCollection<GeoJSON.LineString>

const tenth = (share: number) => `${(share * 100).toFixed(1)}%`

export function DrawLink({ city, goal, built, sketch, onClose }: Props) {
  // Read once someone asks to draw: the calm streets, and the lines of the plan's own links.
  const { data: network, error } = useFetchData<RideNetwork>(withBase(`/data/city-access/${city.city}-rides.json`))
  const { data: links, error: noLinks } = useFetchData<Lines>(withBase(`/data/city-access/${city.city}-links.geojson`))
  const failed = error || noLinks
  const tryLink = useMemo(() => network && openNetwork(network, city), [network, city])
  const { mode, points } = sketch.state
  const drawn = useMemo(() => {
    if (!tryLink || !links || mode !== 'complete') return null
    return tryLink(
      goal.id,
      goal.steps.slice(0, built).map(({ link }) => links.features[link].geometry.coordinates as LonLat[]),
      points as LonLat[],
    )
  }, [tryLink, links, mode, points, goal, built])
  const next = goal.steps[built]
  const nextKm = next && next.km - (goal.steps[built - 1]?.km ?? 0)
  const against = drawn && next ? drawn.gain / drawn.km / (next.gain / nextKm) : 0
  return (
    <MapToolCard
      placeClassName="left-10 top-4 w-[min(22rem,calc(100%-1rem))]"
      sheet={{ id: 'city-access-draw', height: drawn ? 360 : 200 }}
      title="Try your own link"
      icon={PencilLine}
      aria-label="Try your own link"
      help="Draw a calm cycle link that is not in the plan. It is judged by the same rules as the plan’s links, and joins the streets within 25 m of the line. Over a river it counts as a new bridge."
      onClose={onClose}
      closeLabel="Close your own link"
      hint={
        mode === 'drawing'
          ? points.length === 0
            ? 'Pick where the link starts, at a street.'
            : 'Add points along it. Double-click, or press Finish, to end it.'
          : undefined
      }
      status={!(network && links) && !failed ? 'Reading the streets…' : undefined}
      actions={
        mode === 'drawing' ? (
          <Button size="xs" disabled={!sketch.canFinish} onClick={sketch.finish}>
            Finish
          </Button>
        ) : (
          <Button size="xs" variant="outline" onClick={() => sketch.start('line')}>
            Draw another
          </Button>
        )
      }
    >
      {failed && <InlineAlert tone="warning">The streets could not be loaded.</InlineAlert>}
      {drawn && drawn.meets < 2 && (
        <InlineAlert tone="warning">It has to meet the streets in at least two places.</InlineAlert>
      )}
      {drawn && drawn.meets >= 2 && (
        <>
          <KeyValueRows
            variant="grid"
            rows={[
              { label: 'Length', value: `${drawn.km.toFixed(2)} km` },
              { label: 'Save a minute or more', value: `${formatNumber(Math.round(drawn.people))} people` },
              { label: 'Calm rides in time without it', value: tenth(drawn.before) },
              { label: 'And with it', value: tenth(drawn.after) },
            ]}
          />
          <p className="text-xs leading-5 text-muted-foreground">
            Judged by “{goal.label}”, with {built ? `the first ${built} links of the plan` : 'nothing else'} built.{' '}
            {drawn.gain === 0
              ? 'It makes no calm ride shorter.'
              : next &&
                `A kilometre of it does ${against >= 0.1 ? `${against.toFixed(1)} times` : 'under a tenth of'} what a kilometre of the plan’s next link does (${city.links.links[next.link].name}).`}
          </p>
        </>
      )}
    </MapToolCard>
  )
}
