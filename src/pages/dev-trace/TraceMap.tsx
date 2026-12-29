import { useMemo, type ReactNode } from 'react'
import { Warehouse } from 'lucide-react'
import { TilePane } from '@/components/ui/tiled-workspace'
import {
  WorkspacePointMap,
  type WorkspacePoint,
  type PointConnection,
  type PointGroup,
} from '@/components/map/WorkspacePointMap'
import { colors, materials, planned, plan, type Point, type Project, type Material } from './model'
import { translations, useLanguage } from './language'

export type Facility = Point & {
  id: string
  type: 'ecoponto' | 'cooperative'
  name: string
  address: string
  district: string | null
  hours: string | null
  waste: string | null
}
export type MapMode = 'flows' | 'routes' | 'points'
type Props = {
  title: string
  project: Project
  mode?: MapMode
  optimize?: boolean
  actions?: ReactNode
  detachable?: boolean
  filter?: Material | null
  facilities?: Facility[]
  selected?: string
  onSelect: (id: string) => void
}

export function TraceMap({
  title,
  project: p,
  mode = 'flows',
  optimize = true,
  filter,
  actions,
  detachable,
  facilities,
  selected,
  onSelect,
}: Props) {
  const { lang } = useLanguage()
  const data = useMemo(() => {
    const { t, weight, material } = translations(lang)
    const groups: PointGroup[] = []
    const points: WorkspacePoint[] = []
    const connections: PointConnection[] = []
    if (facilities) {
      groups.push(
        { key: 'cooperative', label: t('Cooperatives', 'Cooperativas'), color: '#7252ca' },
        { key: 'ecoponto', label: 'Ecopontos', color: '#008973' },
      )
      for (const f of facilities) points.push({ ...f, group: f.type, detail: f.address })
    } else if (mode === 'routes') {
      const { routes, unserved } = plan(p, optimize)
      for (const { vehicle, stops } of routes) {
        const group = vehicle.id
        groups.push({ key: group, label: vehicle.name, color: vehicle.color })
        if (stops.length) connections.push({ group, path: [p.cooperative, ...stops, p.cooperative] })
        stops.forEach((s, index) =>
          points.push({ ...s, group, sequence: index + 1, detail: vehicle.name + ' · ' + weight(s.estimatedKg) }),
        )
      }
      const label = t('Unassigned', 'Sem veículo')
      if (unserved.length) groups.push({ key: 'unassigned', label, color: '#64748b' })
      for (const s of unserved)
        points.push({ ...s, group: 'unassigned', detail: label + ' · ' + weight(s.estimatedKg) })
    } else {
      for (const key of materials)
        if (!filter || filter === key) groups.push({ key, label: material(key), color: colors[key] })
      for (const s of planned(p)) {
        if (filter && filter !== s.material) continue
        points.push({ ...s, group: s.material, detail: material(s.material) + ' · ' + weight(s.estimatedKg) })
        if (mode === 'flows') connections.push({ group: s.material, path: [s, p.cooperative] })
      }
    }
    return { points, connections, groups }
  }, [p, mode, optimize, filter, facilities, lang])
  const sourceKey = facilities ? 'trace-atlas' : 'trace-collection'
  return (
    <TilePane
      className="h-full"
      title={title}
      window={detachable ? {} : null}
      cornerKey={'trace-map-' + (facilities ? 'atlas' : 'plan')}
      actions={actions}
    >
      {() => (
        <WorkspacePointMap
          {...data}
          title={title}
          sourceKey={sourceKey}
          selected={selected}
          onSelect={onSelect}
          landmark={facilities ? undefined : { ...p.cooperative, icon: <Warehouse size={17} /> }}
        />
      )}
    </TilePane>
  )
}
