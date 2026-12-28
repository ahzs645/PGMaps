import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'

type Lead = { round: number; report(round: number, titled: boolean): void; changed(): void }

/** The form a section is in, which wants to know how it opens. */
export const FormLeadContext = createContext<Lead | null>(null)

/**
 * Whether a form's first section has no title. SwiftUI then leaves a gap under the navigation bar about the height of
 * the missing title, and only the sections know: a panel's first one changes as its data loads and as the person moves
 * through it. Layout effects run in the order the sections are drawn, so the first to report in a round is the first in
 * the form. A section that comes, goes or changes its title starts another round.
 */
export function useFormLead() {
  const [round, again] = useState(0)
  const [untitled, set] = useState(false)
  const heard = useRef(-1)
  const lead = useMemo<Lead>(
    () => ({
      round,
      report: (from, titled) => {
        if (heard.current === from) return
        heard.current = from
        set(!titled)
      },
      changed: () => again((n) => n + 1),
    }),
    [round],
  )
  return { lead, untitled }
}

/** A section's side. `titled` is undefined while it is hidden. */
export function useLeadSection(titled: boolean | undefined) {
  const lead = useContext(FormLeadContext)
  const inForm = !!lead
  const changed = useRef<(() => void) | undefined>(undefined)
  changed.current = lead?.changed
  useLayoutEffect(() => {
    if (!inForm || titled === undefined) return
    changed.current?.()
    return () => changed.current?.()
  }, [inForm, titled])
  const round = lead?.round
  useLayoutEffect(() => {
    if (lead && titled !== undefined) lead.report(lead.round, titled)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once a round
  }, [round, titled])
}
