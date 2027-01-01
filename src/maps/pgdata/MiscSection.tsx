import { lazy, Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'
import { SectionTabsBar } from '@/components/layout/SectionTabsBar'
import { MapLoader } from '@/components/ui/map-loader'
import { MISC_TABS, parseMiscDataTab, type MiscDataTab } from './miscDataTabs'

const BoundariesSection = lazy(() => import('@/maps/boundaries/BoundariesSection'))
const MiscDataSection = lazy(() => import('./MiscDataSection'))

export default function MiscSection() {
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = parseMiscDataTab(searchParams.get('tab'))

  function setActiveTab(tab: MiscDataTab) {
    if (tab === activeTab) return
    // Boundary shares own their query string. Don't carry settings between the two maps.
    const params = new URLSearchParams(tab === 'boundaries' || activeTab === 'boundaries' ? '' : searchParams)
    if (tab === 'canue') params.delete('tab')
    else params.set('tab', tab)
    // An open table belongs to the tab it was opened on.
    params.delete('table')
    params.delete('row')
    // So does an open timeline, whose date every map keeps under the same name.
    params.delete('date')
    params.delete('window')
    setSearchParams(params)
  }

  const tabsBar = <SectionTabsBar tabs={MISC_TABS} activeTab={activeTab} onTabChange={setActiveTab} />
  if (activeTab !== 'boundaries') return <MiscDataSection activeTab={activeTab} tabsBar={tabsBar} />

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {tabsBar}
      <div className="relative min-h-0 flex-1">
        <Suspense fallback={<MapLoader label="Loading boundaries" />}>
          <BoundariesSection />
        </Suspense>
      </div>
    </div>
  )
}
