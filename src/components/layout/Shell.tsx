import { useState, type ReactNode } from 'react'
import { useMatch, useSearchParams } from 'react-router-dom'
import { fieldMapHost, SKI_PATH } from '@/pages/dev-ski-hills/fieldMap'
import { cn } from '@/lib/utils'
import { NotificationProvider } from '@/components/ui/notification'
import { AppUpdateNotice } from '@/updates/AppUpdateNotice'
import { standaloneSite } from '@/lib/standalone'
import { HeaderTarget, StandaloneHeader } from './StandaloneHeader'
import { Navbar } from './Navbar'
import { InventoryCopyNotice } from '@/components/ui/inventory-copy-notice'

interface ShellProps {
  children: ReactNode
}

export function Shell({ children }: ShellProps) {
  const [actions, setActions] = useState<HTMLDivElement | null>(null)
  const site = standaloneSite === 'invalid' ? null : standaloneSite
  const weatherStudio = useMatch('/dev/weather-studio')
  const corridor = useMatch('/dev/corridor')
  const siteDiagram = useMatch('/dev/site-diagram')
  const simulator = useMatch('/dev/michael-simulator')
  const [params] = useSearchParams()
  const inField = useMatch(SKI_PATH) && fieldMapHost(params)
  // One notification stack for the whole app, so notices from different pages stack instead of overlapping.
  return (
    <NotificationProvider>
      <div
        className={cn('flex h-full flex-col overflow-hidden', (inField || site) && '[--pgmaps-toolbar-top:0.75rem]')}
      >
        <a
          href="#main-content"
          onClick={() => document.getElementById('main-content')?.focus()}
          className="sr-only fixed left-3 top-3 z-overlay rounded-md bg-background px-4 py-2 text-sm font-semibold text-foreground shadow-lg focus:not-sr-only focus:outline-none focus:ring-2 focus:ring-ring"
        >
          Skip to main content
        </a>
        {site ? (
          <StandaloneHeader site={site} actions={setActions} />
        ) : (
          !corridor && !siteDiagram && !simulator && !weatherStudio && !inField && <Navbar />
        )}
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-auto focus:outline-none">
          <HeaderTarget.Provider value={actions}>{children}</HeaderTarget.Provider>
        </main>
        <AppUpdateNotice />
        {!site && <InventoryCopyNotice />}
      </div>
    </NotificationProvider>
  )
}
