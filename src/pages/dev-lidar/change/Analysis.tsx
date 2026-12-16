import { EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import checks from './render-checks.json'
import { CollapsibleSection, SidebarSection } from '@/components/ui/map-panels'
import type { Landscape } from './landscape'
import { flights, type Tile } from './surveys'

function percentage(cell: number[] | undefined) {
  return cell ? ((100 * cell[2]) / cell[3]).toFixed(1) + '%' : '—'
}

export function Evidence({ tile, region }: { tile: Tile; region: Landscape }) {
  const { masks } = region.tiles[tile.id]
  return (
    <>
      <SidebarSection title="Shrub candidates" subtitle="LiDAR and four-band NAIP · 1 m grid">
        <div className="space-y-3 text-xs leading-relaxed">
          {masks.map((s, i) => (
            <div key={i} className="space-y-1">
              <div className="flex justify-between">
                <strong>{flights[i].label} LiDAR</strong>
                <b>{((100 * s.candidates) / s.valid).toFixed(1)}%</b>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-amber-500" style={{ width: (100 * s.candidates) / s.valid + '%' }} />
              </div>
              <p className="text-muted-foreground">
                {i ? '19 Jul 2022' : '21 Jul 2018'} photo · {s.valid.toLocaleString('en-US')} usable cells
              </p>
            </div>
          ))}
          <p>
            Height from 0.5 to 5 m or green ground below 0.5 m. Shadows and missing cells are excluded. Grass,
            regeneration and branches can qualify. The second photo follows the flight by eight months.
          </p>
          <p>In 2D, select a cell to inspect the original 30 m LANDFIRE grid.</p>
          {masks[0].cells.length ? (
            <TableFrame>
              <EngineeringTable compact className="w-full text-right tabular-nums">
                <caption className="text-left">2016 LANDFIRE shrub cells with ≥450 usable samples</caption>
                <thead>
                  <tr>
                    <th>Cell</th>
                    <th>Map</th>
                    <th>2018</th>
                    <th>2021</th>
                  </tr>
                </thead>
                <tbody>
                  {masks[0].cells.map(([k, value, yes, total]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td>{value}%</td>
                      <td>{((100 * yes) / total).toFixed(1)}%</td>
                      <td>{percentage(masks[1].cells.find(([id]) => id === k))}</td>
                    </tr>
                  ))}
                </tbody>
              </EngineeringTable>
            </TableFrame>
          ) : (
            <p className="text-muted-foreground">
              No qualifying shrub reference cells here. Open slope has paired estimates.
            </p>
          )}
        </div>
      </SidebarSection>
      <CollapsibleSection contentClassName="px-3 pb-4" label="Imagery checks">
        <div className="space-y-3 text-xs leading-relaxed">
          <p>
            Median absolute brightness error across 36 squares of 300 m each. Each row checks aerial imagery against a
            separate Sentinel-2 date after matching contrast on the first date.
          </p>
          <TableFrame>
            <EngineeringTable compact className="w-full tabular-nums text-right">
              <thead>
                <tr>
                  <th className="text-left">Fit / check</th>
                  <th>Raw</th>
                  <th>Adjusted</th>
                </tr>
              </thead>
              <tbody>
                {region.scores.map((s) => (
                  <tr className="border-t" key={s.day}>
                    <td className="text-left py-1">
                      {s.day}
                      <br />
                      {s.holdout}
                    </td>
                    <td>{s.before[2]}%</td>
                    <td>{s.after[2]}%</td>
                  </tr>
                ))}
              </tbody>
            </EngineeringTable>
          </TableFrame>
          <p>
            Overhead WebGL checks against the same independent dates. The two columns show median absolute error and
            mean signed bias. Terrain renders had zero tree instances.
          </p>
          <TableFrame>
            <EngineeringTable compact className="w-full text-right tabular-nums">
              <thead>
                <tr>
                  <th className="text-left">Rendered</th>
                  <th>Terrain</th>
                  <th>With trees</th>
                </tr>
              </thead>
              <tbody>
                {checks.map(({ year, trees, terrain, stand }) => (
                  <tr className="border-t" key={year}>
                    <td className="py-1 text-left">
                      {year}
                      <br />
                      {trees.toLocaleString('en-US')} trees
                    </td>
                    {[terrain, stand].map((result, i) => (
                      <td key={i}>
                        {result.all[2]}%<br />
                        <span className="text-muted-foreground">
                          {result.all[1] > 0 ? '+' : ''}
                          {result.all[1]}%
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </EngineeringTable>
          </TableFrame>
          <p>
            These scores measure display brightness. They cannot verify tree or shrub counts. In the denser half of the
            plots, adding trees raised 2020 error from {checks[1].terrain.denser[2]}% to {checks[1].stand.denser[2]}%.
          </p>
        </div>
      </CollapsibleSection>
      <CollapsibleSection contentClassName="px-3 pb-4" label="Landscape sources">
        <div className="space-y-2 text-xs leading-relaxed [&_a]:underline">
          <p>
            Outside the detailed tile, weak aerial near-infrared response is illustrated with bare stems. This cannot
            establish tree death or its cause.
          </p>
          <p>
            <a href="https://planetarycomputer.microsoft.com/dataset/naip">USDA NAIP</a> · 2018, 2020 and 2022 aerial
            RGB and near infrared. Close-up points take colour from the selected photograph. Infrared uses NIR, red and
            green.
          </p>
          <p>
            <a href="https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a">Copernicus Sentinel-2 L2A</a> ·
            individual 10 m acquisitions. Colour is enhanced for display. Grey terrain indicates masked imagery. The
            timeline shows available captures.
          </p>
          <p>
            USGS 3DEP · The overview uses an 8 m terrain grid and regional peaks. Inside the active tile, Landscape uses
            1 m terrain and asymmetric crowns from the selected survey. Dots only cover the detailed tile.
          </p>
          <p>
            <a href="https://planetarycomputer.microsoft.com/dataset/modis-64A1-061">NASA MODIS MCD64A1</a> · regional
            burn dates, July to September 2021. Includes all detected burns. The white ring marks this site.
          </p>
          <p>
            <a href="https://lfps.usgs.gov/arcgis/rest/services/Landfire_LF2016/LF2016_EVC_CONUS/ImageServer">
              LANDFIRE 2016 EVC
            </a>{' '}
            · reference estimates on the native Albers grid. Overlap alone cannot establish species, shrub presence or
            mortality.
          </p>
        </div>
      </CollapsibleSection>
    </>
  )
}
