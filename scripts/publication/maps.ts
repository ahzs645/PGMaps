/** Study-specific frames are confined to the replication script. Maps of new data fit their own extents. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import proj4 from 'proj4'
import { buildFigure } from '../../src/features/publication/figure'
import { readOptions } from '../../src/features/publication/model'
import { readRelief } from '../../src/features/publication/research/relief'
import { readPublicationLayers } from '../publication-input'

const json = async (dir: string, file: string) => JSON.parse(await readFile(join(dir, file), 'utf8'))
const layer = async (dir: string, file: string) => (await readPublicationLayers(join(dir, file), file))[0]

export async function tennekes(dir: string) {
  const source = await layer(dir, 'density.geojson'),
    context = await layer(dir, 'outlines.geojson')
  context.credit = 'Natural Earth 4.1.1'
  const {
    london_bounds: [west, east, south, north],
  } = await json(dir, 'details.json')
  const metresPerUnit = (north - south) / (0.96 * 1428)
  const bng = proj4(
    'EPSG:4326',
    '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +towgs84=446.448,-125.157,542.06,0.15,0.247,0.842,-20.489 +units=m +no_defs',
  )
  const options = readOptions(
    {
      design: 'density',
      field: 'lower',
      breaks: [50, 100, 250, 500],
      classField: 'class',
      legendTitle: 'Crimes per km²',
      title: 'Crimes in Greater London\nOctober 2015',
      credit:
        'Tennekes (2018) · UK police data · Contains public sector information licensed under the Open Government Licence v3.0',
    },
    source,
  )
  return buildFigure(
    { source, context, options },
    {
      project(lon, lat) {
        const [x, y] = bng.forward([lon, lat])
        return [918.5 + (x - (west + east) / 2) / metresPerUnit, 714 - (y - (north + south) / 2) / metresPerUnit]
      },
      metresPerUnit,
      description:
        'British National Grid (EPSG:27700). Precomputed 500 m binned Gaussian kernel from 83,287 incidents. Recalculated in R using the historical method. CC BY 3.0 graphic, redrawn in PGMaps.',
    },
  )
}

export async function caspari(dir: string) {
  const source = await layer(dir, 'uk-cells.geojson')
  const { lon0, lat0, sx, sy, tx, ty } = await json(dir, 'uk-projection.json')
  const options = readOptions(
    {
      design: 'cells',
      field: 'records',
      breaks: [3, 9, 18, 29, 44, 61, 81, 108, 149, 203, 263],
      title: 'Radiocarbon records per grid cell',
      credit:
        'Jendryke et al. (2024) · doi:10.6084/m9.figshare.25441795.v1 and 25441780.v1 · CC BY 4.0 · Natural Earth',
    },
    source,
  )
  const rad = Math.PI / 180,
    c = lat0 * rad
  return buildFigure(
    { source, options },
    {
      project(lon, lat) {
        const dl = (lon - lon0) * rad,
          phi = lat * rad
        return [
          tx + sx * Math.cos(phi) * Math.sin(dl),
          ty - sy * (Math.cos(c) * Math.sin(phi) - Math.sin(c) * Math.cos(phi) * Math.cos(dl)),
        ]
      },
      land: await json(dir, 'uk-land.geojson'),
      grid: await json(dir, 'uk-grid.geojson'),
      labels: [
        { text: 'United Kingdom', x: 1025, y: 1003 },
        { text: 'Ireland', x: 367, y: 1095 },
      ],
      description:
        '20,673 records aggregated in 1,450 occupied cells. Includes 1,144 reconstructed zero cells. Fitted orthographic display and inferred class thresholds. CC BY 4.0 adaptation.',
    },
  )
}

export async function elevation(dir: string) {
  const source = await layer(dir, 'elevation.geojson'),
    context = await layer(dir, 'zhouqu.geojson')
  context.credit = 'geoBoundaries gbOpen China, 2017'
  const options = readOptions(
    {
      design: 'susceptibility',
      field: 'level',
      classField: 'band',
      legendTitle: 'Elevation above EGM96 (m)',
      title: 'Elevation in Zhouqu County, Gansu',
      credit: 'NASA/NGA SRTM GL1, February 2000 · OpenTopography · DOI 10.5069/G9445JDF · CC BY 4.0 design',
    },
    source,
  )
  const relief = await readRelief(new Uint8Array(await readFile(join(dir, 'relief.tif'))).buffer, 'SRTM 30 m')
  return buildFigure({ source, context, options, relief })
}
export async function uddin(dir: string) {
  const layers = await readPublicationLayers(join(dir, 'dhaka.json'), 'dhaka')
  const source = layers.find((l) => l.id === 'cells')!,
    context = layers.find((l) => l.id === 'stations')!
  const options = readOptions(
    {
      design: 'corridor',
      contextLabelField: 'name',
      legendTitle: 'TOD index score signs',
      title: 'Dhaka MRT Line 6',
      dpi: 600,
      credit: 'Uddin et al. (2023) · CC BY 4.0 · 10.1371/journal.pone.0280275',
    },
    source,
  )
  return buildFigure({ source, context, options })
}
export async function wu(dir: string) {
  const source = await layer(dir, 'shenzhen-poi.csv')
  for (const attribute of source.attributes) {
    if (attribute.key === 'checkins') attribute.label = 'number of check-ins'
    if (attribute.key === 'users') attribute.label = 'number of users'
  }
  const options = readOptions(
    {
      design: 'ranks',
      field: 'checkins',
      secondField: 'users',
      title: 'Shenzhen check-ins and users',
      credit: 'Wu et al. (2016) · S1 unfiltered supplement · CC BY 4.0 · Different sample from published Fig. 2',
    },
    source,
  )
  return buildFigure({ source, options })
}
