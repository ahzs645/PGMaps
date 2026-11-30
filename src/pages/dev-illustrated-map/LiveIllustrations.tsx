/**
 * The drawing's trees, motifs, route shields, place marks and names on the live map, each the
 * drawing's own markup standing at its anchor on the ground (`liveIllustrations`). They are their
 * drawn size at the drawing's own scale (`liveDrawingZoom`) and grow and shrink with the map round
 * it, within limits that keep names readable: the map's container carries the two scales as CSS
 * variables, written on each zoom frame, so zooming re-renders nothing. They take no pointer: a
 * drag that starts on one pans the map.
 */
import { memo, useEffect } from 'react'
import { MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { illustrationScales, liveDrawingZoom, type LiveIllustration } from '@/lib/illustratedMap/liveGeography'

/** Writes the two scales on the map's container as it zooms. */
function IllustrationScale() {
  const { map } = useMap()
  useEffect(() => {
    if (!map) return
    const drawingZoom = liveDrawingZoom()
    const container = map.getContainer()
    let last = ''
    const write = () => {
      const { symbols, labels } = illustrationScales(map.getZoom(), drawingZoom)
      const key = `${symbols.toFixed(3)}|${labels.toFixed(3)}`
      if (key === last) return
      last = key
      container.style.setProperty('--illustration-symbol-scale', symbols.toFixed(3))
      container.style.setProperty('--illustration-label-scale', labels.toFixed(3))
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
  const scale = piece.layer === 'labels' ? 'var(--illustration-label-scale, 1)' : 'var(--illustration-symbol-scale, 1)'
  return (
    <MapMarker longitude={piece.lngLat[0]} latitude={piece.lngLat[1]} anchor="top-left">
      {/* Drawn on the map, never in its way: a drag or a wheel over a bear moves the map. */}
      <MarkerContent className="pointer-events-none">
        <div
          className="relative h-0 w-0"
          style={{ transform: `scale(${scale})`, transformOrigin: '0 0' }}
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
