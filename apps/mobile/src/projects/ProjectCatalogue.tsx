import type { ReactNode } from 'react'
import { FieldGroup, Text } from '@expo/ui'
import { BareRow } from '../components/native/BareRow'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
import { DownloadResults, matchingDownloads } from '../features/map/DownloadResults'
import type { Workspace } from '../maps/useMapWorkspace'
import type { Area } from '../offline/area'

type Props = {
  w: Workspace
  copies: readonly Area[]
  downloaded: boolean
  onChange(value: boolean): void
  children: ReactNode
}

export function ProjectCatalogue({ w, copies, downloaded, onChange, children }: Props) {
  if (!copies.length) return children
  const matches = downloaded ? matchingDownloads(copies, w.query.trim().toLowerCase()) : []
  return (
    <>
      <FieldGroup.Section>
        <BareRow>
          <SegmentedPicker
            label="Project library"
            options={[
              { value: 'browse', label: 'Browse' },
              { value: 'downloaded', label: 'Downloaded (' + copies.length + ')' },
            ]}
            value={downloaded ? 'downloaded' : 'browse'}
            onChange={(scope) => onChange(scope === 'downloaded')}
          />
        </BareRow>
      </FieldGroup.Section>
      {!downloaded ? (
        children
      ) : matches.length ? (
        <DownloadResults w={w} areas={matches} />
      ) : (
        <FieldGroup.Section>
          <Text>No matching downloaded projects.</Text>
        </FieldGroup.Section>
      )}
    </>
  )
}
