import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { useState } from 'react'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { fetchBytes } from '@/lib/fetchJson'
import { downloadBlob } from '@/lib/download'
import { extent, models, scaleText, type Mine } from './catalogue'
import { MineRecord } from './MineRecord'
import { district, type Plate } from './model'
import { mapUrl } from './state/web'
import { photos, satelliteNotice, sceneDate } from './landmarks'
import { surveySources } from './surveys/pair'
import { bedrockSource } from './bedrock/grid'

const cm = (n: number) => (n * 100).toFixed(1)
const km = (n: number) => (n / 1000).toFixed(2)
const metres = (n: number) => Math.round(n).toLocaleString('en-CA')
const pc = (part: number, whole: number) => ((100 * part) / whole).toFixed(1) + '%'

/** The data host is another origin, where a link's `download` opens the file instead of saving it. */
function DownloadPaths({ site }: { site: Mine }) {
  const [failed, setFailed] = useState(false)
  const save = async () => {
    try {
      setFailed(false)
      const { bytes } = await fetchBytes(mapUrl(site))
      downloadBlob(new Blob([Uint8Array.from(bytes)], { type: 'application/json' }), 'map-' + site + '.json')
    } catch {
      setFailed(true)
    }
  }
  return (
    <>
      <button type="button" className="underline underline-offset-2" onClick={() => void save()}>
        Download clipped paths (JSON)
      </button>
      {failed && <span role="alert"> The file could not be loaded. Try again.</span>}
    </>
  )
}

export function Details({ plate, setHeight }: { plate: Plate; setHeight: (n: number) => void }) {
  const { subject, dimensions, vertical } = plate
  const grid = subject.kind === 'mine' ? subject.grid : null
  const target =
    subject.kind === 'city' ? '?view=city&mode=surface&camera=38,352,318,52,525&pick=b-148053' : '?view=prince-george'
  return (
    <div className="tt-details">
      <dl>
        <dt>Model scale</dt>
        <dd>{scaleText(subject.id)}</dd>
        <dt>Footprint</dt>
        <dd>
          {cm(dimensions.x)} × {cm(dimensions.z)} cm
        </dd>
        <dt>Height</dt>
        <dd>{cm(dimensions.y)} cm</dd>
        {grid && (
          <>
            <dt>Ground</dt>
            <dd>
              {km(extent(grid).east)} × {km(extent(grid).south)} km
            </dd>
            <dt>Elevation</dt>
            <dd>
              {metres(grid.low)} – {metres(grid.high)} m
            </dd>
            <dt>Source</dt>
            <dd>
              {grid.survey
                ? 'LidarBC · ' + grid.survey + (grid.site === 'fording' ? ' sheet' : '')
                : 'MRDEM-30 · mosaic'}
            </dd>
          </>
        )}
        {subject.kind === 'city' && (
          <>
            <dt>Ground</dt>
            <dd>{district.join(' × ')} m</dd>
            <dt>Buildings</dt>
            <dd>{plate.root.userData.buildings}</dd>
            <dt>City data</dt>
            <dd>{subject.data.asOf}</dd>
          </>
        )}
        {subject.kind === 'power' && (
          <>
            <dt>T–002 height</dt>
            <dd>{subject.height.toFixed(1)} m</dd>
            {subject.plan.span && (
              <>
                <dt>Span length</dt>
                <dd>{subject.plan.span.toFixed(1)} m</dd>
                <dt>Centre sag</dt>
                <dd>{subject.sag.toFixed(1)} m</dd>
              </>
            )}
            <dt>Survey</dt>
            <dd>July 2024</dd>
          </>
        )}
      </dl>
      {grid && (
        <SegmentedControl
          label="Vertical scale"
          value={String(vertical)}
          options={[
            { value: '1', label: 'True height' },
            { value: '1.5', label: 'Height ×1.5' },
          ]}
          onChange={(n) => setHeight(Number(n))}
        />
      )}
      <p>
        {grid ? (
          <>
            {grid.survey
              ? grid.step + ' m grid from 1 m terrain data.'
              : '30 m federal terrain mosaic. Survey dates vary and small benches may be lost.'}
            {!!grid.missing && (
              <>
                {' '}
                <i aria-hidden="true" /> Grey on the elevation map means no recorded height.
              </>
            )}
            {grid.site === 'fording' && ' Southern crop only. Flight year uncertain.'}
            {grid.site === 'milligan' &&
              ' The Surveys layer compares 2021 and 2025 on the western edge. Grey there means no paired data.'}{' '}
            Downloads and AR use the elevation model.
          </>
        ) : subject.kind === 'city' ? (
          'City Hall is amber. Full footprints with recorded heights stand on a level base.'
        ) : subject.id === 'tower' ? (
          'Frame height is fitted to LiDAR. Hardware and thickness are illustrative.'
        ) : (
          'Wire sag and the ground profile come from LiDAR. The base width is illustrative.'
        )}
      </p>
      {grid ? (
        <MineRecord key={grid.site} grid={grid} />
      ) : (
        <Link to={target}>
          {subject.kind === 'city' ? 'Open in live city' : 'Explore the power line'}
          <ArrowUpRight size={14} />
        </Link>
      )}
    </div>
  )
}
const bc = 'https://www2.gov.bc.ca/gov/content?id=A519A56BC2BF44E4A008B33FCF527F61'
const federal = 'https://open.canada.ca/en/open-government-licence-canada'
const pg = 'https://gishub.princegeorge.ca/portal/sharing/rest/content/items/fd1682fc05e043b39ef39e3c3ee7a31c/data'

