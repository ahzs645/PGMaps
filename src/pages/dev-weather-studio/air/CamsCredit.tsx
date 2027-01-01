import { useState } from 'react'
import { ExternalLink } from '@/components/ui/text-button'
import type { CamsField } from './cams'
import { BC_REPLAY_TIME } from '../forecast/types'
import { camsCitation, camsNotice, CAMS_DOI, CAMS_LICENSE, CAMS_PROCESSING } from './camsAttribution'

export function CamsCredit({
  time,
  replay = false,
  field = 'pm25',
}: {
  time: number | null
  replay?: boolean
  field?: CamsField
}) {
  const [opened] = useState(Date.now)
  const accessed = replay ? BC_REPLAY_TIME : opened
  const processing =
    replay || field === 'pm25'
      ? CAMS_PROCESSING
      : 'PGMaps displays hourly ' +
        (field === 'dust' ? 'near-surface mineral dust' : 'whole-column aerosol optical depth') +
        ' from Open-Meteo on a 9 × 7 sample grid with bilinear interpolation.'
  return (
    <details className="space-y-1 text-[11px] leading-4 text-muted-foreground">
      <summary className="cursor-pointer text-foreground">Copernicus CAMS · CC BY 4.0</summary>
      <p>{processing}</p>
      <p>{camsCitation(accessed)}</p>
      <p>{camsNotice(time ?? accessed)}</p>
      <div className="flex flex-wrap gap-x-4">
        <ExternalLink href={CAMS_DOI}>CAMS catalogue</ExternalLink>
        <ExternalLink href={CAMS_LICENSE}>CC BY 4.0</ExternalLink>
      </div>
    </details>
  )
}
