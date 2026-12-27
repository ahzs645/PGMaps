// The files Field imports with Vite's `?raw`: text kept outside the native JS bundle, each with the name of the module
// metro.config.js writes for it. Metro resolves no other `?raw` import; scripts/check-shared-paths.mjs reads this list
// too, and names one the app imports that is not here.
const path = require('node:path')
const fs = require('node:fs')
const SKI = 'src/pages/dev-ski-hills/data/'
const SPATIAL = 'packages/legal-rules/spatial/'
const INDOOR = 'src/pages/dev-indoor-maps/'
const RIDE = 'vendor/hart-ski-hill/'

const named = (folder, names, prefix = '') => names.map((name) => ({ file: folder + name, name: prefix + name }))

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
  // Trail files stay text until Ski Hills opens. The DOM ride uses the game's own scoped stylesheet.
  ...named(
    SKI,
    fs.readdirSync(path.resolve(__dirname, '../../..', SKI)).filter((name) => name.endsWith('.json')),
    'ski-',
  ),
  { file: RIDE + 'src/ride.css', name: 'ski-ride.css' },
  ...Object.keys(require('../src/ski/packages.json').packages).flatMap((folder) =>
    ['forest', 'roads', 'buildings'].map((name) => ({
      file: RIDE + 'public/hills/' + folder + '/' + name + '.geojson',
      name: 'ski-' + folder + '-' + name,
    })),
  ),
]
