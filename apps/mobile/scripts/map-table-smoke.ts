// From the repo root, run npx tsx apps/mobile/scripts/map-table-smoke.ts > /tmp/pgmaps-tables.yaml
// Start the development client with no open sheet, then run maestro test /tmp/pgmaps-tables.yaml.
import { MAP_APPS } from '../../../packages/map-apps/src/catalogue'
import { cityView } from '../../../packages/map-apps/src/controls'

const { lng, lat, z } = cityView
const flow = ['appId: com.pgmaps.mobile.dev', '---', '- setOrientation: PORTRAIT']
for (const app of MAP_APPS) {
  const title = app.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  flow.push(
    '- openLink: "pgmaps-field-dev://map/' + app.id + '?lng=' + lng + '&lat=' + lat + '&z=' + z + '"',
    '- extendedWaitUntil:',
    '    visible: ' + JSON.stringify(title + '.*'),
    '    timeout: 35000',
  )
  if (app.id === 'parcelmap') {
    flow.push('- assertNotVisible: "Map table"')
    continue
  }
  if ('openResults' in app && app.openResults) {
    flow.push('- assertVisible: "Back to Maps"', '- assertNotVisible: "Table"', '- tapOn: "Explore"')
    continue
  }
  flow.push('- extendedWaitUntil:', '    visible: "Map table"', '    timeout: 40000', '- tapOn: "Map table"')
  flow.push(
    '- extendedWaitUntil:',
    '    visible:',
    '      id: "table-row-0"',
    '    timeout: 25000',
    '- tapOn:',
    '    id: "table-row-0"',
    '- assertVisible: "Table"',
    '- tapOn: "Table"',
    '- assertVisible: "Sort by Name"',
    '- tapOn: "Close"',
  )
}
console.log(flow.join('\n'))
