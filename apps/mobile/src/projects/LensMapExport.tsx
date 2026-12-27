import { gradientStop } from '../maps/gradientStop'
import { FieldGroup, ListItem, RNHostView } from '@expo/ui'
import { useEffect, useRef, useState } from 'react'
import { Alert, PixelRatio, View } from 'react-native'
import Svg, { Defs, Image as MapImage, LinearGradient, Rect, Stop, Text as SvgText } from 'react-native-svg'
import { toByteArray } from 'base64-js'
import { correlationImageLegend, densityImageLegend, type MapImageOptions } from '@/lib/mapApps/labMapImage'
import { labExportDetails } from '@/maps/scorebuilder/lib/labs'
import type { Workspace } from '../maps/useMapWorkspace'
import type { ToolProps } from '../tools/registry'
import { shareTable } from '../features/map/shareTable'
import { prepareLabImage, type LabReport } from './labExport'
import { renderLabPdf } from './labPdf'
import { lensExport } from './modelAnalysis'
import { RowContent } from '../components/native/RowContent'

type Artwork = ReturnType<typeof prepareLabImage>

/** MapLibre captures the map; native SVG draws the shared title, attribution
 * and key. Wait for the image itself before serialising the composed view. */
function ImageWriter({
  image,
  finish,
  failed,
}: {
  image: Artwork
  finish: (png: Uint8Array) => void
  failed: (error: unknown) => void
}) {
  const ref = useRef<Svg>(null)
  const started = useRef(false)
  const { width, height, marks, uri } = image
  useEffect(() => {
    const id = setTimeout(() => failed(Error('The map image was not ready. Please try again.')), 20000)
    return () => clearTimeout(id)
  }, [failed])
  function loaded() {
    if (started.current) return
    started.current = true
    requestAnimationFrame(() => {
      try {
        ref.current?.toDataURL(
          (text) => {
            if (!ref.current) return
            try {
              const png = toByteArray(text.replace(/^data:image\/png;base64,/, '').replace(/\s/g, ''))
              if (png[0] !== 137 || png[1] !== 80) throw Error('The image was not a PNG.')
              finish(png)
            } catch (error) {
              failed(error)
            }
          },
          { width: Math.round(width), height: Math.round(height) },
        )
      } catch (error) {
        failed(error)
      }
    })
  }
  return (
    <RNHostView matchContents={{ vertical: true }}>
      {/* iOS draws toDataURL using the mounted SVG bounds. Keep it full size
          and scale only its preview in the list. */}
      <View style={{ height: (96 * height) / width, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width, height, transform: [{ scale: 96 / width }] }}>
          <Svg width={width} height={height} viewBox={'0 0 ' + width + ' ' + height} ref={ref}>
            {marks.map((mark, i) => {
              if (mark.kind === 'text')
                return (
                  <SvgText
                    key={i}
                    x={mark.x}
                    y={mark.y}
                    textAnchor={mark.align === 'right' ? 'end' : 'start'}
                    fill={mark.color}
                    fontSize={Math.min(mark.size, mark.width / (Math.max(mark.value.length, 1) * 0.56))}
                    fontWeight={mark.bold ? '600' : '400'}
                  >
                    {mark.value}
                  </SvgText>
                )
              const box = { x: mark.x, y: mark.y, width: mark.width, height: mark.height }
              if (mark.kind === 'map') return <MapImage key={i} {...box} href={{ uri }} onLoad={loaded} />
              if (mark.kind === 'fill') return <Rect key={i} {...box} fill={mark.color} />
              return <Rect key={i} {...box} fill="url(#lab-colors)" />
            })}
            {marks.map((mark, i) =>
              mark.kind === 'gradient' ? (
                <Defs key={i}>
                  <LinearGradient id="lab-colors" x1="0%" y1="0%" x2="100%" y2="0%">
                    {mark.colors.map((color, j) => (
                      <Stop key={j} offset={j / Math.max(1, mark.colors.length - 1)} {...gradientStop(color)} />
                    ))}
                  </LinearGradient>
                </Defs>
              ) : null,
            )}
          </Svg>
        </View>
      </View>
    </RNHostView>
  )
}

