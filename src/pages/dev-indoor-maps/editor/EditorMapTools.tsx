import { useEffect, useMemo } from 'react'
import { useAtom, useAtomSet, useAtomValue } from '@effect/atom-react'
import { Ruler } from 'lucide-react'
import { MapPopup, useMap } from '@/components/ui/map'
import { useMapContextMenuActions, type MapContextMenuAction } from '@/components/ui/map-context-menu'
import { MapPageKeyBindings } from '@/components/ui/map-page-keys'
import { ResultRow } from '@/components/ui/result-list'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import type { FittedTransformation } from '../../dev-georeference/transforms'
import { extent } from '../alignment'
import type { FloorPicker } from '../FloorLayers'
import { storeyName, venueFrame, venueOf, type DisplayStorey } from '../mapFloors'
import { cameraTop } from '../mobileToolbar'
import { editorMapAtom, editorRunAtom, pickListAtom } from '../state/editorView'
import type { XY } from '../walking'
import { copyText } from './copyText'
import { plainKeys } from './editorKeys'
import { metresOn, metresText } from './positions'

/** What the campus editor adds inside the map: the list under a tap, its menu and keys, and answers for the panels. */
export default function EditorMapTools({
  floors,
  fit,
  storey,
}: {
  floors: ReadonlyRef<FloorPicker>
  fit: FittedTransformation
  /** The floor on show, if one is. */
  storey?: DisplayStorey
}) {
  const { map, isLoaded } = useMap()
  const setMap = useAtomSet(editorMapAtom)
  useEffect(() => {
    if (!map || !isLoaded) return
    setMap({
      bearing: () => map.getBearing(),
      cross: () => !!map.getContainer().querySelector('[data-testid="map-keyboard-cross"]'),
      fit: (places: readonly XY[]) => {
        if (!places.length) return
        map.fitBounds(extent([...places]), {
          duration: 600,
          bearing: map.getBearing(),
          maxZoom: 20,
          padding: { top: cameraTop(map.getContainer(), 110, 0.22), bottom: 90, left: 48, right: 55 },
        })
      },
      onFloor: (at) => (storey ? { storey, metres: metresOn(venueFrame(venueOf(storey), fit), at) } : undefined),
      offFloor: (on, [x, z]) => venueFrame(venueOf(on), fit).at(x, z),
    })
    return () => setMap(undefined)
  }, [map, isLoaded, setMap, storey, fit])

  const editor = useAtomValue(editorRunAtom)
  const actions = useMemo((): MapContextMenuAction[] => {
    const under = (point: { x: number; y: number }) => {
      const spot = floors.current?.spot(point)
      return spot && { storey: spot.storey, metres: spot.at as XY }
    }
    return [
      {
        id: 'copy-metres',
        label: 'Copy the drawing’s metres',
        icon: Ruler,
        at: (point) => {
          const spot = under(point)
          return spot ? { description: storeyName(spot.storey) + ' · ' + metresText(spot) } : null
        },
        onSelect: (point) => {
          const spot = under(point)
          if (spot) void copyText(metresText(spot)).then((said) => editor?.say(said))
        },
      },
    ]
  }, [floors, editor])
  useMapContextMenuActions(actions)

  const keys = useMemo(
    () => plainKeys.map(({ key, does, request }) => ({ key, action: does, run: () => editor?.run(request) })),
    [editor],
  )
  return (
    <>
      <PickList />
      <MapPageKeyBindings group="Campus editor" keys={keys} />
    </>
  )
}

/** What a tap landed on, when it was more than one thing. */
function PickList() {
  const [list, setList] = useAtom(pickListAtom)
  const { map } = useMap()
  useEffect(() => () => setList(undefined), [setList])
  // The map has moved on: what is under the list is no longer what was tapped.
  useEffect(() => {
    if (!map || !list) return
    const close = () => setList(undefined)
    map.on('zoomstart', close)
    return () => void map.off('zoomstart', close)
  }, [map, list, setList])
  if (!list) return null
  return (
    <MapPopup
      // Another tap is another list, with its own first row.
      key={list.at.join()}
      longitude={list.at[0]}
      latitude={list.at[1]}
      // The tap that closes it may have opened the next one.
      onClose={() => setList((now) => (now === list ? undefined : now))}
      closeOnClick
      className="w-64 max-w-[80vw] p-0"
    >
      <div role="group" aria-label="Choose one" data-testid="pick-list">
        <p className="px-3 pb-1 pt-2 text-xs font-medium text-muted-foreground">Several things are here</p>
        <div className="max-h-60 overflow-y-auto">
          {list.items.map(({ id, kind, name, detail, icon: Icon, open }, i) => (
            <ResultRow
              key={kind + id}
              autoFocus={i === 0}
              leading={<Icon className="size-4" aria-hidden="true" />}
              title={name}
              subtitle={[kind, detail].filter(Boolean).join(' · ')}
              onClick={() => {
                setList(undefined)
                open()
              }}
            />
          ))}
        </div>
      </div>
    </MapPopup>
  )
}
