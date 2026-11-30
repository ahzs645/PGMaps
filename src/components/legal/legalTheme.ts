import { useEffect } from 'react'
import './legal-theme.css'
import './legal-page.css'

/** The class that gives a page the legal pages' palette (`legal-theme.css`). */
export const LEGAL_THEME_CLASS = 'lw-theme'

/**
 * IBM Plex for the legal pages, loaded once; the system faces stand in until it arrives, and
 * offline. Importing this module also brings the palette (`legal-theme.css`) and the pages' own
 * classes (`legal-page.css`, scoped under `.lw`).
 */
export function usePlexFonts() {
  useEffect(() => {
    const id = 'lw-plex-fonts'
    if (document.getElementById(id)) return
    const link = document.createElement('link')
    link.id = id
    link.rel = 'stylesheet'
    link.href =
      'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Serif:ital,wght@0,400;0,600;1,400&display=swap'
    document.head.appendChild(link)
  }, [])
}
