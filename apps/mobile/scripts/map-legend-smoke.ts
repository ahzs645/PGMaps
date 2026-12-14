// Run from the repository root with the iOS development client open on a map.
// npx tsx apps/mobile/scripts/map-legend-smoke.ts > /tmp/pgmaps-legends.yaml
// maestro test --test-output-dir /tmp/pgmaps-legends /tmp/pgmaps-legends.yaml
import { MAP_APPS } from '../../../packages/map-apps/src/catalogue'
import { cityView } from '../../../packages/map-apps/src/controls'

const { lng, lat, z } = cityView
const flow = ['appId: com.pgmaps.mobile.dev', '---', '- setOrientation: PORTRAIT']
for (const app of MAP_APPS) {
  // Projects opens a catalogue. ios-story-reader.yaml tests the chapter key on a real map.
  if (app.id === 'projects') continue
  const title = app.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  flow.push(
    '- openLink: "pgmaps-field-dev://map/' + app.id + '?lng=' + lng + '&lat=' + lat + '&z=' + z + '"',
    '- extendedWaitUntil:',
    '    visible: ' + JSON.stringify(title + '.*'),
    '    timeout: 35000',
    '- extendedWaitUntil:',
    '    visible:',
    '      id: open-legend',
    '    timeout: 40000',
    '- waitForAnimationToEnd',
    '- takeScreenshot: map-' + app.id,
    '- tapOn:',
    '    id: open-legend',
    '- assertVisible: "Map legend"',
    '- waitForAnimationToEnd',
    '- takeScreenshot: key-' + app.id,
    '- tapOn: Close',
  )
}
console.log(flow.join('\n'))
