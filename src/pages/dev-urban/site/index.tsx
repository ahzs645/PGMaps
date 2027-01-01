import { useEffect, useState } from 'react'
import { Circle, Focus, LocateFixed, Pentagon, RectangleHorizontal } from 'lucide-react'
import { circleCoordinates } from '@pgmaps/geo-toolkit/calculations'
import { localPoint, siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { Button } from '@/components/ui/button'
import { FormField, NumberField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { formatArea, formatLength } from '@/lib/format'
import { readGeoFile } from '@/lib/geoFileImport'
import { PlaceSearch } from '@/pages/dev-flatten/PlaceSearch'
import type { Model, Place } from '@/pages/dev-flatten/routing'
import type { LngLat, StartDraw, Study } from '../types'
import { MAX_GEOMETRY_BYTES, MAX_SIZE_M } from '../validation'
import { drawnSite, importedSite } from './geometry'

export { useDrawing } from './drawing'

interface SitePanelProps {
  study: Study
  onSite: (site: GeoJSON.Polygon) => void
  onDraw: StartDraw
  onFit: () => void
  onMapCenter: () => LngLat
}

const METHODS = [
  { label: 'Draw', value: 'draw' },
  { label: 'Size', value: 'size' },
  { label: 'Import', value: 'import' },
] as const
const SHAPES = [
  { label: 'Rectangle', value: 'rectangle', icon: RectangleHorizontal },
  { label: 'Circle', value: 'circle', icon: Circle },
] as const
const TOOLS = [...SHAPES, { label: 'Polygon', value: 'site', icon: Pentagon }] as const

function SiteImport({ onSite }: Pick<SitePanelProps, 'onSite'>) {
  const [polygon, setPolygon] = useState<GeoJSON.Polygon | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  async function read(file: File | undefined) {
    setPolygon(null)
    setError('')
    if (!file) return
    setLoading(true)
    try {
      if (file.size > MAX_GEOMETRY_BYTES) throw new Error('Choose a file of 10 MB or less.')
      const result = await readGeoFile(file)
      setPolygon(importedSite(result.collection))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to read this polygon.')
    } finally {
      setLoading(false)
    }
  }
  const apply = () => {
    if (!polygon) return
    try {
      onSite(polygon)
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to use this boundary.')
    }
  }
  return (
    <>
      <FormField
        label="Choose polygon file"
        description="One polygon in GeoJSON, KML or a zipped shapefile, or the boundary from a studio GeoJSON export. Up to 10 MB, read locally."
      >
        <input
          type="file"
          className="w-full text-xs file:mr-2 file:rounded-md file:border file:bg-secondary file:px-2 file:py-2 file:text-foreground"
          accept=".geojson,.json,.kml,.zip"
          disabled={loading}
          onChange={(event) => void read(event.target.files?.[0])}
        />
      </FormField>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      <Button
        type="button"
        size="sm"
        touchSize="default"
        className="w-full"
        disabled={!polygon || loading}
        onClick={apply}
      >
        {loading ? 'Reading file…' : 'Apply polygon'}
      </Button>
    </>
  )
}

// A changed study resets the draft dimensions. Editing a building keeps them intact.
export function SitePanel(props: SitePanelProps) {
  return <SiteEditor key={props.study.bounds.join(',')} {...props} />
}

function SiteEditor({ study, onSite, onDraw, onFit, onMapCenter }: SitePanelProps) {
  const [west, south, east, north] = study.bounds
  const origin: LngLat = [(west + east) / 2, (south + north) / 2]
  const [halfWidth, halfHeight] = localPoint(origin, [east, north])
  const [method, setMethod] = useState<(typeof METHODS)[number]['value']>('draw')
  const [shape, setShape] = useState<(typeof SHAPES)[number]['value']>('rectangle')
  const [width, setWidth] = useState(Math.max(1, Math.round(2 * halfWidth)))
  const [height, setHeight] = useState(Math.max(1, Math.round(2 * halfHeight)))
  const [radius, setRadius] = useState(Math.max(3, Math.round(Math.min(halfWidth, halfHeight))))
  const [bearing, setBearing] = useState(0)
  const [center, setCenter] = useState<LngLat>(origin)
  const [place, setPlace] = useState<Place | null>(null)
  const [model, setModel] = useState<Model | null>(null)
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    // The same cached graph also supplies the street overlay.
    import('@/pages/dev-flatten/routing')
      .then(({ loadModel }) => loadModel(true, 'pg'))
      .then((result) => {
        if (active) setModel(result)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [])

  const changeCenter = (point: LngLat, named: Place | null = null) => {
    setCenter(point)
    setPlace(named)
    setError('')
  }
  const applySize = () => {
    try {
      onSite(
        shape === 'circle'
          ? { type: 'Polygon', coordinates: [circleCoordinates(center, radius / 1000)] }
          : siteRectangle(center, width, height, bearing),
      )
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to use these dimensions.')
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span>
          <output aria-label="Study area size" className="font-semibold">
            {formatArea(study.areaM2)}
          </output>
          <span className="text-muted-foreground">
            {' '}
            · {formatLength(2 * halfWidth)} × {formatLength(2 * halfHeight)} extent
          </span>
        </span>
        <TextButton onClick={onFit}>
          <Focus className="size-3.5" />
          Fit site
        </TextButton>
      </div>
      {failed ? (
        <InlineAlert tone="warning">Place search is unavailable. Draw an area or enter its coordinates.</InlineAlert>
      ) : (
        <PlaceSearch
          label="Prince George place"
          place={place}
          model={model}
          onFocus={() => setError('')}
          onSelect={(choice) => {
            if (!choice) {
              setPlace(null)
              return
            }
            changeCenter([choice.lon, choice.lat], choice)
            setMethod('size')
          }}
        />
      )}
      <SegmentedControl label="Set study area" options={METHODS} value={method} onChange={setMethod} />
      {method === 'draw' && (
        <div className="grid grid-cols-3 gap-1.5">
          {TOOLS.map(({ value: tool, label, icon: Icon }) => (
            <Button
              key={tool}
              type="button"
              variant="outline"
              size="sm"
              className="h-auto min-w-0 flex-col gap-1 px-1 py-2"
              onClick={() => onDraw({ tool, onFinish: (points) => onSite(drawnSite(tool, points)) })}
            >
              <Icon />
              {label}
            </Button>
          ))}
        </div>
      )}
      {method === 'size' && (
        <>
          <SegmentedControl label="Study area shape" options={SHAPES} value={shape} onChange={setShape} size="sm" />
          {shape === 'rectangle' ? (
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Width" value={width} onValueChange={setWidth} min={1} max={MAX_SIZE_M} unit="m" />
              <NumberField label="Height" value={height} onValueChange={setHeight} min={1} max={MAX_SIZE_M} unit="m" />
              <NumberField
                label="Bearing"
                value={bearing}
                onValueChange={setBearing}
                min={-360}
                max={360}
                unit="° clockwise"
                fieldClassName="col-span-2"
              />
            </div>
          ) : (
            <NumberField
              label="Radius"
              value={radius}
              onValueChange={setRadius}
              min={3}
              max={MAX_SIZE_M / 2}
              unit="m"
            />
          )}
          <div className="grid grid-cols-2 gap-2">
            <NumberField
              label="Longitude"
              value={center[0]}
              onValueChange={(lng) => changeCenter([lng, center[1]])}
              min={-180}
              max={180}
              step={0.0001}
              precision={6}
            />
            <NumberField
              label="Latitude"
              value={center[1]}
              onValueChange={(lat) => changeCenter([center[0], lat])}
              min={-85}
              max={85}
              step={0.0001}
              precision={6}
            />
          </div>
          {error && <InlineAlert tone="error">{error}</InlineAlert>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TextButton onClick={() => changeCenter(onMapCenter())}>
              <LocateFixed className="size-4" />
              Use map centre
            </TextButton>
            <Button type="button" size="sm" touchSize="default" onClick={applySize}>
              Apply area
            </Button>
          </div>
        </>
      )}
      {method === 'import' && <SiteImport onSite={onSite} />}
      <p className="text-xs text-muted-foreground">Minimum 25 m². Up to {MAX_SIZE_M / 1000} km in each direction.</p>
    </div>
  )
}
