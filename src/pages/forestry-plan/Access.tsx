import { useMemo } from 'react'
import { Map, MapMarker, MarkerContent, WORKSPACE_MAP_CONTROLS } from '@/components/ui/map'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { basemapStyles } from '@/components/ui/map-satellite-imagery'
import { InfoTip } from '@/components/ui/info-tip'
import { CLOSED_MILLS } from '@/lib/forestry/mills'
import type { Plan } from '../block-planning/plan'
import { connectBlocks, accessFor, type Connection } from './auto/connect'
import {
  bridgesText,
  connectionText,
  haulLength,
  haulRoute,
  linkText,
  millName,
  toArrange,
  wayIn,
  weakest,
} from './auto/accessWords'
import type { DrawnRoad } from './auto/access'
import type { BlockFacts } from './auto/facts'
import { roadsKept, selection, type Note } from './selection'

const HAUL = '#2563eb'
const NEW_ROAD = '#c2410c'
const FSR = '#7c3aed'
const ROAD = '#78716c'
const GROWN_IN = '#d6d3d1'
const colourOf = (road: DrawnRoad) => (road.grownIn ? GROWN_IN : road.kind === 'fsr' ? FSR : ROAD)
const line = (coordinates: [number, number][], properties: { color?: string } = {}) => ({
  type: 'Feature' as const,
  properties,
  geometry: { type: 'LineString' as const, coordinates },
})
const collection = <G extends GeoJSON.Geometry>(features: GeoJSON.Feature<G>[]) => ({
  type: 'FeatureCollection' as const,
  features,
})

/** The blocks, the new road between them in straight lines, and the start of the haul. */
function AccessMap({
  plan,
  scheduleId,
  blockId,
  facts,
  connection,
}: {
  plan: Plan
  scheduleId: string
  blockId: string
  facts: readonly BlockFacts[]
  connection: Connection
}) {
  const shapes = plan.blocks.flatMap((b) => {
    const chosen = selection(plan, b.id, scheduleId)!
    return chosen.active ? [{ id: b.id, name: b.name, geometry: chosen.shape.geometry }] : []
  })
  const known = shapes.flatMap((s) => accessFor(plan, facts, s.id, scheduleId) ?? [])
  // Blocks close together keep some of the same roads.
  const roads = [...new globalThis.Map(known.flatMap((a) => a.roads).map((r) => [JSON.stringify(r.line), r])).values()]
  // The haul starts where the shared road meets a mapped one, not at every block.
  const hauls = connection.links
    .filter((l) => l.road)
    .flatMap((l) => {
      const haul = accessFor(plan, facts, l.blockId, scheduleId)?.mills.find((m) => !CLOSED_MILLS[m.id])?.line
      return haul && haul.length > 1 ? [line(haul)] : []
    })
  const points = [
    ...shapes.flatMap((s) =>
      (s.geometry.type === 'Polygon' ? s.geometry.coordinates : s.geometry.coordinates.flat()).flat(),
    ),
    ...connection.links.flatMap((l) => l.own?.line ?? [l.from, l.to]),
  ]
  const lng = points.map((p) => p[0])
  const lat = points.map((p) => p[1])
  return (
    <div className="relative h-72 overflow-hidden rounded-lg border md:h-80" data-testid="access-map">
      <Map
        key={scheduleId}
        shared={{ ownView: true }}
        styles={basemapStyles('map')}
        bounds={[Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)]}
        fitBoundsOptions={{ padding: 48, maxZoom: 14 }}
        controls={WORKSPACE_MAP_CONTROLS}
      >
        <MapFillLayer
          data={collection(
            shapes.map((s) => ({
              type: 'Feature' as const,
              properties: { id: s.id, strong: s.id === blockId ? 0.45 : 0.2 },
              geometry: s.geometry,
            })),
          )}
          fillColor="#15803d"
          fillOpacity={['get', 'strong']}
          lineColor="#14532d"
          lineWidth={1.5}
          idProperty="id"
          interactive={false}
        />
        <MapLineLayer
          data={collection(roads.map((r) => line(r.line, { color: colourOf(r) })))}
          color={['get', 'color']}
          width={1.6}
          opacity={1}
          interactive={false}
        />
        <MapLineLayer data={collection(hauls)} color={HAUL} width={5} opacity={0.6} interactive={false} />
        <MapLineLayer
          data={collection(connection.links.filter((l) => l.metres > 0).map((l) => line([l.from, l.to])))}
          color={NEW_ROAD}
          width={3}
          dashArray={[2, 1.5]}
          interactive={false}
        />
        <MapLineLayer
          data={collection(connection.links.flatMap((l) => (l.own ? [line(l.own.line)] : [])))}
          color={NEW_ROAD}
          width={3}
          interactive={false}
        />
        {shapes.map((s) => (
          <LabelAt key={s.id} name={s.name} geometry={s.geometry} />
        ))}
      </Map>
    </div>
  )
}
function LabelAt({ name, geometry }: { name: string; geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon }) {
  const ring = geometry.type === 'Polygon' ? geometry.coordinates[0] : geometry.coordinates[0][0]
  const mean = (k: 0 | 1) => (Math.min(...ring.map((p) => p[k])) + Math.max(...ring.map((p) => p[k]))) / 2
  return (
    <MapMarker longitude={mean(0)} latitude={mean(1)}>
      <MarkerContent>
        <span className="pointer-events-none rounded-sm bg-background/85 px-1 text-2xs font-semibold text-foreground">
          {name}
        </span>
      </MarkerContent>
    </MapMarker>
  )
}

