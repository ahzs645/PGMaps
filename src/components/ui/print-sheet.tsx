import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'

const Printing = createContext(false)

/** True inside a `PrintSheet`: lay a table out whole, with nothing left to scroll. */
export const usePrinting = () => useContext(Printing)

/**
 * What the browser's Print makes of a screen of panes. Panes clip to the window, so printing the page
 * itself gives one sheet of whatever was in view. While this is mounted, Print (the page's button or
 * the browser's own) draws `children` as an ordinary document instead, in the light theme, and leaves
 * the rest of the page out. It renders only for the print, already at the paper's width, so charts
 * measure themselves for the page. `src/index.css` hides everything else (`data-print-sheet`).
 */
export function PrintSheet({ children }: { children: () => ReactNode }) {
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    // The browser takes the page as soon as the event returns.
    const start = () => flushSync(() => setPrinting(true))
    const end = () => setPrinting(false)
    window.addEventListener('beforeprint', start)
    window.addEventListener('afterprint', end)
    return () => {
      window.removeEventListener('beforeprint', start)
      window.removeEventListener('afterprint', end)
    }
  }, [])
  if (!printing) return null
  return createPortal(
    <Printing.Provider value={true}>
      <div
        data-print-sheet=""
        data-theme="light"
        className="geo-toolkit pointer-events-none fixed left-0 top-0 -z-10 w-[7.25in] bg-background text-foreground print:static print:z-auto"
      >
        {children()}
      </div>
    </Printing.Provider>,
    document.body,
  )
}
