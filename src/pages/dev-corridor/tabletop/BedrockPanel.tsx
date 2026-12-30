import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { useRead } from '@/lib/state/web/hooks'
import { bedrockAt, type Bedrock } from './bedrock/grid'
import type { Grid, NodeXY } from './catalogue'
import { bedrockRead, noBedrock } from './state/bedrock'
import type { Viewpoint } from './landmarks'

const extracts = import.meta.glob<string>('./bedrock/*.json', { eager: true, import: 'default', query: '?url' })
export function useBedrock(grid: Grid | null) {
  const read = useRead(
    useMemo(
      () => (grid ? bedrockRead({ grid, url: extracts['./bedrock/' + grid.site + '.json'] }) : noBedrock),
      [grid],
    ),
  )
  const data = read.data
  const stops = useMemo<Viewpoint[]>(
    () =>
      data
        ? data.units.map((unit) => ({
            at: unit.at,
            key: 'unit-' + unit.id,
            label: unit.unit,
          }))
        : [],
    [data],
  )
  return { ...read, stops }
}

function UnitKey({ data, at }: { data: Bedrock; at?: NodeXY }) {
  const unit = at && bedrockAt(data, at)
  const legend = new Map(data.units.map(({ group, tint }) => [group, tint] as const))
  return (
    <section aria-label="Bedrock map" className="tt-bedrock">
      <div>
        {Array.from(legend, ([group, tint]) => (
          <span key={group}>
            <i style={{ backgroundColor: tint }} />
            {group}
          </span>
        ))}
        <span>BC Geological Survey · Regional mapping</span>
      </div>
      <p role="status">
        {unit ? (
          <>
            <strong>{unit.group}</strong>
            {' · '}
            {unit.unit}
          </>
        ) : at ? (
          'No supported bedrock reading here.'
        ) : (
          'Select terrain or choose a rock unit from the viewpoint list.'
        )}
      </p>
    </section>
  )
}

export function BedrockPanel({ geology, at }: { geology: ReturnType<typeof useBedrock>; at?: NodeXY }) {
  return geology.data ? (
    <UnitKey data={geology.data} at={at} />
  ) : geology.error ? (
    <div className="tt-status" role="alert">
      Bedrock unavailable. Showing elevation.
      <Button size="xs" variant="outline" onClick={geology.retry}>
        Retry bedrock
      </Button>
    </div>
  ) : (
    <p role="status" className="tt-status">
      Loading bedrock…
    </p>
  )
}
