/**
 * The drawing's trees, motifs, route shields, place marks and names on the live map, each the
 * drawing's own markup standing at its anchor on the ground (`liveIllustrations`). They are their
 * drawn size against the drawing's own scale (`liveDrawingZoom`): they shrink with the map zoomed out
 * and settle at a size of their kind zoomed in (`LIVE_ILLUSTRATION_SCALE`). The map's container
 * carries each kind's scale as a CSS variable, written only when it changes, so zooming re-renders
 * nothing. They take no pointer: a
 * drag that starts on one pans the map.
 */
import { memo, useEffect } from 'react'
import { MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import {
  illustrationScale,
  LIVE_ILLUSTRATION_KINDS,
  liveDrawingZoom,
  type LiveIllustration,
} from '@/lib/illustratedMap/liveGeography'

/** Writes each kind's scale on the map's container as it zooms. */
function IllustrationScale() {
  const { map } = useMap()
  useEffect(() => {
    if (!map) return
    const drawingZoom = liveDrawingZoom()
    const container = map.getContainer()
    const last = new Map<string, string>()
    const write = () => {
      for (const kind of LIVE_ILLUSTRATION_KINDS) {
        const scale = illustrationScale(kind, map.getZoom(), drawingZoom).toFixed(3)
        if (last.get(kind) === scale) continue
        last.set(kind, scale)
        container.style.setProperty(`--illustration-${kind}-scale`, scale)
      }
    }
    write()
    map.on('zoom', write)
    return () => {
      map.off('zoom', write)
    }
  }, [map])
  return null
}

/** One piece, scaled about its anchor: a zero-size box at the anchor, the drawing about it. */
const Piece = memo(function Piece({ piece }: { piece: LiveIllustration }) {
  const [x, y, w, h] = piece.box
  return (
    <MapMarker longitude={piece.lngLat[0]} latitude={piece.lngLat[1]} anchor="top-left">
      {/* Drawn on the map, never in its way: a drag or a wheel over a bear moves the map. */}
      <MarkerContent className="pointer-events-none">
        <div
          className="relative h-0 w-0"
          style={{
            transform: `scale(var(--illustration-${piece.sizedAs ?? piece.kind}-scale, 1))`,
            transformOrigin: '0 0',
          }}
          data-illustration={piece.id}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="absolute overflow-visible"
            style={{ left: x, top: y }}
            width={w}
            height={h}
            viewBox={`${x} ${y} ${w} ${h}`}
            role="img"
            aria-label={piece.title}
            // The drawing's own markup, made by this tool from committed data and fonts.
            dangerouslySetInnerHTML={{ __html: piece.markup }}
          />
        </div>
      </MarkerContent>
    </MapMarker>
  )
})

export interface LiveIllustrationsProps {
  pieces: readonly LiveIllustration[]
  symbols: boolean
  labels: boolean
}

/** Symbols under names, as in the drawing. */
export default function LiveIllustrations({ pieces, symbols, labels }: LiveIllustrationsProps) {
  return (
    <>
      <IllustrationScale />
      {symbols &&
        pieces.filter((piece) => piece.layer === 'symbols').map((piece) => <Piece key={piece.id} piece={piece} />)}
      {labels &&
        pieces.filter((piece) => piece.layer === 'labels').map((piece) => <Piece key={piece.id} piece={piece} />)}
    </>
  )
}
