import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { Building2, Shapes } from 'lucide-react'
import { useMap } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { MapSketchDraft } from '@/components/ui/map-sketch'
import { metresPerPixel } from '@/lib/routeTools/geometry'
import { useRead } from '@/lib/state/web/hooks'
import { extent } from './alignment'
import { buildingNames } from './campusPage'
import { cameraTop } from './mobileToolbar'
import { FitButton } from './FitButton'
import { PlanBuildings, PlanLabels, PlanLegend, PlanRowLayers } from './PlanMapLayers'
import { PlanHandles } from './PlanHandles'
import { PlanPrompt } from './PlanPrompt'
import { planTitle, reshape } from './planDraft'
import { planKinds, type PlanFeature } from './planLayers'
import { buildingAt, buildingShapes, drawnRow, onCampus, planHits, planRows, planView } from './planOnMap'
import { sidesToSnap, snapPlace, type Shape } from './planOutline'
import { drawingColours } from './presentation'
import { editorLayersAtom, pickListAtom, type PickItem } from './state/editorView'
import { pathToolAtom } from './state/paths'
import { campusSiteAtom } from './state/web'
import { openMap, usePlanActions, type PlanActions } from './usePlanActions'
import { useDark } from './useDark'
import type { XY } from './walking'

const colour = drawingColours.selection
/** How near a tap has to be to a point, and a dragged corner to a side it snaps to, in pixels. */
const REACH = 16
const SNAP = 12
/** The region's maps are seen from further away than the campus. */
const FARTHEST = 3.5

/** The open map of the campus plan, and what is chosen on it with its corners to move. */
export default function PlanEditLayers({ onChoose }: { onChoose: () => void }) {
  const actions = usePlanActions()
  const { data: site } = useRead(campusSiteAtom)
  return actions.desk && site ? <Layers actions={actions} desk={actions.desk} site={site} onChoose={onChoose} /> : null
}

