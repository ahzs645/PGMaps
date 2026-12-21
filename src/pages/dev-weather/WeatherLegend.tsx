import { LegendItem, MapGradientLegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import { RISK_COLOURS } from '@/lib/weather/alerts'
import { sampleColourTable, type ColourTable } from '@/lib/weather/colourTable'
import { GEOMET_LAYERS, legendUrl, type GeometLayerKey } from '@/lib/weather/geomet'
import { rateFromDbz } from '@/lib/weather/radarEncoding'
import type { NexradKind } from '@/lib/weather/nexrad'
import { GeometLegendImage } from './GeometLegendImage'
import { NexradLegend } from './NexradLayer'
import { RADAR_ZR, type RadarLayerKey } from './radarTileProtocol'
import { TEMPERATURE_STOPS } from './WeatherPoints'

/** The reflectivity a legend spans, its ticks evenly spaced over it (the bins run on to 80 dBZ). */
const LEGEND_DBZ: [number, number] = [5, 65]
const LEGEND_TICKS = [5, 20, 35, 50, 65]

const rate = (value: number) => (value < 10 ? value.toFixed(1) : value.toFixed(0))

function TableLegend({ table, layer, name }: { table: ColourTable; layer: RadarLayerKey; name: string }) {
  const colours = sampleColourTable(table, LEGEND_DBZ[0], LEGEND_DBZ[1], 48)
  const units = GEOMET_LAYERS[layer].units
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium">{name}</div>
      <MapGradientLegendItem colors={colours} ticks={LEGEND_TICKS.map((dbz) => `${dbz}`)} />
      <div className="text-2xs text-muted-foreground">dBZ, placed by an assumed Z–R relation</div>
      <div className="text-2xs text-muted-foreground">
        ≈ {LEGEND_TICKS.map((dbz) => rate(rateFromDbz(dbz, RADAR_ZR[layer]))).join(' / ')} {units}
      </div>
    </div>
  )
}

function ServerLegend({ layer, title }: { layer: GeometLayerKey; title: string }) {
  const { name, style } = GEOMET_LAYERS[layer]
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium">{title}</div>
      {/* GeoMet draws its own legend for its own style. */}
      <GeometLegendImage
        src={legendUrl(name, style)}
        alt={`GeoMet legend for ${title}`}
        className="max-h-48"
        loading="lazy"
      />
    </div>
  )
}

export function WeatherLegend({
  radar,
  table,
  tableName,
  lightning,
  alerts,
  nexrad,
  usMosaic,
  stations,
}: {
  radar: RadarLayerKey | null
  table: ColourTable | null
  tableName: string
  lightning: boolean
  alerts: boolean
  nexrad: { kind: NexradKind; site: string } | null
  usMosaic: boolean
  stations: boolean
}) {
  if (!radar && !lightning && !alerts && !nexrad && !usMosaic && !stations) return null
  return (
    <MapLegendPanel title="Legend" collapsible defaultCollapsed="mobile" width="sm">
      <div className="space-y-3">
        {radar &&
          (table ? (
            <TableLegend table={table} layer={radar} name={tableName} />
          ) : (
            <ServerLegend layer={radar} title={GEOMET_LAYERS[radar].label} />
          ))}
        {nexrad && <NexradLegend kind={nexrad.kind} site={nexrad.site} pageTable={table} />}
        {usMosaic && (
          <div className="text-2xs text-muted-foreground">
            US mosaic: NOAA’s own reflectivity colours (dBZ), under ECCC’s radar.
          </div>
        )}
        {lightning && <ServerLegend layer="lightning" title={GEOMET_LAYERS.lightning.label} />}
        {stations && (
          <div className="space-y-1">
            <div className="text-xs font-medium">Station temperature</div>
            <MapGradientLegendItem
              colors={TEMPERATURE_STOPS.map(([, colour]) => colour)}
              ticks={TEMPERATURE_STOPS.map(([degrees]) => `${degrees}`)}
            />
            <div className="text-2xs text-muted-foreground">°C; grey where a station sent none</div>
          </div>
        )}
        {alerts && (
          <div className="space-y-1">
            <div className="text-xs font-medium">ECCC alert risk</div>
            <LegendItem color={RISK_COLOURS.red} label="Red: high impact" swatchShape="square" />
            <LegendItem color={RISK_COLOURS.orange} label="Orange" swatchShape="square" />
            <LegendItem color={RISK_COLOURS.yellow} label="Yellow" swatchShape="square" />
            <LegendItem color={RISK_COLOURS.none} label="No risk colour (statements)" swatchShape="square" />
          </div>
        )}
      </div>
    </MapLegendPanel>
  )
}
