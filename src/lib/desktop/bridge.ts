/**
 * The desktop bridge if this page runs in PGMaps Desktop, else `null`: on the web every caller
 * keeps its browser path (for LidarBC, download then load). See `contract.ts`.
 */
import { DESKTOP_BRIDGE_VERSION, type DesktopBridge } from './contract'

export function desktopBridge(): DesktopBridge | null {
  const bridge = (globalThis as { pgmapsDesktop?: unknown }).pgmapsDesktop
  return typeof bridge === 'object' &&
    bridge !== null &&
    (bridge as { version?: unknown }).version === DESKTOP_BRIDGE_VERSION
    ? (bridge as DesktopBridge)
    : null
}

/** A request id for the bridge's progress events and cancels. */
export const bridgeRequestId = () => crypto.randomUUID().replace(/-/g, '')
