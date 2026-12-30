import { useEffect, useMemo, useRef, useState } from 'react'
import { ScanSearch } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { MapRef } from '@/components/ui/map'
import { useRegister } from '../state/web'
import { fmt, type Point } from '../model'
import { baseline, colours, decode, inks, lostThrough, peakYear, position, sample, type Archive } from './grid'
import { corridorData } from '../../corridorData'

const overviewUrl = corridorData('resources/loss/canopy-loss.json')

export function useLoss(enabled: boolean, map: MapRef | null, year: number) {
  const register = useRegister<Archive>(enabled ? overviewUrl : null)
  const grid = useMemo(() => {
    if (!register.data) return null
    try {
      return decode(register.data)
    } catch {
      return null
    }
  }, [register.data])
  const image = useMemo(() => grid && new ImageData(colours(grid, year), grid.width, grid.height), [grid, year])
  const [centre, setCentre] = useState<Point | null>(null)
  useEffect(() => {
    if (!enabled || !map) return
    const read = () => {
      const p = map.getCenter()
      setCentre([p.lng, p.lat])
    }
    read()
    map.on('moveend', read)
    return () => {
      map.off('moveend', read)
    }
  }, [map, enabled])
  return {
    grid,
    image,
    centre,
    reading: grid && centre ? sample(grid, centre, year) : null,
    loading: register.loading,
    failed: register.error || (register.data && !grid) ? register : null,
  }
}
export type Loss = ReturnType<typeof useLoss>

function Preview({ loss, open }: { loss: Loss; open: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { grid, image, centre } = loss
  useEffect(() => {
    if (image) ref.current?.getContext('2d')?.putImageData(image, 0, 0)
  }, [image])
  if (!grid) return null
  const [x, y] = centre ? position(grid, centre) : [-1, -1]
  return (
    <button
      type="button"
      className="group relative flex min-w-0 flex-col items-center overflow-hidden rounded border bg-muted/60 text-xs"
      onClick={open}
    >
      <span className="relative block w-full">
        <canvas ref={ref} aria-hidden="true" width={grid.width} height={grid.height} className="block h-auto w-full" />
        {x >= 0 && y >= 0 && x < grid.width && y < grid.height && (
          <i
            aria-hidden="true"
            className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-black"
            style={{ left: (x / grid.width) * 100 + '%', top: (y / grid.height) * 100 + '%' }}
          />
        )}
      </span>
      <span className="w-full border-t bg-muted p-1 group-hover:text-primary">BC overview</span>
    </button>
  )
}

export const ha = (value: number) => '≈ ' + fmt(Math.round(value / 100) * 100) + ' ha'
export function LossPanel({
  loss,
  year,
  province,
  detail,
}: {
  loss: Loss
  year: number
  province: (season?: number) => void
  detail: () => void
}) {
  const { grid, reading } = loss
  return (
    <section aria-label="Satellite tree cover" className="space-y-3">
      {grid && (
        <>
          <div className="grid grid-cols-[44%_1fr] items-center gap-3">
            <Preview loss={loss} open={() => province()} />
            <div className="space-y-2">
              <div>
                <p className="rc-muted">BC above 30% · 2000</p>
                <strong className="text-success">{ha(grid.canopyHa)}</strong>
              </div>
              {year > 2000 && (
                <div>
                  <p className="rc-muted">BC loss through {year}</p>
                  <strong className="text-warning">{ha(lostThrough(grid, year))}</strong>
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button variant="outline" size="xs" onClick={() => province(2000)}>
              2000 canopy
            </Button>
            <Button variant="outline" size="xs" onClick={() => province(peakYear(grid))}>
              Peak · {peakYear(grid)}
            </Button>
            <Button variant="outline" size="xs" onClick={() => province(2025)}>
              Through 2025
            </Button>
          </div>
        </>
      )}
      <div className="space-y-1" aria-label="Loss year colours">
        <div className="flex justify-between text-xs">
          <span>
            <i className="mr-1 inline-block size-2" style={{ background: baseline }} />
            2000 cover
          </span>
          {year > 2000 && (
            <span>
              <i className="mr-1 inline-block size-2 bg-white" />
              {year} loss
            </span>
          )}
        </div>
        <div className="h-2 rounded-sm" style={{ background: 'linear-gradient(90deg, ' + inks.join(',') + ')' }} />
        <div className="rc-muted flex justify-between">
          <span>2001</span>
          <span>2013</span>
          <span>2025</span>
        </div>
      </div>
      <p className="rc-muted">
        Each BC cell shows its strongest loss year so far. Brighter cells lost a larger share. Loss can have many
        causes.
      </p>
      <div className="space-y-1 border-t pt-2">
        <div className="flex items-center justify-between gap-1">
          <strong>{reading ? fmt(reading.km) + ' km cell' : 'Map centre'}</strong>
          <Button variant="ghost" size="xs" onClick={detail} title="Zoom to the crosshair at level 12">
            <ScanSearch size={14} /> {year === 2000 ? '2025 pixels' : 'Local pixels'}
          </Button>
        </div>
        {reading ? (
          <>
            <p>Above 30% canopy in 2000 · {reading.cover}%</p>
            {year > 2000 && (
              <p>
                Lost by {year} · {reading.loss}%{reading.peak && ' · Peak ' + reading.peak}
              </p>
            )}
            <p className="rc-muted">Share of mapped land, rounded to 0.5 percentage points.</p>
          </>
        ) : grid ? (
          <p className="rc-muted">No mapped land in this cell.</p>
        ) : null}
      </div>
      <p className="rc-muted">
        Tap the map to move the crosshair. Zoom 11+ reads individual loss pixels without the 2000 canopy filter. The
        baseline stays at cell scale.
      </p>
      <p className="rc-muted">Source: Hansen/UMD/Google/USGS/NASA</p>
    </section>
  )
}
