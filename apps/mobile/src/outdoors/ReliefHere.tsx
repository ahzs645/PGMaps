import { useEffect, useMemo, useRef, useState } from 'react'
import { FieldGroup, ListItem, Picker, Slider, Text } from '@expo/ui'
import { fetch } from 'expo/fetch'
import { DEFAULT_RELIEF_LENS, type ReliefLensState } from '@/features/relief-lens/reliefLensState'
import { useLabelAnchor } from '../maps/labelAnchor'
import { fitRelief, groundNote, metresText, startRelief } from '../relief/choices'
import { GROUND_LICENCE, GROUND_WIDTHS, groundReader, type GroundWidth, type ReliefGround } from '../relief/ground'
import { groundReads } from '../relief/groundReads'
import { ReliefControls } from '../relief/ReliefControls'
import { ReliefLayer } from '../relief/ReliefLayer'
import { useRelief } from '../relief/useRelief'
import type { regionalCamera } from './regional'

const reader = groundReader(groundReads(fetch))
type Center = [lng: number, lat: number]

/** Relief of the ground round the map's centre, read once when asked: panning never downloads. */
export function useReliefHere(live: boolean) {
  const center = useRef<Center | undefined>(undefined)
  const request = useRef<AbortController | undefined>(undefined)
  const [width, setWidth] = useState<GroundWidth>(1000)
  const [place, setPlace] = useState<{ center: Center; ground: ReliefGround }>()
  const [chosen, choose] = useState<ReliefLensState>()
  const [opacity, setOpacity] = useState(DEFAULT_RELIEF_LENS.opacity * 100)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => () => request.current?.abort(), [])

  const ground = place?.ground
  const cell = ground?.cellSizeMeters
  // Until a view is chosen, each place opens on the clearest one its cells can carry.
  const state = useMemo(
    () => (cell === undefined ? undefined : chosen ? fitRelief(chosen, cell) : startRelief(cell)),
    [chosen, cell],
  )
  const picture = useRelief(ground, (live && state) || null, 'relief-here', true)
  const shown = picture.image?.subject

  const read = (at: Center | undefined, across: GroundWidth) => {
    if (!at) return
    request.current?.abort()
    const stop = new AbortController()
    request.current = stop
    setLoading(true)
    setError(undefined)
    reader.read(at, across, stop.signal).then(
      (next) => {
        if (stop.signal.aborted) return
        setLoading(false)
        setPlace({ center: at, ground: next })
        // A level set for the last place can be under or over all of this one.
        choose((last) => {
          const level = last?.waterLevel ?? null
          return last && level !== null && (level < next.lowest || level > next.highest)
            ? { ...last, waterLevel: null }
            : last
        })
      },
      (failure: unknown) => {
        if (stop.signal.aborted) return
        setLoading(false)
        setError(failure instanceof Error ? failure.message : 'Could not read the ground.')
      },
    )
  }
  return {
    center,
    width,
    setWidth: (next: GroundWidth) => {
      setWidth(next)
      if (place) read(place.center, next)
    },
    draw: () => read(center.current, width),
    remove: () => {
      request.current?.abort()
      setLoading(false)
      setError(undefined)
      setPlace(undefined)
    },
    ground,
    state,
    choose,
    opacity,
    setOpacity,
    loading,
    error,
    picture,
    caption:
      live && shown && opacity > 0
        ? 'Relief · ' + metresText(Math.round(shown.cellSizeMeters)) + ' cells · ' + shown.credit
        : null,
  }
}
export type ReliefHere = ReturnType<typeof useReliefHere>

export function ReliefHereControls({ tool }: { tool: ReliefHere }) {
  const { ground, state, picture, loading, error, width, opacity } = tool
  return (
    <FieldGroup.Section title="Ground relief">
      <ListItem testID="relief-here" onPress={loading ? undefined : tool.draw}>
        {loading ? 'Reading the ground…' : ground ? 'Draw again at the map centre' : 'Draw relief at the map centre'}
      </ListItem>
      <Picker
        testID="relief-width"
        accessibilityLabel="Width of ground"
        selectedValue={width}
        onValueChange={(next: GroundWidth) => tool.setWidth(next)}
      >
        {GROUND_WIDTHS.map((m, level) => (
          <Picker.Item key={m} value={m} label={metresText(m) + ' across · a height every ' + metresText(2 ** level)} />
        ))}
      </Picker>
      {error && <Text>{error}</Text>}
      {ground && state && (
        <>
          {ground.source === 'coarse' && (
            <Text>
              {'No laser-measured ground is published here, so this is the 30 m model over ' +
                metresText(Math.round((ground.cellSizeMeters * ground.width) / 100) * 100) +
                '.'}
            </Text>
          )}
          {ground.covered < 0.99 && (
            <Text>{'Ground covers ' + Math.round(ground.covered * 100) + '% of this picture. The rest is blank.'}</Text>
          )}
          <Text>{groundNote(ground.cellSizeMeters)}</Text>
          <ReliefControls
            cell={ground.cellSizeMeters}
            lowest={ground.lowest}
            highest={ground.highest}
            state={state}
            change={tool.choose}
            legend={picture.legend}
          />
          {picture.error ? (
            <ListItem onPress={picture.retry}>Could not draw this view · Retry</ListItem>
          ) : (
            picture.waiting && <Text>Drawing…</Text>
          )}
          <Text>{'Opacity · ' + opacity + '%'}</Text>
          <Slider testID="relief-opacity" min={0} max={100} step={5} value={opacity} onValueChange={tool.setOpacity} />
          <ListItem testID="relief-remove" onPress={tool.remove}>
            Remove relief
          </ListItem>
        </>
      )}
      <FieldGroup.SectionFooter>
        <Text>
          {'The shape of the bare ground with trees and buildings removed. Each picture downloads about 4 MB. ' +
            GROUND_LICENCE +
            '.'}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}

export function ReliefHereLayer({
  tool,
  camera,
  basemap,
}: {
  tool: ReliefHere
  camera: ReturnType<typeof regionalCamera>
  basemap: string | object
}) {
  const { center, picture, opacity } = tool
  const beforeId = useLabelAnchor(basemap)
  useEffect(
    () =>
      camera.settled((at) => {
        center.current = at
      }),
    [camera, center],
  )
  return <ReliefLayer name="relief-here" picture={picture} opacity={opacity / 100} beforeId={beforeId} />
}