function Layers({
  actions,
  desk,
  site,
  onChoose,
}: {
  actions: PlanActions
  desk: NonNullable<PlanActions['desk']>
  site: Parameters<typeof buildingShapes>[0]
  onChoose: () => void
}) {
  const { tool, setTool, chosen, choose, act } = actions
  const { map, isLoaded } = useMap()
  const dark = useDark()
  const setPicks = useAtomSet(pickListAtom)
  const { outside: strength } = useAtomValue(editorLayersAtom)
  const { join } = useAtomValue(pathToolAtom)
  const { plan } = desk
  const open = openMap(tool)
  const all = useMemo(() => planRows(open, plan), [open, plan])
  const rows = useMemo(() => all.filter(({ id }) => !tool.hidden.includes(id)), [all, tool.hidden])
  const buildings = useMemo(
    () => (onCampus(open) ? buildingShapes(site, open, plan, dark ? '#4a5759' : '#dcdcdc') : undefined),
    [open, site, plan, dark],
  )
  const busy = !!tool.tap || !!tool.draw
  const metres = () => (map ? metresPerPixel(map.getCenter().lat, map.getZoom()) : 1)

  useEffect(() => {
    if (!map || !isLoaded) return
    const usual = map.getMinZoom()
    map.setMinZoom(FARTHEST)
    return () => void map.setMinZoom(usual)
  }, [map, isLoaded])
  const framing = useEffectEvent(() => planView(open, all, site))
  useEffect(() => {
    const places = framing()
    if (!map || !isLoaded || !places.length) return
    map.fitBounds(extent(places), {
      duration: 0,
      bearing: 0,
      pitch: 0,
      padding: { top: cameraTop(map.getContainer(), 70, 0.16), bottom: 30, left: 30, right: 30 },
    })
  }, [map, isLoaded, tool.map, tool.show])

  /** The sides to snap to: those of whatever else is on show. */
  const sides = useMemo(() => {
    if (!join || (!chosen && !busy)) return []
    const others = rows.flatMap(({ features }) => features.flatMap((f) => (f.id === chosen?.id ? [] : [f.shape])))
    const walls = buildings?.features.map(({ geometry }): Shape => ({ area: geometry.coordinates.flat() })) ?? []
    return sidesToSnap([...others, ...walls])
  }, [join, rows, buildings, chosen, busy])
  const snapped = (at: XY): XY => snapPlace(sides, at, SNAP * metres()) ?? at

  const itemOf = (feature: PlanFeature): PickItem => ({
    id: feature.id,
    kind: feature.name ? planKinds[feature.kind].label : feature.status === 'proposed' ? 'Proposed' : 'Existing',
    name: planTitle(feature),
    detail: feature.name && feature.status === 'proposed' ? 'Proposed' : undefined,
    icon: Shapes,
    open: () => {
      choose({ id: feature.id })
      onChoose()
    },
  })
  const click = useEffectEvent((e: MapMouseEvent) => {
    // The markers lie in the map, and so do their clicks.
    if (e.originalEvent.target !== map?.getCanvas() || tool.draw) return
    const at: XY = [e.lngLat.lng, e.lngLat.lat]
    if (tool.tap) {
      actions.put(snapped(at))
      return onChoose()
    }
    const items = planHits(rows, at, REACH * metres()).map(itemOf)
    const building = buildings && buildingAt(buildings, at)
    if (building && (!items.length || open.buildings))
      items.push({
        id: building,
        kind: 'Building ' + building,
        name: buildingNames[building] ?? 'Building ' + building,
        icon: Building2,
        open: () => {
          choose({ building })
          onChoose()
        },
      })
    setPicks(items.length > 1 ? { at, items } : undefined)
    if (items.length === 1) items[0].open()
  })
  useEffect(() => {
    if (!map || !isLoaded) return
    const tap = (e: MapMouseEvent) => click(e)
    map.on('click', tap)
    return () => void map.off('click', tap)
  }, [map, isLoaded])

  /** The chosen one as it is while a handle is dragged. It is a step for Undo only once it is let go. */
  const [held, setHeld] = useState<Shape>()
  const over = useMemo(
    () => chosen && drawnRow({ features: [held ? { ...chosen, shape: held } : chosen] }),
    [chosen, held],
  )
  const picked = buildings?.features.filter(({ properties }) => properties.id === tool.building)

  return (
    <>
      {buildings && <PlanBuildings shapes={buildings} dark={dark} strength={strength} />}
      {rows.map((row) => (
        <PlanRowLayers key={row.id} row={row} index={all.indexOf(row)} dark={dark} strength={strength} />
      ))}
      <PlanLabels rows={rows} />
      {over && (
        <>
          <MapFillLayer
            data={over.areas}
            layerOrder={30}
            fillColor={colour}
            fillOpacity={0.2}
            lineColor={colour}
            lineWidth={3}
            lineOpacity={1}
            interactive={false}
          />
          <MapLineLayer
            data={over.lines}
            layerOrder={30}
            color={colour}
            width={4}
            opacity={1}
            sourceTolerance={0}
            interactive={false}
          />
          <MapCircleLayer
            data={over.points}
            layerOrder={30}
            color="#ffffff"
            opacity={0.01}
            strokeColor={colour}
            strokeWidth={3}
            radius={13}
          />
        </>
      )}
      {!!picked?.length && (
        <MapFillLayer
          data={{ type: 'FeatureCollection', features: picked }}
          layerOrder={30}
          fillColor={colour}
          fillOpacity={0.2}
          lineColor={colour}
          lineWidth={3}
          lineOpacity={1}
          interactive={false}
        />
      )}
      {chosen && !busy && (
        <PlanHandles
          key={chosen.id}
          shape={chosen.shape}
          corner={tool.corner}
          onHold={setHeld}
          onSnap={snapped}
          onCorner={(corner) => {
            choose({ id: chosen.id, corner })
            onChoose()
          }}
          onChange={(shape, corner) => {
            setHeld(undefined)
            act({ edit: (now) => reshape(now, chosen.id, () => shape) })
            choose({ id: chosen.id, corner })
          }}
        />
      )}
      {tool.draw && (
        <MapSketchDraft
          shape={tool.draw.shape === 'area' ? 'polygon' : 'line'}
          points={tool.draw.points}
          onAdd={([lng, lat]) => actions.addPoint(snapped([lng, lat]))}
          onRemoveLast={actions.takeBack}
          onFinish={() => {
            actions.finish()
            onChoose()
          }}
          color={colour}
          testId="plan-draft"
        />
      )}
      {busy && map && (
        <PlanPrompt
          actions={actions}
          middle={() => {
            const { lng, lat } = map.getCenter()
            return snapped([lng, lat])
          }}
          onDone={onChoose}
        />
      )}
      <FitButton label="Fit this map" onClick={() => setTool((now) => ({ ...now, show: now.show + 1 }))} />
      <PlanLegend
        map={open}
        rows={all}
        hidden={tool.hidden}
        onToggle={(id) =>
          setTool((now) => ({
            ...now,
            hidden: now.hidden.includes(id) ? now.hidden.filter((other) => other !== id) : [...now.hidden, id],
          }))
        }
      />
    </>
  )
}
