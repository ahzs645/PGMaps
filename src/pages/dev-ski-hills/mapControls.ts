/** On a map with its buttons hidden: a phone's sheet is out of sight, so nothing keeps clear of it. */
export const BARE_MAP = '[--map-mobile-sheet-visible-height:0px]'

// Leave the button exposed on wide maps. If the panel covers it, Escape puts the
// button back under the stationary pointer and its hover immediately reopens the panel.
export const LAYERS_BESIDE_BUTTON = 'md:[&>[role=group]]:right-full'
