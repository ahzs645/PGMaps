import { ChevronLeft, ChevronRight, Database, ExternalLink, UtilityPole, X } from 'lucide-react'
import { cssPictureColour } from '@/lib/theme/picture'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SidebarSection, MapSidebarShell, KeyValueRows } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { GapProfile } from './GapProfile'
import { reading, timeSteps } from './scenario'
import { lineSource } from './mcbride'
import { useLine, study, spacingKm, supportName, towerHeight, sagMetres } from './transmission'

export function TowerControls({
  index,
  inspect,
  across,
  onView,
}: {
  index: number
  inspect: (i: number) => void
  across: boolean
  onView: (side: boolean) => void
}) {
  const { supports } = useLine()
  return (
    <div className="cw-inspector cw-glass">
      <button className="cw-icon-btn" aria-label="Previous tower" disabled={!index} onClick={() => inspect(index - 1)}>
        <ChevronLeft size={18} />
      </button>
      <button
        title="Recenter on tower"
        onClick={() => inspect(index)}
        className="flex items-center gap-1.5 font-medium"
      >
        <UtilityPole size={16} />
        {supportName(index)}
      </button>
      <button
        className="cw-icon-btn"
        aria-label="Next tower"
        disabled={index === supports.length - 1}
        onClick={() => inspect(index + 1)}
      >
        <ChevronRight size={18} />
      </button>
      <SegmentedControl
        size="sm"
        label="Tower camera"
        value={across ? 'across' : 'along'}
        fullWidth={false}
        options={[
          { value: 'along', label: 'Along line' },
          { value: 'across', label: 'Side view' },
        ]}
        onChange={(v) => onView(v === 'across')}
      />
    </div>
  )
}

export function LineInfo({
  index,
  hour,
  onClose,
  onBack,
  showData,
  clearance,
  toggleClearance,
}: {
  index: number
  hour: number
  onClose: () => void
  onBack: () => void
  showData: () => void
  clearance: boolean
  toggleClearance: () => void
}) {
  const { pg, sites: conditions, path, lengthKm } = useLine()
  const support = path[index]
  const check = study.checks[index]
  const fit = study.spans[index]
  const nearby = conditions.find((c) => c.spans && index >= c.spans[0] - 1 && index <= c.spans[1])
  const status = nearby && reading(nearby, hour)
  return (
    <MapSidebarShell
      className="cw-glass cw-sidebar"
      title="Line inspection"
      titleClassName="text-[17px] font-medium tracking-tight"
      actions={
        <button className="cw-icon-btn" aria-label="Close sidebar" onClick={onClose}>
          <X size={17} />
        </button>
      }
    >
      <SidebarSection
        title={pg ? (check ? 'Mapped · LiDAR checked' : 'Mapped · Modelled geometry') : 'Modelled support'}
      >
        <div className="mb-4 flex items-baseline gap-3">
          <strong className="text-2xl font-medium">{supportName(index)}</strong>
          <span className="text-xs text-muted-foreground">{(support.metres / 1000).toFixed(1)} km along route</span>
        </div>
        <KeyValueRows
          variant="divided"
          rows={
            pg
              ? [
                  { label: 'Tower design', value: 'Delta frame' },
                  { label: check ? 'Estimated height' : 'Model height', value: support.height.toFixed(1) + ' m' },
                  {
                    label: 'Outgoing span',
                    value: support.span == null ? 'End of line' : support.span.toFixed(1) + ' m',
                  },
                  {
                    label: fit ? 'Fitted sag · centre' : 'Model sag · centre',
                    value: support.sag ? support.sag[1].toFixed(1) + ' m' : '—',
                  },
                  { label: 'Wire groups', value: '3' },
                  ...(check
                    ? [
                        { label: 'OSM to 2024 centre', value: check.offset.toFixed(2) + ' m' },
                        { label: '2019 to 2024 centres', value: check.repeat.toFixed(2) + ' m' },
                      ]
                    : []),
                ]
              : [
                  { label: 'Tower type', value: 'Steel lattice' },
                  { label: 'Tower height', value: towerHeight + ' m' },
                  { label: 'Span spacing', value: '~' + Math.round(spacingKm * 1000) + ' m' },
                  { label: 'Midspan sag', value: sagMetres + ' m' },
                  { label: 'Wires', value: '6 phase · 2 shield' },
                ]
          }
        />
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          {pg
            ? check
              ? 'Two LiDAR flights support this location. The frame is schematic.'
              : 'This frame uses the mapped location and sample dimensions from a different span.'
            : 'The tower IDs, locations and dimensions are simulated. Use survey data before assessing clearance.'}
          {pg && (
            <>
              {' '}
              <a
                className="underline"
                href={'https://www.openstreetmap.org/node/' + study.nodes[index].id}
                target="_blank"
                rel="noreferrer"
              >
                OSM point ↗
              </a>
            </>
          )}
        </p>
      </SidebarSection>
      {pg && fit && <GapProfile index={index} visible={clearance} toggle={toggleClearance} />}
      {nearby && status && (
        <SidebarSection title="Simulated span risk">
          <p className="mb-1">
            {nearby.name} · {nearby.asset}
          </p>
          <p className="text-xs text-muted-foreground">
            <span style={{ color: cssPictureColour(status.color) }}>{status.risk}</span> · {timeSteps[hour * 4].label}
          </p>
        </SidebarSection>
      )}
      <SidebarSection title="Mapped route">
        <KeyValueRows
          variant="divided"
          rows={[
            { label: 'Displayed length', value: lengthKm.toFixed(1) + ' km' },
            ...(pg
              ? [
                  { label: 'Mapped towers', value: '25' },
                  { label: 'LiDAR sample', value: 'T–001 to T–005' },
                  { label: 'Circuit details', value: 'Unverified' },
                ]
              : [
                  { label: 'Source date', value: 'Dec 14, 2016' },
                  { label: 'Voltage', value: 'Unpublished' },
                  { label: 'Operator', value: 'Unknown' },
                ]),
          ]}
        />
        <button className="cw-btn mt-4 w-full" onClick={showData}>
          <Database size={14} />
          Data sources and gaps
        </button>
      </SidebarSection>
      <button className="cw-btn m-4" onClick={onBack}>
        <ChevronLeft size={15} />
        Back to overview
      </button>
    </MapSidebarShell>
  )
}

