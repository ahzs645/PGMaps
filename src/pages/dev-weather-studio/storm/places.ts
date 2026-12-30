import type { Place } from './annotations'

// Local labels are listed in display priority order for the atlas and 3D scenes.
// The Canadian coordinates are from the 23 December 2026 NRCan CGNDB release.
// https://ftp.maps.canada.ca/pub/nrcan_rncan/vector/geobase_cgn_toponyme/prov_csv_eng/cgn_bc_csv_eng.zip
export const placeAttribution =
  '<a href="https://natural-resources.canada.ca/maps-tools-publications/maps/geographical-names-canada/download-geographical-names-data">Natural Resources Canada · CGNDB</a>. ' +
  'Contains information licensed under the <a href="https://open.canada.ca/en/open-government-licence-canada">Open Government Licence – Canada</a>. ' +
  '<a href="https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.2024.html">U.S. Census Bureau 2024 Gazetteer</a> · ' +
  '<a href="https://www.usgs.gov/volcanoes/mount-baker">USGS Mount Baker</a>'

// CGNDB JABNO, JBRIK, JCVCC, JCVCJ, JBFGB, JBOBQ. Bellingham uses the
// 2024 Census place internal point. Mount Baker uses the USGS volcano location.
// https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_gaz_place_53.txt
export const fraserPlaces: Place[] = [
  { name: 'Abbotsford', longitude: -122.329167, latitude: 49.052222 },
  { name: 'Vancouver', longitude: -123.113889, latitude: 49.261111 },
  { name: 'Chilliwack', longitude: -121.950833, latitude: 49.157778 },
  { name: 'Squamish', longitude: -123.155833, latitude: 49.698056 },
  { name: 'Hope', longitude: -121.441389, latitude: 49.38 },
  { name: 'Victoria', longitude: -123.364722, latitude: 48.428333 },
  { name: 'Bellingham', longitude: -122.470179, latitude: 48.753442 },
  { name: 'Mt Baker', longitude: -121.813, latitude: 48.777 },
]

// CGNDB JBLVS, JBNTS, JCVCK, JAGOX, JCXMG, JBJSJ, JBSWI, JCUJZ, JBGLM, JBSRF, JAQFK, JBDVC.
export const interiorPlaces: Place[] = [
  { name: 'Prince George', longitude: -122.745278, latitude: 53.913056 },
  { name: 'Quesnel', longitude: -122.493611, latitude: 52.979722 },
  { name: 'Vanderhoof', longitude: -124.0075, latitude: 54.0175 },
  { name: 'Fort St. James', longitude: -124.259167, latitude: 54.444444 },
  { name: 'Fraser Lake', longitude: -124.843889, latitude: 54.060278 },
  { name: 'Wells', longitude: -121.56667, latitude: 53.1 },
  { name: 'Bear Lake', longitude: -122.66667, latitude: 54.5 },
  { name: 'Hixon', longitude: -122.58333, latitude: 53.416667 },
  { name: 'Dome Creek', longitude: -121.03333, latitude: 53.75 },
  { name: 'Upper Fraser', longitude: -121.93333, latitude: 54.116667 },
  { name: 'Nazko', longitude: -123.6180556, latitude: 52.9997222 },
  { name: 'Tachie', longitude: -124.7319444, latitude: 54.6527778 },
]

// U.S. Census Bureau, Florida place internal points, 2024.
// https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_gaz_place_12.txt
export const tampaPlaces: Place[] = [
  { name: 'Tampa', longitude: -82.479673, latitude: 27.970086 },
  { name: 'Sarasota', longitude: -82.543721, latitude: 27.338257 },
  { name: 'Lakeland', longitude: -81.954772, latitude: 28.055496 },
  { name: 'Fort Myers', longitude: -81.831673, latitude: 26.61982 },
  { name: 'St. Petersburg', longitude: -82.644131, latitude: 27.762727 },
  { name: 'Clearwater', longitude: -82.771256, latitude: 27.979419 },
  { name: 'Punta Gorda', longitude: -82.065812, latitude: 26.897754 },
  { name: 'Arcadia', longitude: -81.858429, latitude: 27.221209 },
  { name: 'Zephyrhills', longitude: -82.179024, latitude: 28.240721 },
  { name: 'Wauchula', longitude: -81.810087, latitude: 27.546903 },
  { name: 'Venice', longitude: -82.41519, latitude: 27.116973 },
  { name: 'Bonita Springs', longitude: -81.784234, latitude: 26.355011 },
]

/** Natural Earth uses different label points, including “Ft. Myers” about
 * 3.6 km from the census point. Keep distant namesakes such as Vancouver, WA. */
export function samePlace(a: Place, b: Place) {
  return (
    Math.abs(a.latitude - b.latitude) < 0.05 &&
    Math.abs(a.longitude - b.longitude) < 0.05 &&
    a.name.replace(/^Ft\. /, 'Fort ') === b.name.replace(/^Ft\. /, 'Fort ')
  )
}
