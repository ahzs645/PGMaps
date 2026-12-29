import { addSymbolImage } from '@/lib/mapSheet/mapSymbols'
import { useEffect, useMemo, useState } from 'react'
import type { StyleSpecification, MapStyleImageMissingEvent } from 'maplibre-gl'
import { Map } from '@/components/ui/map'
import { MapControls } from '@/components/ui/map-controls'
import { useMap } from '@/components/ui/map-context'
import { MAP_STYLES } from '@/components/ui/map-styles'
import { labStyle } from './basemap'
import { textureTile } from './surfaces'
import { Overlay } from './Overlay'
import type { MapEditorController } from './use-map-editor'
import { ClassicNote, Reader } from './Story'
import { DrawActions } from './PathFlyout'
import { Action } from './fields'
import { assetURL } from './document'

const blank: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#ecf2ef' } }],
}
function Textures({ ed }: { ed: MapEditorController }) {
  const { map } = useMap()
  const t = ed.doc.theme
  const globe = ed.doc.settings.globe
  useEffect(() => {
    if (!map) return
    const project = () => {
      if (map.isStyleLoaded()) map.setProjection({ type: globe ? 'globe' : 'mercator' })
    }
    project()
    map.on('style.load', project)
    return () => {
      map.off('style.load', project)
    }
  }, [map, globe])
  useEffect(() => {
    if (!map) return
    function load({ id }: MapStyleImageMissingEvent) {
      if (!map || !id.startsWith('lab:') || map.hasImage(id)) return
      const key = id.split(':')[1]
      const s = t.layers[key]?.surface
      if (!s) return
      const tile = textureTile(s, id.slice(-7))
      addSymbolImage(map, {
        id,
        image: tile.getContext('2d')!.getImageData(0, 0, tile.width, tile.height),
        pixelRatio: tile.width / (s.scale * (s.material ? 3 : 1)),
      })
    }
    map.on('styleimagemissing', load)
    return () => {
      map.off('styleimagemissing', load)
    }
  }, [map, t])
  return null
}
export function DesignMap({ ed }: { ed: MapEditorController }) {
  const { mapRef, stageRef } = ed
  const { theme, settings: v, studio: s, meta, camera } = ed.doc
  const [base, set] = useState<StyleSpecification | null>(null)
  const [webgl] = useState(() => {
    try {
      const ctx = document.createElement('canvas').getContext('webgl2')
      ctx?.getExtension('WEBGL_lose_context')?.loseContext()
      return !!ctx
    } catch {
      return false
    }
  })
  useEffect(() => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 8000)
    let live = true
    fetch(MAP_STYLES.light, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw Error()
        return res.json()
      })
      .then((style) => {
        if (live) set(style)
      })
      .catch(() => {
        if (live) set(blank)
      })
      .finally(() => clearTimeout(timeout))
    return () => {
      live = false
      controller.abort()
      clearTimeout(timeout)
    }
  }, [])
  useEffect(() => {
    if (!theme.font) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(theme.font) + '&display=swap'
    document.head.append(link)
    return () => link.remove()
  }, [theme.font])
  const styles = useMemo(() => {
    const style = labStyle(base ?? blank, theme, v.showAreas ? s.areas : [])
    return { light: style, dark: style }
  }, [base, theme, s.areas, v.showAreas])
  const mode = meta.template
  const open = mode !== 'classic' && v.showStory
  const instruction =
    ed.drawing === 'areas'
      ? ed.area.type.startsWith('polygon')
        ? ed.outer.length
          ? 'Draw the inner ring'
          : 'Add corners'
        : ed.points.length
          ? 'Choose the opposite edge'
          : 'Choose a starting point'
      : ed.drawing === 'paths'
        ? 'Add route points'
        : ed.drawing === 'markers'
          ? 'Place marker'
          : ed.drawing === 'focus'
            ? 'Choose two corners'
            : ed.drawing === 'building'
              ? 'Pick a building'
              : 'Inspect layers'
  return (
    <div
      className={'lab-stage ' + (open ? mode : 'classic')}
      data-testid="design-stage"
      ref={stageRef}
      style={{ '--split': meta.storySizePercent + '%' } as React.CSSProperties}
    >
      <div className="lab-map" data-testid="design-map">
        {webgl ? (
          <Map
            ref={mapRef}
            styles={styles}
            canvasContextAttributes={{ preserveDrawingBuffer: true }}
            {...camera}
            minZoom={1}
            maxZoom={20}
            showStyleLoadingOverlay={false}
            showLoadingOverlay={false}
            controls={<MapControls className="lab-no-export" position="bottom-right" showCompass showFullscreen />}
            onMoveEnd={({ center, zoom, pitch, bearing }) => {
              if (ed.preview || ed.pending) return
              const next = { center, zoom, pitch, bearing }
              if (JSON.stringify(next) !== JSON.stringify(camera)) ed.edit((d) => ({ ...d, camera: next }), 'camera')
            }}
          >
            <Textures ed={ed} />
            <Overlay ed={ed} />
          </Map>
        ) : (
          <div className="grid h-full place-items-center p-6 text-center text-sm">
            Enable WebGL 2 to draw and view this map. Your design and articles are still available.
          </div>
        )}
        {base === blank && <span className="lab-offline lab-no-export">Basemap unavailable · Editing overlays</span>}
        {!base && v.splash && (
          <img className="absolute inset-0 size-full object-cover" alt="Loading map" src={assetURL(s, v.splash)} />
        )}
        {!open && v.showTitleChip && (
          <div className="lab-map-title" style={{ color: v.shareColor, backgroundColor: v.shareBackground }}>
            <b>{meta.title}</b>
            <span>{meta.subtitle}</span>
          </div>
        )}
        {!open && mode !== 'classic' && (
          <div className="absolute bottom-7 left-3">
            <Action onClick={() => ed.settings({ showStory: true })}>Open {mode}</Action>
          </div>
        )}
        <ClassicNote ed={ed} />
        {ed.drawing && !ed.preview && (
          <div className="lab-instruction">
            <span>{instruction}</span>
            <DrawActions ed={ed} />
          </div>
        )}
      </div>
      <Reader ed={ed} />
    </div>
  )
}
