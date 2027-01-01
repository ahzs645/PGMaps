/** One per secondary view. Created and discarded with the current plot.
 * Only allowlisted display settings belong in code. Local files and products stay in memory.
 */
export interface PanelSession {
  initialHash: string
  code?: string
  local?: unknown
}

export type SavedPanel = 'counts' | 'rasters' | 'dates'
export type PlotSessions = Record<SavedPanel, PanelSession>

export function plotSessions(hash: string): PlotSessions {
  const panel = new URLSearchParams(hash.slice(1, 2001)).get('panel')
  const start = (name: SavedPanel) => ({ initialHash: panel === name ? hash : '' })
  return { counts: start('counts'), rasters: start('rasters'), dates: start('dates') }
}

/** Persist a committed panel snapshot for later visits. Only the separately
 * encoded display settings can be copied by the Share action. */
export function savePanelSession(session: PanelSession, local: unknown, code: string) {
  session.local = local
  session.code = code
}
