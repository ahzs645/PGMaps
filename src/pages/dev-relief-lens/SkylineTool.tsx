/**
 * The skyline from a place: how high the ground stands round the whole circle, which summits show over it,
 * what ground is hidden, and the Sun, Moon and stars of any date against it.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Crosshair, Eye, MapPin } from 'lucide-react'
import { julianDayFromMs, type DiscLimb } from '@pgmaps/geo-toolkit/calculations/ancient-sky'
import { REFRACTION_CHOICES, seenGroundRgba, skylineAt, skylineLines } from '@pgmaps/geo-toolkit/terrain/skyline'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import { MapImageLayer, MapLineLayer } from '@/components/ui/map-layers'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { MapToolCard } from '@/components/ui/map-tool-card'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useIsMobile } from '@/hooks/useIsMobile'
import { SkyControls } from '@/features/relief-lens/sky/SkyControls'
import { SkyDome } from '@/features/relief-lens/sky/SkyDome'
import { SkyOverlay } from '@/features/relief-lens/sky/SkyOverlay'
import { DEFAULT_SKY_SHOW, momentAt, skyAt, sunClock, type SkyShow } from '@/features/relief-lens/sky/skyState'
import {
  PEAKS_CREDIT,
  SkylineChart,
  usePeaks,
  useSkyline,
  type SkylineChartScales,
} from '@/features/relief-lens/skyline'

type Place = { lng: number; lat: number }

const RANGES = [
  { value: '25', label: '25 km' },
  { value: '100', label: '100 km' },
  { value: '200', label: '200 km' },
] as const
/** Ground out of sight, over the relief. */
const HIDDEN = [30, 41, 59, 120] as const
const SKYLINE_COLOR = '#db2777'

export function useSkylineTool() {
  const [observer, setObserver] = useState<Place | null>(null)
  const [picking, setPicking] = useState(false)
  const [eyeMeters, setEyeMeters] = useState(1.6)
  const [range, setRange] = useState<string>('100')
  const [refraction, setRefraction] = useState(0.13)
  const [shade, setShade] = useState(true)
  const [bearing, setBearing] = useState<number | null>(null)
  const [retry, setRetry] = useState(0)
  const [showSky, setShowSky] = useState(true)
  const [chosenMoment, setMoment] = useState(() => momentAt(julianDayFromMs(Date.now()), sunClock(-123)))
  const [limb, setLimb] = useState<DiscLimb>('gleam')
  const [show, setShow] = useState<SkyShow>(DEFAULT_SKY_SHOW)

  const open = observer !== null
  const rangeKm = Number(range)
  const { peaks, error: peaksError } = usePeaks({ observer, rangeKm, enabled: open })
  const run = useSkyline({ observer, eyeMeters, rangeKm, refraction, enabled: open, peaks, retry })
  const { skyline } = run
  const horizonAt = useMemo(
    () =>
      skyline
        ? (at: number) => {
            const { altitude } = skylineAt(skyline, at)
            return Number.isFinite(altitude) ? altitude : 0
          }
        : undefined,
    [skyline],
  )
  const sky = useMemo(
    () => observer && skyAt(chosenMoment, { latitude: observer.lat, longitude: observer.lng }),
    [chosenMoment, observer],
  )
  const standAt = useCallback((place: Place) => {
    setObserver(place)
    setPicking(false)
  }, [])
  const close = useCallback(() => {
    setObserver(null)
    setPicking(false)
    setBearing(null)
  }, [])
  return {
    ...{ observer, open, standAt, close, picking, setPicking, eyeMeters, setEyeMeters, range, setRange },
    ...{ refraction, setRefraction, shade, setShade, bearing, setBearing, run, peaksError },
    ...{ sky, setMoment, limb, setLimb, show, setShow, showSky, setShowSky, horizonAt },
    again: useCallback(() => setRetry((count) => count + 1), []),
  }
}
export type SkylineTool = ReturnType<typeof useSkylineTool>

function Overlay({ tool, scales }: { tool: SkylineTool; scales: SkylineChartScales }) {
  const { x, y, left, right, bottom, minAltitude, maxAltitude } = scales
  const scale = useMemo(
    () => ({ x, y, left, width: right, height: bottom, minAltitude, maxAltitude }),
    [x, y, left, right, bottom, minAltitude, maxAltitude],
  )
  return tool.sky && <SkyOverlay scale={scale} sky={tool.sky} show={tool.show} skyline={tool.horizonAt} />
}

const SKY_ALTITUDES = [0, 30] as const

/** Over the map. */
export function SkylinePanel({ tool }: { tool: SkylineTool }) {
  const mobile = useIsMobile()
  const { run, sky, showSky } = tool
  const { skyline, status, error, stale, peaks } = run
  const seen = peaks.filter(({ status: of }) => of !== 'hidden').length
  return (
    <MapToolCard
      placeClassName="left-10 right-4 top-4"
      sheet={{ id: 'relief-skyline', subtitle: 'From the eye on the map', height: skyline ? 340 : 170 }}
      title="Skyline"
      icon={Eye}
      aria-label="Skyline"
      data-testid="skyline-panel"
      help="Worked out from bare ground, the Earth’s curve and the bend of light through the air. Trees and buildings are not counted, so the real skyline can stand higher."
      onClose={tool.close}
      closeLabel="Close skyline"
      status={status === 'loading' ? (skyline ? 'Reading the far ground…' : 'Reading the ground…') : undefined}
    >
      {error && (
        <InlineAlert tone="warning">
          {error}{' '}
          <Button size="xs" variant="outline" onClick={tool.again}>
            Try again
          </Button>
        </InlineAlert>
      )}
      {tool.peaksError && <p className="text-muted-foreground">Mountain names could not be read.</p>}
      {skyline && (
        <>
          <SkylineChart
            skyline={skyline}
            peaks={peaks}
            stale={stale}
            bearing={tool.bearing}
            onBearingChange={tool.setBearing}
            overlay={showSky && sky ? (scales) => <Overlay tool={tool} scales={scales} /> : undefined}
            includeAltitudes={showSky ? SKY_ALTITUDES : undefined}
            height={mobile ? 180 : 210}
          />
          <p className="text-2xs text-muted-foreground">
            {peaks.length > 0 && `${seen} of ${peaks.length} named summits show some of their top. `}
            <a className="underline" href={PEAKS_CREDIT.sourceHref} target="_blank" rel="noreferrer">
              {PEAKS_CREDIT.text}
            </a>
          </p>
        </>
      )}
    </MapToolCard>
  )
}

