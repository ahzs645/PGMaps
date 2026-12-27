const { withInfoPlist } = require('expo/config-plugins')

// The dev launcher adds Bonjour discovery and task-manager adds periodic fetch. Field uses
// task-manager only for a location track started by the person holding the phone, and the local
// network only to fetch a file whose code they scanned (docs/library-and-sharing.md).
module.exports = (config) =>
  withInfoPlist(config, (mod) => {
    const plist = mod.modResults
    plist.NSLocalNetworkUsageDescription =
      'PGMaps Field fetches a file from your computer after you scan the code it shows.'
    delete plist.NSBonjourServices
    if (plist.UIBackgroundModes) plist.UIBackgroundModes = plist.UIBackgroundModes.filter((mode) => mode !== 'fetch')
    return mod
  })
