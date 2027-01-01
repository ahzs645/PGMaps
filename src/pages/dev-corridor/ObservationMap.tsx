import { useEffect, useMemo } from 'react'
import { LineLayer, TextLayer } from '@deck.gl/layers'
import { useMap } from '@/components/ui/map'
import { useDeckOverlay } from '@/components/ui/map-deck'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import type { Beam } from './transmission'
import { mcbrideLine } from './transmission'
import { detections, fittedLine, perimeter, poles, spanBearing, spanCenter } from './observationData'

interface Props {
  lidar: boolean
  index: number
  across: boolean
  sidebar: number
  showOutline: boolean
  frame: number
  select: (index: number) => void
}
function ObservedLine({ index, select }: Pick<Props, 'index' | 'select'>) {
  const { map, isLoaded } = useMap()
  const overlay = useDeckOverlay()
  useEffect(() => {
    const deck = overlay.current
    if (!deck || !isLoaded || !map) return
    let heights: number[] = []
    const refresh = () => {
      const ground = poles.map((p) => map.queryTerrainElevation([p.point[0], p.point[1]]) ?? 0)
      if (ground.every((z, i) => z === heights[i])) return
      heights = ground
      deck.setProps({
        layers: [
          new LineLayer<Beam>({
            id: 'lidar-wire-fit',
            data: fittedLine(ground, index),
            getSourcePosition: (d) => d.a,
            getTargetPosition: (d) => d.b,
            getColor: (d) => d.tint,
            getWidth: (d) => d.width,
            pickable: true,
            onClick: ({ object }) => {
              if (object) select(object.index)
            },
          }),
          // Use the same elevation samples and projection as the wire layer.
          // DOM markers can retain the pre-DEM position during an initial flight.
          new TextLayer<number>({
            id: 'lidar-endpoints',
            data: [index, index + 1],
            getPosition: (i) => [poles[i].point[0], poles[i].point[1], ground[i]],
            getText: (i) => 'P0' + (i + 1),
            getSize: 12,
            getPixelOffset: [0, 14],
            getColor: [199, 255, 242],
            background: true,
            getBackgroundColor: [14, 20, 24, 234],
            backgroundPadding: [6, 4],
            fontFamily: 'sans-serif',
            updateTriggers: { getPosition: ground },
            parameters: { depthCompare: 'always' },
          }),
        ],
      })
    }
    refresh()
    map.on('moveend', refresh)
    map.on('idle', refresh)
    return () => {
      map.off('moveend', refresh)
      map.off('idle', refresh)
    }
  }, [map, isLoaded, overlay, index, select])
  return null
}
function Hotspots({ index, select, showOutline }: Pick<Props, 'index' | 'select' | 'showOutline'>) {
  const data = useMemo(() => detections(index), [index])
  return (
    <>
      {showOutline && (
        <MapFillLayer
          data={perimeter}
          sourceKey="g30210"
          fillColor="#ff8868"
          fillOpacity={0.14}
          lineColor="#ff9277"
          lineOpacity={0.95}
          lineWidth={1.7}
        />
      )}
      <MapCircleLayer
        data={data}
        sourceKey="fire-passes"
        radius={['case', ['get', 'current'], 7, 4]}
        color={['case', ['get', 'current'], '#ffcb5f', '#de7758']}
        strokeColor="#42372b"
        strokeWidth={1.3}
        opacity={1}
        onFeatureClick={(_, __, properties) => select(Number(properties.pass))}
      />
    </>
  )
}
export function ObservationMap({ lidar, index, across, sidebar, showOutline, frame, select }: Props) {
  const { map, isLoaded } = useMap()
  const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
  const span = lidar ? index : 0
  useEffect(() => {
    if (!map || !isLoaded) return
    const view = map
    const focus = (resize = false) => {
      const { clientWidth, clientHeight } = view.getContainer()
      const width = clientWidth - sidebar
      const scale = Math.min(width / 950, clientHeight / 710)
      // Keep the southern tip of the perimeter above the timeline and attribution.
      const fireScale = Math.min(width / 950, (clientHeight - 215) / 765)
      const close = view.getZoom() > 16
      view.stop().flyTo({
        center: lidar ? spanCenter(span) : [-120.102, 53.308],
        bearing: lidar ? spanBearing(span) + (across ? 90 : 25) : -12,
        pitch: lidar ? (across ? 48 : 58) : 28,
        zoom: lidar
          ? Math.min(18.7, (across ? 17.95 : 18.32) + Math.log2(Math.max(0.39, scale)))
          : 12.2 + Math.log2(Math.max(0.32, fireScale)),
        padding: { top: lidar ? 100 : 85, bottom: Math.min(clientHeight * 0.26, 150), left: 14, right: sidebar },
        duration: reduce || resize ? 0 : close && lidar ? 1050 : 2200,
        curve: 1.32,
      })
    }
    focus()
    const resize = () => focus(true)
    view.on('resize', resize)
    return () => {
      view.off('resize', resize)
    }
  }, [map, isLoaded, lidar, span, sidebar, across, frame, reduce])
  return (
    <>
      <MapLineLayer
        data={mcbrideLine.centreline}
        sourceKey="reference-route"
        color="#ffe4a2"
        width={2.4}
        dashArray={[3, 2]}
        opacity={0.9}
        interactive={false}
      />
      {lidar ? (
        <ObservedLine index={index} select={select} />
      ) : (
        <Hotspots index={index} select={select} showOutline={showOutline} />
      )}
    </>
  )
}