const Swatch = ({ color, dashed }: { color: string; dashed?: boolean }) => (
  <span
    className="mr-1.5 inline-block w-5 border-t-2 align-middle"
    style={{ borderColor: color, borderStyle: dashed ? 'dashed' : 'solid' }}
    aria-hidden
  />
)

/** The way in to the working block, the haul out, and the road the whole plan could share. */
export function Access({
  plan,
  blockId,
  scheduleId,
  facts,
  rows,
}: {
  plan: Plan
  blockId: string
  scheduleId: string
  facts: readonly BlockFacts[]
  /** The project's saved results, for the roads its blocks already have. */
  rows: Note[]
}) {
  const connection = useMemo(
    () => connectBlocks(plan, scheduleId, facts, roadsKept(plan, rows, scheduleId)),
    [plan, scheduleId, facts, rows],
  )
  const access = accessFor(plan, facts, blockId, scheduleId)
  if (!access) return null
  const { name } = plan.blocks.find((b) => b.id === blockId)!
  // A plan kept from before may still hold a mill known to be closed.
  const [nearest, ...others] = access.mills.filter((m) => !CLOSED_MILLS[m.id])
  const link = connection.links.find((l) => l.blockId === blockId)
  const arrange = toArrange(access, link?.own)
  return (
    <section aria-label="Way in and haul" className="mb-6 grid gap-5 text-sm md:grid-cols-2 md:gap-8">
      <div className="min-w-0 space-y-4">
        <div>
          <h2 className="flex items-center gap-1 text-lg font-semibold">
            Getting to {name}
            <InfoTip label="About roads and mills">
              From the Digital Road Atlas, forest tenure roads and the province’s list of mills, without those announced
              as closed. New road is measured in straight lines, so a real road is longer. Load limits are the
              ministry’s, for forest service roads only: check other bridges and gates before relying on a route.
            </InfoTip>
          </h2>
          {wayIn(access, link).map((text) => (
            <p key={text} className="mt-1">
              {text}
            </p>
          ))}
        </div>
        {nearest && (
          <div>
            <h3 className="font-semibold">Hauling out</h3>
            <p className="mt-1">
              {millName(nearest)} is nearest: {haulLength(nearest)}. {haulRoute(nearest)}
            </p>
            {bridgesText(nearest) && <p className="mt-1">{bridgesText(nearest)}</p>}
            {others.length > 0 && (
              <ul className="mt-1 text-muted-foreground">
                {others.map((m) => (
                  <li key={m.id}>
                    {millName(m)} · {Math.round(m.km)} km, leaving {m.heading}
                    {weakest(m)}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              Lumber and veneer mills only. Whoever buys the wood chooses the mill.
            </p>
          </div>
        )}
        {arrange.length > 0 && (
          <div>
            <h3 className="font-semibold">To arrange</h3>
            <ul className="mt-1 list-disc pl-5">
              {arrange.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="min-w-0 space-y-3">
        <AccessMap plan={plan} scheduleId={scheduleId} blockId={blockId} facts={facts} connection={connection} />
        <p className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
          {connection.links.some((l) => l.own) && (
            <span>
              <Swatch color={NEW_ROAD} />
              Road you chose
            </span>
          )}
          {connection.links.some((l) => l.metres > 0) && (
            <span>
              <Swatch color={NEW_ROAD} dashed />
              New road needed, straight line
            </span>
          )}
          {nearest && (
            <span>
              <Swatch color={HAUL} />
              Haul to {nearest.town}
            </span>
          )}
          <span>
            <Swatch color={FSR} />
            Forest service road
          </span>
          <span>
            <Swatch color={ROAD} />
            Other mapped road, paler where grown in
          </span>
        </p>
        {plan.blocks.length > 1 && (
          <div>
            <h3 className="font-semibold">Connecting the blocks</h3>
            <p className="mt-1">{connectionText(connection)}</p>
            <ol className="mt-1 list-decimal pl-5">
              {connection.links.map((l) => (
                <li key={l.blockId}>
                  <span className="font-medium">{l.name}</span>: {linkText(l)}.
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  )
}