export function LabMapExports({
  host,
  options,
  report,
  table,
  polygons,
  disabled,
}: {
  host: ToolProps
  options: MapImageOptions
  report?: () => LabReport
  table: (format: 'csv' | 'geojson') => { name: string; data: string }
  polygons: boolean
  disabled?: boolean
}) {
  type Format = 'png' | 'pdf' | 'csv' | 'geojson'
  const [busy, setBusy] = useState<Format>()
  const [request, setRequest] = useState<{ image: Artwork; done: (png: Uint8Array) => void }>()
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  function failed(error: unknown) {
    if (!active.current) return
    setBusy(undefined)
    setRequest(undefined)
    Alert.alert('Could not prepare this export', error instanceof Error ? error.message : String(error))
  }
  async function start(format: Format) {
    if (busy || disabled) return
    setBusy(format)
    try {
      if (format === 'csv' || format === 'geojson') {
        const { name, data } = table(format)
        await shareTable(name, data, format === 'geojson' ? format : undefined)
        if (active.current) setBusy(undefined)
        return
      }
      const snapshot = await host.captureMap()
      if (!active.current) return
      const image = prepareLabImage(snapshot, options, PixelRatio.get())
      const summary = format === 'pdf' ? report?.() : undefined
      async function save(png: Uint8Array) {
        setRequest(undefined)
        const bytes = summary ? await renderLabPdf(options.title, summary, png) : png
        if (!active.current) return
        await shareTable(
          summary ? options.filename.replace(/-map\.png$/, '-report') : options.filename.replace(/\.png$/, ''),
          bytes,
          summary ? 'pdf' : 'png',
        )
        if (active.current) setBusy(undefined)
      }
      setRequest({ image, done: (png) => void save(png).catch(failed) })
    } catch (error) {
      failed(error)
    }
  }
  return (
    <>
      <ListItem testID="model-export-csv" onPress={busy || disabled ? undefined : () => void start('csv')}>
        {busy === 'csv' ? 'Preparing CSV…' : report ? 'Share ranked CSV' : 'Share regions CSV'}
      </ListItem>
      {polygons ? (
        <ListItem testID="model-export-geojson" onPress={busy || disabled ? undefined : () => void start('geojson')}>
          {busy === 'geojson' ? 'Preparing GeoJSON…' : report ? 'Share ranked GeoJSON' : 'Share regions GeoJSON'}
        </ListItem>
      ) : null}
      <ListItem testID="model-export-png" onPress={busy || disabled ? undefined : () => void start('png')}>
        {busy === 'png' ? 'Preparing map…' : 'Share map PNG'}
      </ListItem>
      {report ? (
        <ListItem testID="model-export-pdf" onPress={busy || disabled ? undefined : () => void start('pdf')}>
          {busy === 'pdf' ? 'Preparing report…' : 'Share PDF report'}
        </ListItem>
      ) : null}
      {request ? (
        <RowContent>
          <ImageWriter image={request.image} finish={request.done} failed={failed} />
        </RowContent>
      ) : null}
    </>
  )
}

export function LensMapExport({ w }: { w: Workspace }) {
  if (!w.lab) return null
  const { input, selection, pattern } = w.lab
  const density = input.kind === 'density'
  const { title, subtitle, stem } = labExportDetails(input.kind, input.captured)
  const drawn = density ? [selection.density] : [selection.x, selection.y]
  const noData = input.model.rows.some(({ metrics }) => drawn.some((key) => !Number.isFinite(metrics[key])))
  const legend =
    pattern.imageLegend ??
    (density
      ? densityImageLegend(selection.density, input.model.metricRanges, noData)
      : correlationImageLegend(selection.x, selection.y, selection.style === 'residual', noData))
  return (
    <FieldGroup.Section title={'Export · Inputs ' + input.captured}>
      <LabMapExports
        host={w.toolInputs}
        table={(format) => lensExport(format, input, selection, pattern.exportColumns)}
        polygons={input.spatial.length === input.model.rows.length}
        options={{
          title,
          subtitle,
          filename: stem + '-map.png',
          legend,
        }}
      />
    </FieldGroup.Section>
  )
}
