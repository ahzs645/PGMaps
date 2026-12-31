import { useMemo } from 'react'
import { useRead } from '@/lib/state/web/hooks'
import { pathLength, type View } from '../cityModel'
import type { CityData } from '../sceneData'
import { connectionRead, noConnections } from '../state/connections'
import type { ConnectionLines, Connections } from '.'
import type { ConnectionKey } from './kinds'

function useConnection(key: ConnectionKey, { bounds, origin }: CityData, view: View) {
  // Nothing is asked for while the row is off or the cutaway is closed.
  const wanted = view.shown[key] && view.mode !== 'surface'
  const read = useRead(wanted ? connectionRead({ key, bounds, origin }) : noConnections)
  const lengths = useMemo(
    () => read.data?.flatMap(({ lines }) => lines.map(({ path, year }) => ({ year, metres: pathLength(path) }))),
    [read.data],
  )
  const kilometres = lengths?.reduce(
    (sum, { year, metres }) =>
      view.installed === null || year === null || year <= view.installed ? sum + metres / 1000 : sum,
    0,
  )
  return { ...read, kilometres }
}

/** The rows read from a public service: what each says in Layers, and the lines for the scene. */
export function useConnections(data: CityData, view: View) {
  const services = useConnection('services', data, view)
  const districtEnergy = useConnection('districtEnergy', data, view)
  const gas = useConnection('gas', data, view)
  const lines: Connections = useMemo(() => {
    const found: [ConnectionKey, ConnectionLines | undefined][] = [
      ['services', services.data],
      ['districtEnergy', districtEnergy.data],
      ['gas', gas.data],
    ]
    return Object.fromEntries(found.filter(([, value]) => value))
  }, [services.data, districtEnergy.data, gas.data])
  return { lines, rows: { services, districtEnergy, gas } }
}
export type ConnectionRows = ReturnType<typeof useConnections>['rows']
