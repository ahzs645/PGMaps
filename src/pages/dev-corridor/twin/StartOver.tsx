import { useRef, useState } from 'react'
import { AnchoredPopover } from '@/components/ui/anchored-popover'
import { Button } from '@/components/ui/button'
import { useTwin } from './store'

/** Puts the demonstration back to how it opens, once that is confirmed. */
export function StartOver() {
  const { startOver } = useTwin()
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="tw-textlink tw-startover"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Start over
      </button>
      <AnchoredPopover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchor}
        initialFocus
        role="dialog"
        ariaLabel="Start over"
        className="tw-confirm"
      >
        <p>
          <b>Clear everything you did here?</b>
          Your missions, decisions, requests, crossing finds, what-if branches and saved simulations go, at every place.
          The shift log stays. This cannot be undone.
        </p>
        <footer>
          <Button size="sm" variant="outline" onClick={() => setOpen(false)}>
            Keep them
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => {
              setOpen(false)
              startOver()
            }}
          >
            Start over
          </Button>
        </footer>
      </AnchoredPopover>
    </>
  )
}