const sources = [
  [
    'Transmission line',
    'BC Transmission Lines',
    lineSource,
    'The province maps the route. A utility inventory would give us real support locations, attachment heights, circuit IDs and sag curves. Overview towers are enlarged for visibility.',
  ],
  [
    'Terrain and tree clearance',
    'LidarBC',
    'https://lidar.gov.bc.ca/pages/download-discovery',
    '53 point cloud tile footprints intersect this route. The 2021 sample has five possible poles and three fitted wire traces across four spans. The returns have no wire or tower classification.',
  ],
  [
    'Flooding',
    'Fraser River at McBride · 08KA005',
    'https://wateroffice.ec.gc.ca/report/real_time_e.html?stn=08KA005',
    'The river gauge reports level and discharge. We need a common vertical datum and a flood model to relate its readings to a foundation.',
  ],
  [
    'Wildfire',
    'BC historical fire perimeters',
    'https://catalogue.data.gov.bc.ca/dataset/bc-wildfire-fire-perimeters-historical',
    'Fire G30210 has a perimeter dated May 12, 2023. Nearby satellite detections on May 5–6 show five snapshots of heat activity.',
  ],
  [
    'Satellite detections',
    'Fire M3 archives',
    'https://cwfis.cfs.nrcan.gc.ca/downloads/hotspots/archive/',
    'Canadian Forest Service. Canadian Wildland Fire Information System (CWFIS), Natural Resources Canada, Canadian Forest Service, Northern Forestry Centre, Edmonton, Alberta. Open Government Licence – Canada.',
  ],
  [
    'Slope movement',
    'Sentinel-1 radar',
    'https://dataspace.copernicus.eu/data-collections/copernicus-sentinel-missions/sentinel-1',
    'A radar time series and reference points or ground sensors would let us check movement. The displacement values here are examples.',
  ],
]
export function SourcesDialog({ onClose, onView }: { onClose: () => void; onView: (view: string) => void }) {
  const { pg, lengthKm } = useLine()
  const references = pg
    ? [
        [
          'Tower locations',
          'OpenStreetMap way 104404323',
          study.source,
          '25 mapped supports in line order. © OpenStreetMap contributors, ODbL 1.0. The IDs on the page are local labels. Voltage, circuit details and current conditions are unverified.',
        ],
        ...study.scans.map((file, i) => [
          'Point cloud · ' + (i ? 2024 : 2019),
          'LidarBC · 093G076 4/4/3',
          'https://nrs.objectstore.gov.bc.ca/gdwuts/093/093g/' + (i ? 2024 : 2019) + '/pointcloud/' + file,
          i
            ? 'The first four spans use three fitted wire bands. Multiple returns are possible vegetation. Terrain heights are adjusted for display. Camera overviews enlarge towers.'
            : 'A second estimate of five tower centres checks the newer flight. Neither flight identifies individual towers or vegetation by class.',
        ]),
        [
          'Geometry outside the scan',
          'OpenStreetMap attribution and licence',
          'https://www.openstreetmap.org/copyright',
          'Towers 6–25 use a representative 31 m frame. Outside the sample, sag is a visual estimate from the span length.',
        ],
      ]
    : sources
  return (
    <DialogShell
      title="Data sources and gaps"
      subtitle={pg ? 'Prince George, BC' : 'Robson Valley · McBride, BC'}
      onClose={onClose}
    >
      <p className="text-sm leading-relaxed">
        {pg ? (
          <>
            {lengthKm.toFixed(2)} km of mapped transmission line. Historical measurements stay fixed while the timeline
            simulates hazards, weather and missions. At close zoom, 3D trees represent July 2024 canopy samples beside
            the first four spans. Species, crown shape and radius are illustrative. Areas outside the scan have no 3D
            canopy.
          </>
        ) : (
          <>
            The route follows a {lengthKm.toFixed(1)} km section of the provincial inventory. The simulation uses
            fictional structures, readings and missions. The two archive views use separate historical data.
          </>
        )}
      </p>
      {pg ? (
        <button className="cw-btn mt-4" onClick={() => onView('mcbride')}>
          Explore McBride <ChevronRight size={14} />
        </button>
      ) : (
        <div className="flex gap-2 mt-4">
          <button className="cw-btn" onClick={() => onView('lidar')}>
            LiDAR spans <ChevronRight size={14} />
          </button>
          <button className="cw-btn" onClick={() => onView('fire')}>
            Fire history <ChevronRight size={14} />
          </button>
        </div>
      )}
      {references.map(([title, label, url, text]) => (
        <section key={title} className="mt-4 border-t pt-4">
          <h3 className="font-semibold text-sm">{title}</h3>
          <p className="my-1.5 text-sm text-muted-foreground">{text}</p>
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs underline underline-offset-4"
          >
            {label}
            <ExternalLink size={12} />
          </a>
        </section>
      ))}
      <p className="mt-5 text-xs text-muted-foreground">
        Contains information licensed under the Open Government Licence – British Columbia. Imagery by Esri and
        contributors. Elevation from AWS Terrain Tiles.
      </p>
    </DialogShell>
  )
}
