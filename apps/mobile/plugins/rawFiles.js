// The files Field imports with Vite's `?raw`: text kept outside the native JS bundle, each with the name of the module
// metro.config.js writes for it. Metro resolves no other `?raw` import; scripts/check-shared-paths.mjs reads this list
// too, and names one the app imports that is not here.
const SPATIAL = 'packages/legal-rules/spatial/'
const INDOOR = 'src/pages/dev-indoor-maps/'
const RIDE = 'vendor/hart-ski-hill/'

const named = (folder, names) => names.map((name) => ({ file: folder + name, name }))

module.exports = [
  ...named(SPATIAL, ['prince-george-bia-9507.geojson', 'prince-george-schedule-j.geojson']),
  // The UNBC visitor's public drawings.
  ...named(INDOOR, [
    'unbc-187676.geojson',
    'unbc-187677.geojson',
    'unbc-187629.geojson',
    'campus-roads.json',
    'campus-site.json',
    'trails.json',
    'campus-paths.json',
    'path-edits.json',
    'approaches.json',
    'facility-floors.json',
    'facility-cells.json',
    'locker-banks.json',
    'model-numbers.json',
    'campus-directory.json',
    'campus-marks.json',
    'route-obstacles.json',
  ]),
  // The DOM ride's own scoped stylesheet. The hills themselves load from the website (src/ski/storage.ts).
  { file: RIDE + 'src/ride.css', name: 'ski-ride.css' },
]
