import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Layers } from 'lucide-react'
import { useElementSize } from '@/hooks/useElementSize'
import { InlineAlert, MapGradientLegendItem, MapOverlay, MapPanelTitle } from '@/components/ui/map-panels'
import { StatGroup } from '@/components/ui/stat-group'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { BASEMAP, type Frame } from './voyage'
import { buildTerrain, DEPTH_COLORS, drawTerrain, MAX_DEPTH } from './terrain'

function Vessel() {
  return (
    <svg
      className="voyage-ship absolute left-1/2 top-[67%] h-[22%] -translate-x-1/2 -translate-y-1/2 drop-shadow-md"
      viewBox="-16 -42 32 84"
      aria-hidden="true"
    >
      <path
        fill="#071524"
        stroke="#fff"
        strokeWidth="1.5"
        d="M0 -40 Q8 -35 8 -25 L8 33 Q8 39 0 39 Q-8 39 -8 33 V-25 Q-8 -35 0 -40"
      />
      <path fill="#f36445" d="M0 -38 Q7 -33 7 -24 V33 Q0 39 -7 33 V-24 Q-7 -33 0 -38" />
      <path fill="#9c3832" stroke="#ffc599" strokeWidth=".6" d="M-5 -23 H5 V15 H-5Z M-5 -14H5 M-5 -4H5 M-5 6H5" />
      <path stroke="#ffe0ac" d="M0 -28V20" />
      <path fill="white" d="M-8 16H8V28H-8Z M-5 -30H5V-26H-5Z" />
      <path fill="#133e59" d="M-6 18H6V21H-6Z M-3 25H3V27H-3Z" />
    </svg>
  )
}

export default function Riverbed({ frame }: { frame: Frame }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [terrain, setTerrain] = useState<ReturnType<typeof buildTerrain>>()
  const { width, height } = useElementSize(canvas, { box: 'content' })
  const buffer = useMemo(() => {
    if (!width || !height) return
    const ratio = Math.min(window.devicePixelRatio, 1280 / width, 640 / height)
    return new ImageData(Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio)))
  }, [width, height])
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState<'3d' | 'plan'>('3d')
  const overhead = view === 'plan'

  useEffect(() => {
    const image = new Image()
    image.onload = () => setTerrain(buildTerrain(image))
    image.onerror = () => setFailed(true)
    image.src = BASEMAP
    return () => {
      image.onload = image.onerror = null
    }
  }, [])

  useLayoutEffect(() => {
    if (terrain && buffer) drawTerrain(canvas.current!.getContext('2d')!, buffer, terrain, frame, overhead)
  }, [frame, terrain, buffer, overhead])

  return (
    <section
      className="voyage-bed relative isolate overflow-hidden rounded-xl border bg-background"
      aria-label="Modelled riverbed"
    >
      <canvas
        ref={canvas}
        width={buffer?.width}
        height={buffer?.height}
        className="absolute inset-0 size-full"
        aria-label="Riverbed coloured by depth, facing along the vessel heading"
        role="img"
      />
      {!overhead && <div className="voyage-haze pointer-events-none absolute inset-0" />}
      {terrain ? (
        <Vessel />
      ) : (
        <div className="absolute inset-0 grid place-items-center">
          <InlineAlert loading={!failed} tone={failed ? 'error' : 'info'}>
            {failed ? 'Riverbed map unavailable' : 'Building riverbed…'}
          </InlineAlert>
        </div>
      )}
      <MapOverlay className="pointer-events-none px-2.5 py-1.5">
        <MapPanelTitle className="flex items-center gap-1.5 text-xs">
          <Layers className="size-4 text-muted-foreground" aria-hidden="true" />
          Bathymetry
        </MapPanelTitle>
      </MapOverlay>
      <SegmentedControl<'3d' | 'plan'>
        label="Riverbed perspective"
        className="absolute right-3 top-3 border shadow-sm"
        options={[
          { value: '3d', label: '3D' },
          { value: 'plan', label: 'Plan' },
        ]}
        size="sm"
        fullWidth={false}
        value={view}
        onChange={setView}
      />
      <MapOverlay position="bottom-left" className="px-2.5 py-1 sm:px-3">
        <StatGroup
          className="[container-type:normal]"
          items={[{ label: 'Charted depth', value: frame.depth.toFixed(1) + ' m' }]}
        />
      </MapOverlay>
      <MapOverlay position="bottom-right" className="w-[clamp(126px,32%,300px)] bg-background/95 px-2.5 py-2">
        <MapGradientLegendItem
          colors={DEPTH_COLORS}
          aria-label="Depth in metres below lowest astronomical tide"
          minLabel="0 m"
          maxLabel={MAX_DEPTH + ' m LAT'}
        />
      </MapOverlay>
    </section>
  )
}
