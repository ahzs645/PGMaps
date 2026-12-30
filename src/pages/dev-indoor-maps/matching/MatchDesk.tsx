/**
 * The matching page as panels under a ribbon: the photo with the model over it, the campus from above, and the steps.
 * What it shows and does is the page's own (`CampusPhotoWorkspace.tsx`), which on a phone puts the same parts in its sheet.
 */
import type { ReactNode } from 'react'
import { StepToolGate } from '@/components/interfaces/StepToolGate'
import type { Opened } from '@/components/interfaces/stepTool'
import { StepWorkspace, useStepWorkspace } from '@/components/interfaces/StepWorkspace'
import { workspaceNotice } from '@/components/interfaces/WorkspaceNotice'
import type { CommandState } from '@/components/interfaces/workspaceKit'
import { StyledSelect } from '@/components/ui/styled-select'
import { MATCH_TOOL, type MatchCommand, type MatchPane, type MatchStep } from './tool'

interface Props {
  back: ReactNode
  /** The building model in use. */
  place: string
  status: string
  /** What went wrong, or was just done. */
  notice?: { text: string; error?: boolean; dismiss?: () => void }
  photos: readonly { name: string; state: string }[]
  index: number
  onSelect: (index: number) => void
  states: Record<MatchCommand, CommandState>
  onCommand: (id: MatchCommand) => void
  steps: Record<MatchStep, ReactNode>
  views: Record<MatchPane, ReactNode>
}

export default function MatchDesk(props: Props) {
  return <StepToolGate tool={MATCH_TOOL}>{(opened) => <Desk {...props} opened={opened} />}</StepToolGate>
}

function Desk({
  back,
  place,
  status,
  notice,
  photos,
  index,
  onSelect,
  states,
  onCommand,
  steps,
  views,
  opened,
}: Props & { opened: Opened<typeof MATCH_TOOL> }) {
  const workspace = useStepWorkspace(MATCH_TOOL, opened, photos.length ? 'match' : 'photos')
  return (
    <StepWorkspace
      state={workspace}
      back={back}
      place={place}
      status={status}
      notice={workspaceNotice(notice, { dismiss: notice?.dismiss })}
      widgets={{
        photo: (
          <StyledSelect
            aria-label="Photo to match"
            className="h-7 w-56 text-xs"
            value={photos.length ? String(index) : ''}
            disabled={!photos.length}
            onChange={(event) => onSelect(Number(event.target.value))}
          >
            {!photos.length && <option value="">No photo is open</option>}
            {photos.map(({ name, state }, i) => (
              <option key={i} value={String(i)}>
                {photos.length > 1 ? `${i + 1}. ` : ''}
                {name} ({state})
              </option>
            ))}
          </StyledSelect>
        ),
      }}
      states={states}
      presentations={{ save: { captionFrom: 'lg', emphasis: 'primary' } }}
      onCommand={onCommand}
      steps={steps}
      views={views}
    />
  )
}
