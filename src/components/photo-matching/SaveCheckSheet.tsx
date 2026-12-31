/** Saves the photo and the scene as one picture with matching numbers. The camera's place goes in only when ticked. */
import { useState } from 'react'
import { FileImage } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { CheckboxField } from '@/components/ui/form-field'
import { downloadBlob } from '@/lib/download'
import type { ControlPair } from '@/lib/photoMatching/controlPose'
import { plainCredit, sheetMarks, sheetRows, type SheetFacts } from '@/lib/photoMatching/checkSheet'
import type { PairResidualRow } from '@/lib/photoMatching/pairResiduals'

import { drawCheckSheet } from './drawCheckSheet'

export function SaveCheckSheet({
  name,
  facts,
  pairs,
  rows,
  credits,
  pictures,
  disabled = false,
}: {
  /** The photo's file name. */
  name: string
  facts: SheetFacts
  pairs: readonly ControlPair[]
  rows: readonly PairResidualRow[]
  /** What the scene was drawn from. */
  credits: string
  /** Both pictures at one shape, drawn when asked. */
  pictures: () => Promise<{ photo: CanvasImageSource; scene: CanvasImageSource | null }>
  disabled?: boolean
}) {
  const [place, setPlace] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | { failed: string }>('idle')
  const save = async () => {
    setState('busy')
    try {
      const blob = await drawCheckSheet({
        title: name,
        size: facts.camera,
        ...(await pictures()),
        marks: sheetMarks(facts.camera, pairs, rows),
        rows: sheetRows(facts, { place }),
        credits: plainCredit(credits),
      })
      downloadBlob(blob, `${name.replace(/\.[^.]+$/, '')}-check.png`)
      setState('idle')
    } catch (error) {
      setState({ failed: error instanceof Error ? error.message : 'The sheet could not be drawn.' })
    }
  }
  return (
    <DisclosureRow title="Check sheet" summary="photo and model as one picture">
      <div className="space-y-2 text-xs">
        <CheckboxField label="Include the camera’s coordinates" checked={place} onCheckedChange={setPlace} />
        <Button
          type="button"
          size="sm"
          touchSize="default"
          variant="outline"
          disabled={disabled || state === 'busy'}
          onClick={() => void save()}
        >
          <FileImage />
          {state === 'busy' ? 'Drawing…' : 'Save check sheet'}
        </Button>
        {typeof state === 'object' && <p role="alert">{state.failed}</p>}
      </div>
    </DisclosureRow>
  )
}
