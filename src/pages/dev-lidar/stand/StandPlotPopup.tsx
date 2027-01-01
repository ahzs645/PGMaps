import { MapPopup } from '@/components/ui/map'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { plotCentre, type StandPlot } from './plots'

/** What a plot's outline opens on the map: how many points it holds, and the 3D explorer. */
export function StandPlotPopup({
  plot,
  onOpen,
  onClose,
}: {
  plot: StandPlot
  onOpen: (id: string) => void
  onClose: () => void
}) {
  const [longitude, latitude] = plotCentre(plot)
  return (
    // The map's own click closes it, so a click on another plot moves it there instead of closing both.
    <MapPopup longitude={longitude} latitude={latitude} closeOnClick={false} onClose={onClose} className="w-56">
      <MapPopupCard
        eyebrow="3D explorer plot"
        title={`Plot ${plot.id}`}
        subtitle={`50 × 50 m · ${plot.returns.toLocaleString('en-CA')} returns`}
        onClose={onClose}
        footerActions={[{ label: 'Open in 3D', primary: true, onClick: () => onOpen(plot.id) }]}
      />
    </MapPopup>
  )
}