/** In the sidebar while the tool is open. */
export function SkylineSection({ tool, lensCenter }: { tool: SkylineTool; lensCenter: Place | null }) {
  const { sky } = tool
  return (
    <SidebarSection title="Skyline and sky" className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" aria-pressed={tool.picking} onClick={() => tool.setPicking(!tool.picking)}>
          <MapPin size={14} /> {tool.picking ? 'Click the map…' : 'Pick a place'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!lensCenter}
          onClick={() => lensCenter && tool.standAt(lensCenter)}
        >
          <Crosshair size={14} /> Stand here
        </Button>
      </div>
      <NumericRangeField
        label="Eye height"
        value={tool.eyeMeters}
        min={0.5}
        max={50}
        step={0.1}
        display={`${tool.eyeMeters.toFixed(1)} m`}
        onChange={tool.setEyeMeters}
      />
      <SegmentedControl label="How far to look" options={[...RANGES]} value={tool.range} onChange={tool.setRange} />
      <SelectField
        label="Bend of light"
        value={String(tool.refraction)}
        onChange={(event) => tool.setRefraction(Number(event.target.value))}
      >
        {REFRACTION_CHOICES.map((k) => (
          <option key={k} value={k}>
            {k === 0 ? 'None (straight lines)' : k === 0.25 ? 'Strong (cold, still air)' : 'Usual'}
          </option>
        ))}
      </SelectField>
      <ToggleRow label="Shade ground out of sight" active={tool.shade} onClick={() => tool.setShade(!tool.shade)} />
      <ToggleRow label="Sun, Moon and stars" active={tool.showSky} onClick={() => tool.setShowSky(!tool.showSky)} />
      {tool.showSky && sky && <SkyDome sky={sky} show={tool.show} skyline={tool.horizonAt} />}
      {tool.showSky && sky && (
        <SkyControls
          sky={sky}
          onMoment={tool.setMoment}
          limb={tool.limb}
          onLimb={tool.setLimb}
          show={tool.show}
          onShow={tool.setShow}
          skyline={tool.horizonAt}
        />
      )}
    </SidebarSection>
  )
}

/** Inside a `<Map>`: the base map and the lens's both take it. */
export function SkylineLayers({ tool, dot = false }: { tool: SkylineTool; dot?: boolean }) {
  const { observer, shade, bearing } = tool
  const { skyline } = tool.run
  const rings = useMemo(
    () =>
      skyline && shade
        ? skyline.seenGround.map((ring) => {
            const [west, south, east, north] = ring.bounds
            return {
              image: new ImageData(
                seenGroundRgba(ring, { hidden: HIDDEN }) as Uint8ClampedArray<ArrayBuffer>,
                ring.width,
                ring.height,
              ),
              coordinates: [
                [west, north],
                [east, north],
                [east, south],
                [west, south],
              ] as [[number, number], [number, number], [number, number], [number, number]],
            }
          })
        : [],
    [skyline, shade],
  )
  const lines = useMemo(() => (skyline ? (skylineLines(skyline) as GeoJSON.FeatureCollection) : null), [skyline])
  const ray = useMemo((): GeoJSON.FeatureCollection | null => {
    if (!skyline || bearing === null) return null
    const { lng, lat } = skylineAt(skyline, bearing)
    if (!Number.isFinite(lng)) return null
    const coordinates = [
      [skyline.observer.lng, skyline.observer.lat],
      [lng, lat],
    ]
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } }],
    }
  }, [skyline, bearing])
  return (
    <>
      {rings.map((ring, index) => (
        <MapImageLayer key={index} resampling="nearest" {...ring} />
      ))}
      {lines && (
        <MapLineLayer
          data={lines}
          color={SKYLINE_COLOR}
          width={2.5}
          opacity={0.95}
          interactive={false}
          layerOrder={110}
        />
      )}
      {ray && (
        <MapLineLayer
          data={ray}
          color={SKYLINE_COLOR}
          width={1.5}
          dashArray={[3, 2]}
          interactive={false}
          layerOrder={111}
        />
      )}
      {observer && (
        <MapMarker
          longitude={observer.lng}
          latitude={observer.lat}
          draggable={!dot}
          onDragEnd={({ lng, lat }) => tool.standAt({ lng, lat })}
        >
          <MarkerContent>
            <div
              className="grid size-7 place-items-center rounded-full border-2 border-white bg-pink-600 text-white shadow-md"
              data-testid={dot ? undefined : 'skyline-observer'}
            >
              <Eye size={14} />
            </div>
          </MarkerContent>
        </MapMarker>
      )}
    </>
  )
}

/** Escape puts the picking down. */
export function usePickingEscape({ picking, setPicking }: Pick<SkylineTool, 'picking' | 'setPicking'>) {
  useEffect(() => {
    if (!picking) return
    const key = (event: KeyboardEvent) => event.key === 'Escape' && setPicking(false)
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [picking, setPicking])
}
