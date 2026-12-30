import { DOMParser, type Element } from '@xmldom/xmldom'
import { describe, expect, it } from 'vitest'
import { KML_NAMESPACE } from '@/lib/gis/kml'
import { GisCoordinateError } from '@/lib/gis/layers'
import { legs } from '../core/route'
import { stops } from '../core/trip'
import { linkFile, type FrameLink } from './links'
import { routeKml } from './routeKml'

const personal: FrameLink = {
  id: 'mark-a',
  title: 'Tent <ridge> & "dawn"',
  note: 'Check </description> & </Placemark> after sunset.',
  time: 1038.375,
  x: 7.5,
  y: 40,
  point: [-118, 37],
  use: 'check',
}
const all = (node: Element, tag: string) => Array.from(node.getElementsByTagNameNS(KML_NAMESPACE, tag))
const data = (pin: Element) => Object.fromEntries(all(pin, 'Data').map((d) => [d.getAttribute('name'), d.textContent]))
const coordinates = (pin: Element) =>
  all(pin, 'coordinates')[0]
    .textContent!.split(' ')
    .map((p) => p.split(',').map(Number))

describe('Nevada KML export', () => {
  const root = new DOMParser({
    onError: (_, message) => {
      throw Error(message)
    },
  }).parseFromString(routeKml([personal]), 'text/xml').documentElement!
  const folders = all(root, 'Folder')

  it('keeps the actual route geometry in riding order, excluding transfers and cuts from the ride', () => {
    expect(folders.map((f) => all(f, 'name')[0].textContent)).toEqual([
      'Approximate riding route',
      'Transfers and film cuts',
      'Nevada frame links',
    ])
    const styles = all(root, 'Style').map((style) => '#' + style.getAttribute('id'))
    expect(styles).toEqual(['#style_ride', '#style_transfer', '#style_michael_frames'])
    for (const [index, folder] of folders.entries()) {
      expect(all(folder, 'styleUrl').every((url) => url.textContent === styles[index])).toBe(true)
      if (index === 2) continue
      const lines = all(folder, 'Placemark')
      const route = legs
        .map((leg, i) => ({ leg, stop: stops[i] }))
        .filter(({ leg }) => leg.metres >= 1 && leg.transfer === (index === 1))
      expect(lines).toHaveLength(route.length)
      route.forEach(({ leg, stop }, i) => {
        expect(coordinates(lines[i])).toEqual(leg.points)
        expect(data(lines[i])).toMatchObject({ anchor: stop.id, pgmaps: '/dev/michael-simulator?t=' + stop.at })
        expect(data(lines[i]).note).toContain(
          leg.edit ? 'Editorial cut' : leg.transfer ? 'Vehicle change' : 'Approximate leg',
        )
      })
    }
  })

  it('round-trips each subject and personal mark with GeoJSON attributes, timeline links and literal XML text', () => {
    const pins = all(folders[2], 'Placemark')
    const file: GeoJSON.FeatureCollection<GeoJSON.Point> = JSON.parse(linkFile([personal]))
    expect(all(folders[2], 'Point')).toHaveLength(file.features.length)
    expect(pins).toHaveLength(file.features.length)
    file.features.forEach(({ geometry, properties }, i) => {
      expect(coordinates(pins[i])).toEqual([geometry.coordinates])
      const fields = Object.entries(properties!).filter(([, value]) => value != null)
      expect(data(pins[i])).toEqual(Object.fromEntries(fields.map(([name, value]) => [name, String(value)])))
    })
    expect(all(pins[pins.length - 1], 'description')[0].textContent).toBe(personal.note)
  })

  it('reports unrepresentable text or coordinates to the save control', () => {
    expect(() => routeKml([{ ...personal, note: 'bell\u0007' }])).toThrow(/XML cannot hold.*GeoJSON/)
    expect(() => routeKml([{ ...personal, point: [NaN, 0] }])).toThrow(GisCoordinateError)
  })
})