export function Sources({ plate, close }: { plate: Plate; close: () => void }) {
  const { subject, root } = plate
  const grid = subject.kind === 'mine' ? subject.grid : null
  const licence = subject.kind === 'city' ? pg : subject.id === 'highland' ? federal : bc
  return (
    <DialogShell size="md" title={models[subject.id].name} subtitle="Model sources and controls" onClose={close}>
      <div className="tt-dialog">
        <p>
          Drag to orbit, right-drag or use two fingers to pan, then scroll or pinch to zoom. With the model focused use
          arrow keys to turn, + or − to zoom, T to look down and Home to reset.
        </p>
        {grid && (
          <>
            <h3>Reading terrain</h3>
            <p>
              Tap the surface for the nearest grid elevation. Slope uses Horn’s 3 × 3 method on the unraised {grid.step}{' '}
              m grid. Missing neighbours and edges have no slope. Viewpoints mark the highest and lowest recorded cells
              in this crop or a mapped feature. The scale bar measures horizontal grid distance across the screen.
            </p>
            <p>
              For a cross-section, select Profile and two points. The chart uses horizontal grid distance and unraised
              elevations. Ascent and descent sum the sampled changes. Missing samples break the line and suppress
              totals. The 2.5 cm base is included in the model height.
            </p>
            <h3>
              {grid.survey
                ? 'LidarBC · ' + grid.survey + (grid.site === 'fording' ? ' sheet' : '')
                : 'NRCan · MRDEM-30'}
            </h3>
            <p>
              {grid.survey ? (
                <>
                  <a href="https://lidar.gov.bc.ca/pages/download-discovery" target="_blank" rel="noreferrer">
                    Provincial elevation data
                  </a>{' '}
                  covers {pc(grid.supported, grid.total)} of the 1 m pixels sampled. Each {grid.step} m node averages
                  the available pixels if at least half are valid.
                </>
              ) : (
                <>
                  The{' '}
                  <a
                    href="https://datacube.services.geo.ca/stac/api/collections/mrdem-30"
                    target="_blank"
                    rel="noreferrer"
                  >
                    federal terrain mosaic
                  </a>{' '}
                  was resampled onto a 30 m grid. Local LiDAR did not cover the pit. The terrain combines sources from
                  different dates.
                </>
              )}{' '}
              {grid.columns} × {grid.rows} nodes, {metres(grid.missing)} without elevation.
              {grid.missing > 0 && ' Grey surfaces bridge gaps for display only. They do not identify water or ground.'}
            </p>
            <p>
              Display window centred on {grid.centre[1]}° N, {-grid.centre[0]}° W. UTM zone{' '}
              {grid.epsg === 2955 ? '11' : '10'}N.{' '}
              {grid.site === 'fording'
                ? 'The southern crop uses a file labelled 2016. The project ran from 2015 to 2017 and the flight date is uncertain. The 2022 survey has gaps here. '
                : ''}
              This is a view of relief around a mine. It cannot establish the mine boundary or current operations.
            </p>
            {grid.site === 'milligan' && (
              <>
                <h3>Two LidarBC surveys</h3>
                <p>
                  Choose Surveys for a profile of the common area on the western edge. Only fully supported blocks
                  contribute. The model and exports retain the 2025 terrain.
                </p>
                <p>
                  {surveySources.datum}. {surveySources.caution}
                </p>
                {[surveySources.older, surveySources.newer].map(({ contract, range, report }) => (
                  <p key={contract}>
                    <a href={report} target="_blank" rel="noreferrer">
                      {contract}
                    </a>{' '}
                    · {range}
                  </p>
                ))}
              </>
            )}
            <details>
              <summary>Source files ({grid.tiles.length})</summary>
              {grid.tiles.map((tile) => (
                <p className="break-all font-mono text-xs" key={tile}>
                  {tile}
                </p>
              ))}
            </details>
            <h3>Satellite comparison</h3>
            <p>
              Both dates use the same elevation grid. Only the surface image changes. These Sentinel-2 L2A true-colour
              images were resampled from 10 m pixels. Haze, shadows, season and alignment can affect the comparison.
              {grid.site === 'willow' && ' The older scene has some potentially obscured pixels.'} {satelliteNotice}
            </p>
            <div className="flex flex-wrap gap-4">
              {photos(grid.site).map((id) => (
                <a
                  key={id}
                  href={'https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/' + id}
                  target="_blank"
                  rel="noreferrer"
                >
                  Scene · {sceneDate(id)}
                </a>
              ))}
            </div>
            <h3>Mine record</h3>
            <p>
              <a
                href="https://open.canada.ca/data/en/dataset/000183ed-8864-42f0-ae43-c4313a860720"
                target="_blank"
                rel="noreferrer"
              >
                NRCan 900A, 2025
              </a>{' '}
              lists the mine location, facility and recorded owner.{' '}
              <a href={federal} target="_blank" rel="noreferrer">
                Open Government Licence – Canada
              </a>
              . The{' '}
              <a
                href="https://catalogue.data.gov.bc.ca/dataset/ef8476ed-b02d-4f5c-b778-0d44c9126144"
                target="_blank"
                rel="noreferrer"
              >
                BC Geological Survey
              </a>{' '}
              unit at that point gives regional context.{' '}
              <a href={bc} target="_blank" rel="noreferrer">
                Open Government Licence – British Columbia
              </a>
              .
            </p>
            <h3>Bedrock</h3>
            <p>
              The{' '}
              <a href={bedrockSource.url} target="_blank" rel="noreferrer">
                {bedrockSource.label}
              </a>{' '}
              polygons are sampled at supported terrain nodes. {bedrockSource.scale} {bedrockSource.caution}
            </p>
            <p>
              The viewpoint for each unit locates one point inside its mapped area. Colours represent broad rock
              classes. The age describes the geological unit. Boundaries on this regional map cannot identify an ore
              body, or material now exposed at an individual face.
            </p>
            <h3>Mapped features</h3>
            <p>
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                © OpenStreetMap contributors
              </a>{' '}
              ·{' '}
              <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">
                ODbL 1.0
              </a>
              . Local extracts are incomplete and may differ in date from the ground or imagery. Lines follow the
              displayed relief, including the filled gaps. Widths are symbolic. Tap inside a building or within{' '}
              {2 * grid.step} m of a visible line. Roads and tracks do not imply access.
            </p>
            <p>
              Lengths and building areas use the horizontal UTM grid. Only complete, verified single outlines get an
              area. Separate parts have separate terrain profiles. Mean ground grade divides the change in elevation
              from start to finish by mapped distance. A gap, a closed line or a length under one grid cell prevents a
              grade reading. Profiles do not measure a road, structure or water surface.
            </p>
            <p>
              <DownloadPaths site={grid.site} />
              {' · '}
              <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">
                ODbL 1.0
              </a>
              . Coordinates count grid steps east and south of the supplied UTM origin.
            </p>
          </>
        )}
        {subject.kind === 'city' && (
          <>
            <h3>Downtown Prince George</h3>
            <p>
              <a
                href="https://gishub.princegeorge.ca/server/rest/services/GroupMapServices"
                target="_blank"
                rel="noreferrer"
              >
                City GIS data
              </a>{' '}
              compiled {subject.data.asOf}. Building heights and footprints are separate from ground elevation. The base
              is flat. Shapes crossing the edge and {root.userData.withoutHeight} buildings without heights are
              excluded.
            </p>
          </>
        )}
        {subject.kind === 'power' && (
          <>
            <h3>Prince George transmission line</h3>
            <p>
              <a href={subject.source} target="_blank" rel="noreferrer">
                Mapped supports
              </a>{' '}
              with LiDAR-fitted heights. Hardware and wire thickness are illustrative.
              {subject.id === 'span' &&
                ' The base follows the surveyed centreline, with level support pads. Its 52 m width is for display only.'}
            </p>
            <p className="break-all font-mono text-xs">{subject.scan}</p>
          </>
        )}
        <h3>Attribution</h3>
        <p className="break-words">
          {root.userData.credit}{' '}
          <a href={licence} target="_blank" rel="noreferrer">
            Licence
          </a>
        </p>
        <p>
          Models are for visual review only. Device placement and size may vary. Use a clear, stable surface for AR.
        </p>
      </div>
    </DialogShell>
  )
}
