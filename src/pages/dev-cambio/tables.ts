import { defineTableSource } from '@/components/map/useMapTable'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { itemKey, locationOf, type Gauge, type Stream } from './hydrology'

export function tables(streams: Stream[], gauges: Gauge[]) {
  return [
    defineTableSource<Stream>({
      id: 'streams',
      label: 'Stream segments',
      rows: streams,
      getRowId: itemKey,
      getRowCenter: locationOf,
      columns: [
        textColumn('id', 'Segment ID', (f) => f.properties.id),
        textColumn('name', 'Stream', (f) => f.properties.name),
        numberColumn('order', 'Order', (f) => f.properties.order),
        numberColumn('lengthM', 'Length (m)', (f) => f.properties.lengthM),
        numberColumn('gradientPct', 'Gradient (%)', (f) => f.properties.gradientPct),
        numberColumn('upstreamKm2', 'Upstream (km²)', (f) => f.properties.upstreamKm2),
        textColumn('group', 'Watershed group', (f) => f.properties.group),
      ],
    }),
    defineTableSource<Gauge>({
      id: 'gauges',
      label: 'Flow gauges',
      rows: gauges,
      getRowId: itemKey,
      getRowCenter: locationOf,
      columns: [
        textColumn('id', 'Gauge ID', (f) => f.properties.id),
        textColumn('name', 'Station', (f) => f.properties.name, { width: 320 }),
        numberColumn('dischargeM3s', 'Discharge (m³/s)', (f) => f.properties.dischargeM3s),
        numberColumn('levelM', 'Level (m)', (f) => f.properties.levelM),
        textColumn('returnPeriod', 'Return period', (f) => f.properties.returnPeriod),
        textColumn('updatedAt', 'Updated (UTC)', (f) => f.properties.updatedAt, { width: 230 }),
        numberColumn('lat', 'Latitude', (f) => f.geometry.coordinates[1]),
        numberColumn('lng', 'Longitude', (f) => f.geometry.coordinates[0]),
      ],
    }),
  ]
}
