'use dom'

import type { DOMProps } from 'expo/dom'
import { CloudCanvas, paper, type Report, type Request } from '@/components/map/cloudburst'
import { home, type Options } from '@/lib/cloudburst/model'

export default function TerrainDOM({
  options,
  request,
  report,
}: {
  options: Options
  request?: Request
  report(status: Report): Promise<void>
  dom?: DOMProps
}) {
  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: paper, userSelect: 'none' }}>
      <CloudCanvas options={options} initial={home} request={request} onReport={report} />
    </div>
  )
}
