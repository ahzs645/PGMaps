import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { TextButton } from '@/components/ui/text-button'
import type { RadarVolume } from '../radar-volume/types'
import { loadRelief, reliefElevation, type Relief } from './ground'
import { hasTerrainProfile, terrainDatum, terrainMetres, terrainProfile } from './profile'
import { columnReading, sectionCaption, sectionGrid, sectionImage, sliceReading } from './section'
import { clamp, type StormSettings } from './types'
import { cellCenter, isEstimated, voxelHeightKm } from './volume'

const PROFILE_HEIGHT = 42

function TerrainStrip({
  metres,
  low,
  high,
  reference,
}: {
  metres: number[]
  low: number
  high: number
  reference: number
}) {
  const length = metres.length
  const points = metres.map((value, i) => i + 0.5 + ',' + (high - value).toFixed(2)).join(' ')
  const line = '0,' + (high - metres[0]) + ' ' + points + ' ' + length + ',' + (high - metres[length - 1])
  const antenna = high - reference
  return (
    <svg
      aria-hidden="true"
      className="mt-1 block w-full rounded bg-background text-emerald-700 ring-1 ring-border dark:text-emerald-300"
      height={PROFILE_HEIGHT}
      viewBox={`0 0 ${length} ${high - low}`}
      preserveAspectRatio="none"
    >
      <polygon points={`0,${high - low} ${line} ${length},${high - low}`} fill="currentColor" opacity={0.25} />
      <polyline points={line} fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      <line
        x1={0}
        x2={length}
        y1={antenna}
        y2={antenna}
        className="text-foreground"
        stroke="currentColor"
        strokeDasharray="4 4"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

/** MRMS shares the terrain datum. Leave below-grid elevations outside the plot. */
function TerrainLine({ volume, metres, height }: { volume: RadarVolume; metres: number[]; height: number }) {
  let path = ''
  let gap = true
  for (let i = 0; i < metres.length; i++) {
    const value = metres[i]
    if (!Number.isFinite(value)) {
      gap = true
      continue
    }
    path += (gap ? 'M' : 'L') + (i + 0.5) + ',' + Math.round(volume.topKm * 1000 - value)
    gap = false
  }
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 w-full overflow-hidden rounded"
      height={height}
      viewBox={`0 0 ${metres.length} ${(volume.topKm - volume.bottomKm) * 1000}`}
      preserveAspectRatio="none"
    >
      <path d={path} fill="none" stroke="#051827" strokeWidth={3.5} vectorEffect="non-scaling-stroke" />
      <path d={path} fill="none" stroke="#f8c764" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function SectionPlot({ volume, settings }: { volume: RadarVolume; settings: StormSettings }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const plot = useRef<HTMLDivElement>(null)
  const readout = useRef<HTMLOutputElement>(null)
  const [cursor, setCursor] = useState<{ col: number; row: number } | null>(null)
  const selected = cursor !== null
  // On phones the panel can end exactly at the plot. Reveal the first reading
  // once, leaving subsequent arrow movements, replay changes and page scroll alone.
  useLayoutEffect(() => {
    if (!selected || !plot.current || !readout.current || !window.matchMedia('(max-width: 839px)').matches) return
    const panel = plot.current.closest<HTMLElement>('.ws-scroll')
    if (!panel) return
    plot.current.focus({ preventScroll: true })
    const bounds = panel.getBoundingClientRect()
    const overflow = readout.current.getBoundingClientRect().bottom + 6 - bounds.bottom
    const room = plot.current.getBoundingClientRect().top - 6 - bounds.top
    if (overflow > 0 && room > 0) panel.scrollTop += Math.min(overflow, room)
  }, [selected])
  const { width, height, voxel } = sectionGrid(volume, settings)
  const horizontal = settings.section === 'level'
  const ns = settings.section === 'ns'
  const clouds = isEstimated(volume) && settings.style === 'cloud'
  const humidity = !!volume.atmosphere
  const levels = volume.sourceLevelsKm
  const verticalSample = humidity || !!levels
  const movableRow = horizontal || verticalSample
  const paired = settings.cloudTops && volume.companion
  const cloudNote = useId()
  const title = humidity
    ? 'Relative humidity'
    : volume.satellite
      ? 'Cloud-top'
      : clouds
        ? 'Forecast cloud and echo'
        : 'Reflectivity'
  const index = cursor ? voxel(cursor.col, cursor.row) : null
  const reading = index == null ? null : columnReading(volume, index, settings)
  const eligible = (ns || settings.section === 'ew') && hasTerrainProfile(volume)
  const [dem, setDem] = useState<Relief | null | undefined>(reliefElevation)
  useEffect(() => {
    if (!eligible || dem !== undefined) return
    let cancelled = false
    void loadRelief(volume).then(
      () => {
        if (!cancelled) setDem(reliefElevation())
      },
      () => {
        if (!cancelled) setDem(null)
      },
    )
    return () => {
      cancelled = true
    }
  }, [eligible, dem, volume])
  const reference = terrainDatum(volume)
  const coastal = volume.site === 'KTBW' && !!volume.terrain && volume.antennaMetres != null
  // Fixed across each low-relief replay so sliding the cut never rescales the ground.
  const [low, high] = coastal ? [0, 120] : [250, 550]
  const etopo = volume.terrain && terrainProfile(volume, settings, volume.terrain)
  const terrain = coastal ? etopo : eligible && dem ? terrainProfile(volume, settings, dem) : undefined
  const line = volume.datum === 'asl' && etopo
  const point = (humidity || volume.terrain) && index != null ? cellCenter(volume, index) : undefined
  const ground = point ? terrainMetres(volume, point[0], point[1]) : cursor ? terrain?.[cursor.col] : undefined
  const aboveGround =
    ground != null && reading?.peakIndex != null
      ? voxelHeightKm(volume, reading.peakIndex) + (reference - ground) / 1000
      : undefined
  const plotHeight = horizontal ? 160 : verticalSample ? 116 : 92
  const select = (col: number, row: number) =>
    setCursor({
      col: clamp(Math.floor(col), 0, width - 1),
      row: movableRow ? clamp(Math.floor(row), 0, height - 1) : 0,
    })
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const { width, height, rgba } = sectionImage(volume, settings)
    ctx.canvas.width = width
    ctx.canvas.height = height
    ctx.putImageData(new ImageData(rgba, width, height), 0, 0)
  }, [volume, settings])
  return (
    <figure className="space-y-1 text-[11px] text-muted-foreground">
      <div className="flex gap-2">
        <div className="text-right tabular-nums">
          <div className="flex flex-col justify-between" style={{ height: plotHeight }}>
            <span>{horizontal ? 'N' : (levels?.[volume.depth - 1] ?? volume.topKm) + ' km'}</span>
            <span>{horizontal ? 'S' : (levels?.[0] ?? volume.bottomKm) + ' km'}</span>
          </div>
          {terrain && (
            <div className="mt-1 flex flex-col justify-between" style={{ height: PROFILE_HEIGHT }}>
              <span>{high} m</span>
              <span>{low} m</span>
            </div>
          )}
        </div>
        <div
          ref={plot}
          role="button"
          tabIndex={0}
          className="relative min-w-0 flex-1 cursor-crosshair rounded focus-visible:ring-2 focus-visible:ring-cyan-300"
          aria-describedby={clouds || humidity || levels || paired ? cloudNote : undefined}
          aria-label={
            title +
            ' slice at ' +
            sectionCaption(volume, settings) +
            (etopo ? ' with NOAA ETOPO elevations' : terrain ? ' with USGS ground elevations' : '') +
            '. Press Enter to inspect the centre. Use the arrow keys to move and Escape to clear.'
          }
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            if (!event.detail) return select(width / 2, height / 2)
            select(((event.clientX - box.left) * width) / box.width, ((event.clientY - box.top) * height) / box.height)
          }}
          onKeyDown={(event) => {
            const { col, row } = cursor ?? { col: width / 2, row: height / 2 }
            const key = event.key
            if (key === 'Enter' || key === ' ') select(width / 2, height / 2)
            else if (key === 'ArrowLeft' || key === 'ArrowRight') select(col + (key === 'ArrowLeft' ? -1 : 1), row)
            else if (movableRow && (key === 'ArrowUp' || key === 'ArrowDown'))
              select(col, row + (key === 'ArrowUp' ? -1 : 1))
            else if (key === 'Escape' && cursor) setCursor(null)
            else return
            event.preventDefault()
            event.stopPropagation()
          }}
        >
          <canvas
            ref={canvas}
            className="block w-full rounded bg-background ring-1 ring-border [image-rendering:pixelated]"
            style={{ height: plotHeight }}
          />
          {terrain && <TerrainStrip metres={terrain} low={low} high={high} reference={reference} />}
          {line && <TerrainLine volume={volume} metres={line} height={plotHeight} />}
          {cursor && (
            <>
              <span
                className="pointer-events-none absolute inset-y-0 border-l border-white shadow-[1px_0_#062130]"
                style={{ left: ((cursor.col + 0.5) / width) * 100 + '%' }}
              />
              {movableRow && (
                <span
                  className="pointer-events-none absolute inset-x-0 border-t border-white shadow-[0_1px_#062130]"
                  style={{ top: ((cursor.row + 0.5) / height) * 100 + '%' }}
                />
              )}
            </>
          )}
        </div>
      </div>
      <figcaption className="space-y-1">
        <div className="flex justify-between">
          <span>{ns ? 'S' : 'W'}</span>
          <span>
            {humidity
              ? 'RH ≥ ' + settings.humidityThreshold + '%'
              : volume.satellite
                ? 'Tops ≥ ' + settings.minimumTopKm + ' km ASL'
                : (isEstimated(volume) ? 'Estimated ' : '') + 'dBZ ≥ ' + settings.threshold}
          </span>
          <span>{ns ? 'N' : 'E'}</span>
        </div>
        {reading || clouds || humidity || levels ? (
          <div className="flex items-start justify-between gap-1">
            <output ref={readout} className="tabular-nums" aria-atomic="true">
              {reading?.cover && <span className="block text-foreground">{reading.cover}</span>}
              {verticalSample &&
                index != null &&
                (reading?.peakIndex == null ||
                  voxelHeightKm(volume, index) !== voxelHeightKm(volume, reading.peakIndex)) && (
                  <span className="block text-foreground">{sliceReading(volume, index)}</span>
                )}
              {reading?.lines.map((line) => (
                <span className="block text-foreground" key={line}>
                  {line}
                </span>
              ))}
              {ground != null && (
                <span className="block">
                  {humidity ? 'Model terrain' : 'Ground'} ≈ {Math.round(ground)} m ASL
                </span>
              )}
              {aboveGround != null && (
                <span className="block">
                  {aboveGround < 0
                    ? 'Peak below mapped terrain'
                    : 'Peak ≈ ' + aboveGround.toFixed(1) + ' km above ground'}
                </span>
              )}
              {reading?.location}
            </output>
            {reading && (
              <TextButton
                aria-label="Clear selected column"
                onClick={() => {
                  plot.current?.focus({ preventScroll: true })
                  setCursor(null)
                }}
              >
                Clear
              </TextButton>
            )}
          </div>
        ) : (
          <p>
            {volume.satellite
              ? 'Select a location to read its cloud top.'
              : 'Select a point to inspect the full column.'}
          </p>
        )}
        {clouds && (
          <p id={cloudNote}>
            Grey shows forecast clouds at illustrative heights. Colours show estimated echoes. Select a column for model
            cloud cover by layer.
          </p>
        )}
        {humidity && (
          <p id={cloudNote}>
            Model humidity in % at heights relative to sea level. Green marks model terrain. Select a cell for its
            humidity and column peak.
          </p>
        )}
        {levels && (
          <p id={cloudNote}>
            {line && 'Gold traces NOAA ETOPO 2022 terrain within the radar height range. '}
            Heights above sea level. Select a cell for the nearest native radar level and column peak.
          </p>
        )}
        {paired && (
          <p id={cloudNote}>
            {!horizontal && 'White marks cloud tops within the radar height range. '}
            Radar heights are above the {volume.site} antenna. {paired.site} heights are above sea level.
          </p>
        )}
        {terrain && (
          <p>
            {coastal ? 'NOAA ETOPO 2022' : 'USGS 3DEP'} terrain in metres above sea level. Radar axis in km above the{' '}
            {volume.site} antenna (dashed, ≈{reference} m ASL). {coastal && 'Water is shown at sea level.'}
          </p>
        )}
        {eligible && dem === null && <p>USGS terrain unavailable. Radar heights are relative to the antenna.</p>}
      </figcaption>
    </figure>
  )
}
