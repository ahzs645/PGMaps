import { useState } from 'react'
import { ChartNoAxesCombined } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FigureDialog, type FigureAction } from './FigureDialog'

/** For a figure with no graph on screen (a report's settings, a table). A graph uses `FigureMenu`. */
export function AnalysisFigureButton({ label = 'Report figure', ...action }: FigureAction) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        <ChartNoAxesCombined />
        {label}
      </Button>
      {open && <FigureDialog label={label} {...action} onClose={() => setOpen(false)} />}
    </>
  )
}
