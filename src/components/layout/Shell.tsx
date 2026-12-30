import { ReactNode } from 'react'
import { useMatch, useSearchParams } from 'react-router-dom'
import { fieldMapHost, SKI_PATH } from '@/pages/dev-ski-hills/fieldMap'
import { cn } from '@/lib/utils'
import { NotificationProvider } from '@/components/ui/notification'
import { AppUpdateNotice } from '@/updates/AppUpdateNotice'
import { Navbar } from './Navbar'
import { InventoryCopyNotice } from '@/components/ui/inventory-copy-notice'

interface ShellProps {
  children: ReactNode
}

export function Shell({ children }: ShellProps) {
  const weatherStudio = useMatch('/dev/weather-studio')
  const corridor = useMatch('/dev/corridor')
  const simulator = useMatch('/dev/michael-simulator')
  const [params] = useSearchParams()
  const inField = useMatch(SKI_PATH) && fieldMapHost(params)
  // One notification stack for the whole app, so notices from different pages stack instead of overlapping.
  return (
    <NotificationProvider>
      <div className={cn('flex h-full flex-col overflow-hidden', inField && '[--pgmaps-toolbar-top:0.75rem]')}>
        <a
          href="#main-content"
          onClick={() => document.getElementById('main-content')?.focus()}
          className="sr-only fixed left-3 top-3 z-overlay rounded-md bg-background px-4 py-2 text-sm font-semibold text-foreground shadow-lg focus:not-sr-only focus:outline-none focus:ring-2 focus:ring-ring"
        >
          Skip to main content
        </a>
        {!corridor && !simulator && !weatherStudio && !inField && <Navbar />}
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-auto focus:outline-none">
          {children}
        </main>
        <AppUpdateNotice />
        <InventoryCopyNotice />
      </div>
    </NotificationProvider>
  )
}
