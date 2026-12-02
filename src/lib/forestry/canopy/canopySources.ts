/**
 * The canopy height sources the road plan offers, and why the others are not offered. Three draw on
 * the plan: Meta CHM v2 (Source Cooperative COGs), ETH's 2020 map (Esri's Living Atlas tiles) and a
 * canopy height model the person loads from their own files (LiDAR, a licensee's). The rest are
 * listed with what keeps them out of a browser, checked on 2 December 2026, and where to get them for
 * GIS. Every one is a model or a sample except the person's own LiDAR. DOM and network free.
 */

export type CanopySourceId =
  | 'meta-chm-v2'
  | 'eth-2020'
  | 'own-chm'
  | 'meta-chm-v1'
  | 'glad-2019'
  | 'scanfi'
  | 'ntems-2022'
  | 'gedi-icesat2'

/** A source the plan reads itself. */
export type DrawnCanopySourceId = 'meta-chm-v2' | 'eth-2020' | 'own-chm'

export interface CanopySource {
  id: CanopySourceId
  /** As the picker and the legend name it. */
  label: string
  /** Grid, date and method, one line. */
  detail: string
  /** The dataset's own page. */
  page: string
  /** The credit drawn on the map and written in saved files. */
  credit: string
  /** Why the plan cannot read it, where it cannot. */
  unavailable?: string
  /** How to use it instead, where the plan cannot read it. */
  instead?: string
}

export const ETH_CHM_CREDIT =
  'Canopy height 2020 © Lang et al., ETH Zürich (CC BY 4.0), served by Esri ArcGIS Living Atlas'

export const CANOPY_SOURCES: readonly CanopySource[] = [
  {
    id: 'meta-chm-v2',
    label: 'Meta CHM v2',
    detail: 'About 0.7 m, modelled from Maxar imagery of 2012–2020 (2026 release)',
    page: 'https://source.coop/tge-labs/meta-chm-v2',
    credit:
      'Canopy height © Meta Data for Good (CHM v2, CC BY 4.0); cloud-native copy by Taylor Geospatial Engine Labs',
  },
  {
    id: 'eth-2020',
    label: 'ETH Global Canopy Height 2020',
    detail: '10 m, modelled from Sentinel-2 and GEDI for 2020 (Lang et al. 2023)',
    page: 'https://langnico.github.io/globalcanopyheight',
    credit: ETH_CHM_CREDIT,
  },
  {
    id: 'own-chm',
    label: 'Your canopy height model (GeoTIFF)',
    detail: 'A canopy height model from your own files: LidarBC, a licensee, a drone survey',
    page: 'https://lidar.gov.bc.ca/',
    credit: 'Canopy height from your own files',
  },
  {
    id: 'meta-chm-v1',
    label: 'Meta CHM v1',
    detail: 'About 1 m, modelled from Maxar imagery (2024); replaced by CHM v2',
    page: 'https://registry.opendata.aws/dataforgood-fb-forests/',
    credit: 'Canopy height © Meta Data for Good (CHM v1, CC BY 4.0)',
    unavailable: "Amazon's bucket answers byte ranges but sends no CORS headers, so a web page may not read it.",
    instead:
      'Download the zoom-9 quadkey tiles from s3://dataforgood-fb-data/forests/v1/alsgedi_global_v6_float/chm/ (no sign-in) and load one as your canopy height model.',
  },
  {
    id: 'glad-2019',
    label: 'UMD/GLAD forest canopy height 2019',
    detail: '30 m, modelled from Landsat and GEDI; saturates above about 30 m',
    page: 'https://glad.umd.edu/dataset/gedi',
    credit: 'Forest canopy height 2019 © Potapov et al., UMD GLAD',
    unavailable: "GLAD's server sends no CORS headers, and North America is one 5.7 GB file.",
    instead: 'Download Forest_height_2019_NAM.tif from GLAD, clip it to your area in GIS, and load the clip.',
  },
  {
    id: 'scanfi',
    label: 'SCANFI v2 (NRCan)',
    detail: '30 m for Canada: height, closure, biomass, age and species every 5 years, 1985–2025',
    page: 'https://open.canada.ca/data/en/dataset/18e6a919-53fd-41ce-b4e2-44a9707c52dc',
    credit: 'SCANFI © Natural Resources Canada (Open Government Licence – Canada)',
    unavailable:
      "NRCan's server sends no CORS headers, and each national layer is about 3 GB; only species layers are on ArcGIS Online.",
    instead:
      'Download a height layer from Open Government, clip it to your area, and load the clip. It is the one source here that dates openings.',
  },
  {
    id: 'ntems-2022',
    label: 'NTEMS forest canopy height 2022 (CFS)',
    detail: '30 m for Canada, yearly from Landsat and airborne LiDAR; strategic, not operational',
    page: 'https://app.geo.ca/en-ca/map-browser/record/016d2624-30b4-45f3-87d7-30b06c6a30ca',
    credit: 'Forest canopy height 2022 © Canadian Forest Service, NTEMS',
    unavailable:
      "NFIS's map service sends no CORS headers and took 13 s for one 256 px image; the data is one national ZIP.",
    instead: 'Download CA_canopy_height_2022.zip from opendata.nfis.org, clip it to your area, and load the clip.',
  },
  {
    id: 'gedi-icesat2',
    label: 'GEDI and ICESat-2 (satellite LiDAR)',
    detail: 'Laser footprints and photons along orbit tracks, not a map',
    page: 'https://slideruleearth.io/',
    credit: 'NASA GEDI and ICESat-2 via SlideRule',
    unavailable:
      'Tracks hundreds of metres apart, not a surface. GEDI does reach Prince George, but the one 2024 pass over the reference block had no usable shot.',
    instead: "ICESat-2's ground photons are Review's ground check; its canopy heights read about 5 m low.",
  },
]

export const canopySource = (id: CanopySourceId) => CANOPY_SOURCES.find((s) => s.id === id)!

export const isDrawnSource = (id: CanopySourceId): id is DrawnCanopySourceId =>
  id === 'meta-chm-v2' || id === 'eth-2020' || id === 'own-chm'
