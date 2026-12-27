import { useEffect, useMemo, useState } from 'react'
import { FieldGroup, ListItem, Picker, Slider, Switch, Text } from '@expo/ui'
import { DEFAULT_DATED_FEED, TILED_IMAGERY_FEEDS } from '@/lib/imageryFeeds'
import { captureText, imageryPlace, useImageryTimelineAt } from '@/lib/imageryFeeds/timeline'
import { useLabelAnchor } from '../maps/labelAnchor'
import { RasterFrames, useRasterFrames } from '../maps/RasterFrames'
import type { regionalCamera } from './regional'

export function useDatedImagery(live: boolean) {
  const [enabled, setEnabled] = useState(false)
  const [feed, setFeed] = useState(DEFAULT_DATED_FEED)
  const [opacity, setOpacity] = useState(100)
  const [playing, play] = useState(false)
  const [position, settle] = useState<{ lon: number; lat: number; zoom: number }>()
  const active = live && enabled
  const place = useMemo(
    () => (active && position ? imageryPlace(feed, position.lon, position.lat, position.zoom) : null),
    [active, position, feed],
  )
  const timeline = useImageryTimelineAt(feed, active, place)
  const { frame, index, buckets, setIndex } = timeline
  // Keep Landsat and Sentinel in the same two slots so both passes switch dates together.
  const request = useMemo(
    () => (frame ? { key: feed.id + '-' + frame.id, value: { ...frame, credit: feed.shortLabel } } : null),
    [feed, frame],
  )
  const frames = useRasterFrames(active, request)
  const shown = frames.find((entry) => entry.role === 'shown')
  const pending = !!shown && shown.key !== request?.key
  const count = buckets.length
  useEffect(() => {
    if (!active || !playing || pending || count < 2) return
    const timer = setTimeout(() => setIndex((index + 1) % count), feed.playbackMs)
    return () => clearTimeout(timer)
  }, [active, playing, pending, count, feed, index, setIndex])
  return {
    enabled,
    setEnabled,
    active,
    feed,
    setFeed,
    opacity,
    setOpacity,
    playing,
    play,
    settle,
    timeline,
    frames,
    pending,
    shown: shown?.value.date,
    caption: active && shown && opacity > 0 ? shown.value.credit + ' · ' + shown.value.date : null,
  }
}
type Imagery = ReturnType<typeof useDatedImagery>

export function DatedImageryControls({ state }: { state: Imagery }) {
  const { enabled, setEnabled, timeline, feed, setFeed, playing, play, opacity, setOpacity, pending, shown } = state
  const { frame, buckets, index, setIndex } = timeline
  const captured = captureText(timeline.capture)
  const dates = buckets.length
  return (
    <FieldGroup.Section title="Imagery by date">
      <Switch
        testID="dated-imagery"
        label="Historical and daily imagery"
        value={enabled}
        onValueChange={(on) => {
          play(false)
          setEnabled(on)
        }}
      />
      {enabled && (
        <>
          <Picker
            testID="imagery-source"
            accessibilityLabel="Imagery source"
            selectedValue={feed.id}
            onValueChange={(id: string) => {
              play(false)
              setFeed(TILED_IMAGERY_FEEDS.find((f) => f.id === id) ?? feed)
            }}
          >
            {TILED_IMAGERY_FEEDS.map((f) => (
              <Picker.Item key={f.id} value={f.id} label={f.label} />
            ))}
          </Picker>
          {timeline.error ? (
            <ListItem onPress={timeline.retry}>{timeline.error + ' · Retry'}</ListItem>
          ) : !frame ? (
            <Text>{feed.loadingText}</Text>
          ) : (
            <>
              <Picker
                testID="imagery-date"
                accessibilityLabel={feed.dateMeaning}
                selectedValue={index}
                onValueChange={(i: number) => {
                  play(false)
                  setIndex(i)
                }}
              >
                {buckets.map((b, i) => (
                  <Picker.Item key={b.key} value={i} label={b.label} />
                ))}
              </Picker>
              {dates > 1 && (
                <>
                  <Slider
                    testID="imagery-time"
                    min={0}
                    max={dates - 1}
                    step={1}
                    value={index}
                    onValueChange={(value) => {
                      play(false)
                      setIndex(Math.round(value))
                    }}
                  />
                  <ListItem testID="imagery-play" onPress={() => play(!playing)}>
                    {playing ? 'Pause imagery' : 'Play ' + dates + ' ' + feed.frameNoun.many}
                  </ListItem>
                </>
              )}
              {feed.changesLabel && (
                <Switch label={feed.changesLabel} value={timeline.localOnly} onValueChange={timeline.setLocalOnly} />
              )}
              {timeline.localChecking && <Text>Checking for changes here…</Text>}
              {timeline.localError && <ListItem onPress={timeline.retryLocal}>Check local changes again</ListItem>}
              {pending ? (
                <Text>{'Loading… Showing ' + shown}</Text>
              ) : (
                captured && <Text>{[captured.text, captured.detail].filter(Boolean).join(' · ')}</Text>
              )}
              <Text>{'Opacity · ' + opacity + '%'}</Text>
              <Slider testID="imagery-opacity" min={0} max={100} step={5} value={opacity} onValueChange={setOpacity} />
            </>
          )}
          <FieldGroup.SectionFooter>
            <Text>{feed.description}</Text>
          </FieldGroup.SectionFooter>
        </>
      )}
    </FieldGroup.Section>
  )
}

export function DatedImageryLayers({
  state,
  camera,
  basemap,
}: {
  state: Imagery
  camera: ReturnType<typeof regionalCamera>
  basemap: string | object
}) {
  const { active, settle, frames, opacity } = state
  const beforeId = useLabelAnchor(basemap)
  useEffect(
    () => (active ? camera.settled(([lon, lat], zoom) => settle({ lon, lat, zoom })) : undefined),
    [camera, active, settle],
  )
  return (
    <>
      {frames.flatMap((entry) =>
        entry.value.layers.map((layer, i) => (
          <RasterFrames
            key={entry.slot + '-' + i}
            name={'dated-imagery-' + i}
            frames={[entry]}
            enabled={active}
            template={(value) => value.layers[i]?.tiles}
            opacity={opacity / 100}
            beforeId={beforeId}
            tileSize={layer.tileSize ?? 256}
            maxZoom={layer.maxZoom}
            attribution={layer.attribution ?? ''}
          />
        )),
      )}
    </>
  )
}
