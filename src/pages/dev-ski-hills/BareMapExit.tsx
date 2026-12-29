import { useEffect, useState } from 'react'
import { Eye } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const REST_MS = 2500

/** The way back from a map with its buttons hidden: out of the picture until the pointer moves, a tap or the keyboard. */
export function BareMapExit({ onExit }: { onExit: () => void }) {
  const [awake, setAwake] = useState(true)
  useEffect(() => {
    let timer = 0
    const wake = () => {
      setAwake(true)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setAwake(false), REST_MS)
    }
    wake()
    window.addEventListener('pointermove', wake)
    window.addEventListener('pointerdown', wake)
    window.addEventListener('keydown', wake)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', wake)
      window.removeEventListener('pointerdown', wake)
      window.removeEventListener('keydown', wake)
    }
  }, [])
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={onExit}
      className={cn(
        'absolute right-3 top-3 z-20 bg-background shadow-sm transition-opacity duration-300 focus-visible:opacity-100',
        !awake && 'opacity-0',
      )}
    >
      <Eye className="size-4" aria-hidden="true" />
      Show the buttons
    </Button>
  )
}
