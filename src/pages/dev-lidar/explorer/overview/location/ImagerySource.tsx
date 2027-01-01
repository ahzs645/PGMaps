import { useEffect, useState } from 'react'
import { SATELLITE_SOURCE } from '@/lib/geo/satellite'
import { imageryCitationUrl, parseImageryCitations, type ImageryCitation } from '../../../basemaps'
import type { Cloud } from '../../cloud'
import { imageryOffset, surveyDateInfo, validCaptureDate } from './imageryDates'
import { centre } from './site'

/** MapLibre's raster covering zoom uses a 512 px world and rounds to the nearest tile level. */
export function imageryLevel(zoom: number) {
  if (!Number.isFinite(zoom)) return null
  const level = Math.round(zoom + Math.log2(512 / SATELLITE_SOURCE.tileSize))
  return Math.max(0, Math.min(level, SATELLITE_SOURCE.maxzoom))
}

export function citationsAtLevel(rows: ImageryCitation[], level: number | null) {
  if (level === null) return []
  return rows
    .filter((row) => row.minLevel <= level && level <= row.maxLevel)
    .filter(
      (row, index, matches) =>
        index ===
        matches.findIndex(
          (other) => other.source === row.source && other.date === row.date && other.resolution === row.resolution,
        ),
    )
}

/** One query per public plot. Panning and zooming never send new coordinates to the metadata service. */
export function ImagerySource({
  bounds,
  level,
  cloud,
}: {
  bounds: [number, number, number, number]
  level: number | null
  cloud: Cloud
}) {
  const survey = surveyDateInfo(cloud)
  const url = survey ? imageryCitationUrl(...centre(bounds)) : null
  const [result, setResult] = useState<{ url: string; rows: ImageryCitation[] } | null>(null)
  useEffect(() => {
    if (!url) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 12000)
    let active = true
    async function load(url: string) {
      try {
        const response = await fetch(url, {
          signal: controller.signal,
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        })
        const rows = response.ok ? parseImageryCitations(await response.json()) : []
        if (active) setResult({ url, rows })
      } catch {
        if (active) setResult({ url, rows: [] })
      } finally {
        window.clearTimeout(timer)
      }
    }
    void load(url)
    return () => {
      active = false
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [url])

  if (!survey) return null
  const rows = result?.url === url ? citationsAtLevel(result.rows, level) : null
  return (
    <div role="status" className="text-2xs leading-4 [overflow-wrap:anywhere]" data-imagery-source="">
      <p className="font-medium">Esri World Imagery · Plot centre</p>
      {!rows ? (
        <p>Checking image source and date…</p>
      ) : rows.length === 0 ? (
        <p>Source unavailable · Date unknown</p>
      ) : (
        rows.map(({ source, date, resolution }) => {
          const difference = imageryOffset(date, survey.date)
          return (
            <p key={JSON.stringify([source, date, resolution])}>
              {source} · {validCaptureDate(date) ? date : 'Date unknown'}
              {resolution !== null && ' · ' + resolution + ' m pixels'}
              {difference && ' · ' + difference}
            </p>
          )
        })
      )}
      <p>
        LiDAR {survey.date} · {survey.source}
      </p>
      {(!rows?.length || rows.some((row) => !validCaptureDate(row.date))) && (
        <p>Image dates may differ from the LiDAR survey.</p>
      )}
    </div>
  )
}
