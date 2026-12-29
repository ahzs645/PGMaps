import { MobileFeatureCard } from '@/components/ui/mobile-feature-card'
import { StatGroup } from '@/components/ui/stat-group'
import { formatNumber } from '@/lib/format'
import { formatDate } from '../shared'
import { noticeKindColor, noticeKindLabel } from './noticeKinds'
import type { WaterFacility, WaterNoticeRow } from './types'
import { noticeSourceNames } from './utils'

const POPUP_NOTICE_LIMIT = 3

const sourceLabel = (notice: WaterNoticeRow) => noticeSourceNames(notice.source).join(' + ')

/** In the Notices view a point is its notices: what kind, and since when. */
function WaterNoticeLines({ notices, className }: { notices: WaterNoticeRow[]; className?: string }) {
  const shown = notices.slice(0, POPUP_NOTICE_LIMIT)
  return (
    <ul className={className ? `space-y-1.5 ${className}` : 'space-y-1.5'}>
      {shown.map((notice) => (
        <li key={notice.id} className="flex items-start gap-2">
          <span
            aria-hidden
            className="mt-1 h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: noticeKindColor(notice.kind) }}
          />
          <span className="min-w-0 flex-1">
            <span className="font-medium text-foreground">{noticeKindLabel(notice.kind)}</span>
            <span className="block text-muted-foreground">
              Since {formatDate(notice.date?.toISOString())}
              {sourceLabel(notice) ? ` · ${sourceLabel(notice)}` : ''}
            </span>
          </span>
        </li>
      ))}
      {notices.length > shown.length && (
        <li className="text-muted-foreground">
          {formatNumber(notices.length - shown.length)} more in the notice details
        </li>
      )}
    </ul>
  )
}

function WaterFacilityStats({ facility, className }: { facility: WaterFacility; className?: string }) {
  return (
    <StatGroup
      variant="tiles"
      size="sm"
      columns={3}
      className={className}
      items={[
        { label: 'samples', value: formatNumber(facility.bacteriologicalSamples + facility.chemicalResults) },
        { label: 'notices', value: formatNumber(facility.activeNotices) },
        { label: 'latest', value: formatDate(facility.lastSampleDate?.toISOString()), compact: true },
      ]}
    />
  )
}

function OpenReportButton({
  facility,
  notices,
  onOpenReport,
}: {
  facility: WaterFacility
  notices?: WaterNoticeRow[]
  onOpenReport: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpenReport}
      className="mt-3 w-full rounded-md bg-sky-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-sky-700 touch:min-h-10"
    >
      {facility.noticeOnly || notices ? 'Open notice details' : 'Open sampling report'}
    </button>
  )
}

export function WaterFacilityPopupCard({
  facility,
  notices,
  onOpenReport,
}: {
  facility: WaterFacility
  /** Given in the Notices view, where the card lists the notices rather than the sampling. */
  notices?: WaterNoticeRow[]
  onOpenReport: () => void
}) {
  return (
    <div className="w-72 text-xs">
      <div className="pr-6">
        <div className="font-semibold leading-snug text-foreground">{facility.name}</div>
        <div className="mt-1 text-muted-foreground">
          {facility.community || facility.address || 'No locality provided'}
        </div>
      </div>
      {notices ? (
        <WaterNoticeLines notices={notices} className="mt-3" />
      ) : (
        <WaterFacilityStats facility={facility} className="mt-3" />
      )}
      <OpenReportButton facility={facility} notices={notices} onOpenReport={onOpenReport} />
    </div>
  )
}

export function MobileWaterFacilityFeatureCard({
  facility,
  notices,
  onClose,
  onOpenReport,
}: {
  facility: WaterFacility
  notices?: WaterNoticeRow[]
  onClose: () => void
  onOpenReport: () => void
}) {
  return (
    <MobileFeatureCard
      title={facility.name}
      subtitle={facility.community || facility.address || 'No locality provided'}
      onClose={onClose}
    >
      {notices ? <WaterNoticeLines notices={notices} /> : <WaterFacilityStats facility={facility} />}
      <OpenReportButton facility={facility} notices={notices} onOpenReport={onOpenReport} />
    </MobileFeatureCard>
  )
}
