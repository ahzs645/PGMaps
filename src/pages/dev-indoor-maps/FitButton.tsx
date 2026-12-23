import { createContext, use } from 'react'
import { createPortal } from 'react-dom'
import { Focus } from 'lucide-react'
import { MapControlButton } from '@/components/ui/map-control-button'

/** The place kept for it among the map's own controls, by the compass. */
export const FitSlot = createContext<HTMLElement | null>(null)

/** Brings everything back into view. Each view of the map says what that is. */
export function FitButton({ label, onClick }: { label: string; onClick: () => void }) {
  const slot = use(FitSlot)
  return (
    slot &&
    createPortal(
      <MapControlButton label={label} onClick={onClick}>
        <Focus className="size-4" aria-hidden="true" />
      </MapControlButton>,
      slot,
    )
  )
}
