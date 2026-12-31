/** The active map layout owns revealing and focusing its search control. */
export const MAP_SEARCH_REQUEST = 'pgmaps:request-panel-search'

export function requestMapSearch(): boolean {
  const layout = document.querySelector('[data-map-layout-root="true"]')
  if (!layout) return false
  const trigger = document.activeElement
  const handled = !layout.dispatchEvent(new CustomEvent(MAP_SEARCH_REQUEST, { cancelable: true }))
  // A collapsed mobile sheet can still be inert when its layout effect first requests focus.
  // Wait for that exact panel to open, and never steal focus after the user has moved on.
  const input = handled && layout.querySelector<HTMLInputElement>('[inert] input[data-map-search-input="true"]')
  const panel = input && input.closest('[inert]')
  if (panel && input) {
    const observer = new MutationObserver(() => {
      if (input.closest('[inert]')) return
      observer.disconnect()
      clearTimeout(timeout)
      if (input.isConnected && document.activeElement === trigger && input.getClientRects().length) {
        input.focus({ preventScroll: true })
        input.select()
      }
    })
    const timeout = setTimeout(() => observer.disconnect(), 1000)
    observer.observe(panel, { attributes: true, attributeFilter: ['inert'] })
  }
  return handled
}
