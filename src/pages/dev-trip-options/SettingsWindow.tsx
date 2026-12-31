/** What is set once for the whole trip: who goes, the currency and its rates, and where the file has its facts from. */
import { PanelDialog } from '@/components/ui/dialog-shell'
import { TabBar } from '@/components/ui/tab-bar'
import type { TripOptions } from '@/lib/tripOptions/model'
import type { DailyRates } from '@/lib/tripOptions/web/useDailyRates'
import { Rates, ShownIn } from './CurrencyControls'
import { PartyControl } from './PartyControl'
import type { Edit } from './shared'

export type SettingsTab = 'people' | 'currency' | 'sources'
export const settingsTab = (value: string | null): SettingsTab | null =>
  value === 'people' || value === 'currency' || value === 'sources' ? value : null

export function SettingsWindow({
  trip,
  party,
  daily,
  tab,
  onTab,
  onClose,
  edit,
}: {
  trip: TripOptions
  party: number
  daily: DailyRates
  tab: SettingsTab
  onTab: (tab: SettingsTab) => void
  onClose: () => void
  edit: Edit
}) {
  const tabs: { value: SettingsTab; label: string }[] = [
    { value: 'people', label: 'Travellers' },
    { value: 'currency', label: 'Currency' },
    ...(trip.sources.length ? [{ value: 'sources' as const, label: 'Sources' }] : []),
  ]
  return (
    <PanelDialog title="Trip settings" size="md" bodyClassName="p-0 workspace-sm:p-0" onClose={onClose}>
      <div className="sticky top-0 z-10 border-b bg-background px-4">
        <TabBar label="Trip settings" variant="underline" stretch value={tab} options={tabs} onChange={onTab} />
      </div>
      {/* One height for the tabs, so the window does not jump between them. */}
      <div className="min-h-[23rem] p-4">
        {tab === 'people' && <PartyControl trip={trip} party={party} edit={edit} />}
        {tab === 'currency' && (
          <div className="space-y-4">
            <ShownIn trip={trip} edit={edit} />
            <section className="space-y-3 border-t pt-4" aria-label="Exchange rates">
              <h3 className="text-xs font-semibold">Exchange rates</h3>
              <Rates trip={trip} daily={daily} edit={edit} />
            </section>
          </div>
        )}
        {tab === 'sources' && (
          <ul className="space-y-2 text-xs">
            {trip.sources.map(({ title, url }) => (
              <li key={title}>
                <a href={url} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
                  {title}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PanelDialog>
  )
}
