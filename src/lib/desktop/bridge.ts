export { desktopBridge } from './environment'

/** A request id for the bridge's progress events and cancels. */
export const bridgeRequestId = () => crypto.randomUUID().replace(/-/g, '')
