import { Button, Row, Spacer } from '@expo/ui'
import { useEffect, useState } from 'react'
import { useLiveAction } from '../components/useLiveAction'
import { Menu } from '../tools/controls'
import { SeriesChart } from '../widgets/SeriesChart'
import type { FilterChange } from './RecordResults'
import type { PaintedLayer } from './sources'

// Same rate choices as MapTimeline. The web widget itself depends on the DOM.
const rates = [0.5, 1, 2, 4]

export function RecordTimeline({
  decades,
  onFilter,
}: {
  decades: NonNullable<PaintedLayer['facets']>['decades']
  onFilter: FilterChange
}) {
  const [playing, play] = useState(false)
  const [speed, setSpeed] = useState(1)
  const end = decades.length - 1
  const index = Math.max(
    0,
    decades.findIndex((d) => d.selected),
  )
  const seek = useLiveAction((i: number) => {
    if (decades[i]) onFilter({ timelineDecade: String(decades[i].decade) })
  })
  // Advance after the previous bucket has rendered, so a slow redraw
  // cannot skip a decade or queue up updates after leaving the sheet.
  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => {
      if (index < end) seek(index + 1)
      else play(false)
    }, 1000 / rates[speed])
    return () => clearTimeout(timer)
  }, [playing, index, end, speed, seek])
  return (
    <SeriesChart
      title="Timeline"
      dates={decades.map((d) => d.decade + 's')}
      first={decades.map((d) => d.total)}
      names={['Publications']}
      unit=""
      minimum={0}
      index={index}
      onSelect={(i) => {
        play(false)
        seek(i)
      }}
      control={
        <Row alignment="center" spacing={8}>
          {end > 0 ? (
            <Button
              variant="outlined"
              label={playing ? 'Pause' : 'Play'}
              onPress={() => {
                if (!playing && index === end) seek(0)
                play(!playing)
              }}
            />
          ) : null}
          {end > 0 ? (
            <Menu title="Playback speed" options={rates.map((r) => r + '×')} value={speed} onChange={setSpeed} />
          ) : null}
          <Spacer flexible />
          <Button
            variant="text"
            label="Hide timeline"
            onPress={() => {
              play(false)
              onFilter({ timeline: '' })
            }}
          />
        </Row>
      }
    />
  )
}
