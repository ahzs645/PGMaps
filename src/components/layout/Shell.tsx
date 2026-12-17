import { ReactNode } from 'react'
import { useMatch } from 'react-router-dom'
import { NotificationProvider } from '@/components/ui/notification'
import { AppUpdateNotice } from '@/updates/AppUpdateNotice'
import { Navbar } from './Navbar'
import { InventoryCopyNotice } from '@/components/ui/inventory-copy-notice'

interface ShellProps {
  children: ReactNode
}

export function Shell({ children }: ShellProps) {
  const corridor = useMatch('/dev/corridor')
  // One notification stack for the whole app, so notices from different pages stack instead of overlapping.
  return (
    <NotificationProvider>
      <div className="flex h-full flex-col overflow-hidden">
        <a
          href="#main-content"
          onClick={() => document.getElementById('main-content')?.focus()}
          className="sr-only fixed left-3 top-3 z-overlay rounded-md bg-background px-4 py-2 text-sm font-semibold text-foreground shadow-lg focus:not-sr-only focus:outline-none focus:ring-2 focus:ring-ring"
        >
          Skip to main content
        </a>
        {!corridor && <Navbar />}
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-auto focus:outline-none">
          {children}
        </main>
        <AppUpdateNotice />
        <InventoryCopyNotice />
      </div>
    </NotificationProvider>
  )
}
