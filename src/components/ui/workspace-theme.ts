import { useWorkspace } from '@pgmaps/geo-toolkit/workspace/workspace-context'

/**
 * The theme class for a menu or panel that renders outside its workspace. A workspace that is always dark sits in
 * a page that may be light, so what it opens has to carry the theme over; elsewhere the page's own theme holds.
 */
export const useWorkspaceThemeClass = () => (useWorkspace()?.theme === 'dark' ? 'dark' : '')
