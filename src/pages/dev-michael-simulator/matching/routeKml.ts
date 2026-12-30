import { writeKml } from '@/lib/gis/kml'
import type { GisLayer } from '@/lib/gis/layers'
import { clockText, legs } from '../core/route'
import { stops } from '../core/trip'
import { linkLayer, type FrameLink } from './links'

/** Follow the riding order, keeping the truck and editorial cuts off the riding line. */
function routeLayer(transfer: boolean): GisLayer {
  return {
    name: transfer ? 'transfer' : 'ride',
    title: transfer ? 'Transfers and film cuts' : 'Approximate riding route',
    description: transfer
      ? 'Connections between chapters, changes of vehicle and editorial cuts.'
      : 'Estimated course between story points. Simplified for the simulator and unsuited to navigation.',
    geometry: 'line',
    fields: ['name', 'anchor', 'from', 'clock', 'note', 'pgmaps'].map((name) => ({ name, type: 'text' })),
    features: legs.flatMap((leg, index) => {
      if (leg.transfer !== transfer || leg.metres < 1) return []
      const stop = stops[index]
      const from = stops[index - 1].name
      const label = leg.edit ? 'Editorial cut' : transfer ? 'Vehicle change' : 'Approximate leg'
      return [
        {
          lines: [leg.points],
          attributes: {
            name: from + ' to ' + stop.name,
            anchor: stop.id,
            from,
            clock: clockText(stop.at),
            note: label + '. ' + stop.note,
            pgmaps: '/dev/michael-simulator?t=' + stop.at,
          },
        },
      ]
    }),
  }
}

export function routeKml(links: readonly FrameLink[]): string {
  const pins = linkLayer(links)
  const { kml, warnings } = writeKml([routeLayer(false), routeLayer(true), pins], {
    name: 'Michael Simulator  •  Nevada route and frame links',
    description:
      pins.description + '  Gold marks the road story. Gray marks transfers and cuts. The edit revisits some places.',
    descriptionField: { ride: 'note', transfer: 'note', [pins.name]: 'note' },
    styles: {
      ride: { lineColor: '#e99024', lineWidth: 4 },
      transfer: { lineColor: '#717f81', lineOpacity: 0.75, lineWidth: 2 },
      [pins.name]: { iconColor: '#80dbc7', iconScale: 0.75 },
    },
  })
  // SaveAsButton displays build errors. Never silently change a reviewer's text.
  if (warnings.length) throw Error(warnings.join(' ') + ' Use Save links to preserve the original marks in GeoJSON.')
  return kml
}
