const { withInfoPlist } = require('expo/config-plugins')

// The dev launcher adds Bonjour discovery and task-manager adds periodic fetch. Field uses
// task-manager only for a location track started by the person holding the phone.
module.exports = (config) =>
  withInfoPlist(config, (mod) => {
    const plist = mod.modResults
    delete plist.NSLocalNetworkUsageDescription
    delete plist.NSBonjourServices
    if (plist.UIBackgroundModes) plist.UIBackgroundModes = plist.UIBackgroundModes.filter((mode) => mode !== 'fetch')
    return mod
  })
