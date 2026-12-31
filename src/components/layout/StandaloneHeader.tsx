import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { ChevronDown, MapPinned, Moon, Share2, Sun } from 'lucide-react'
import { writeClipboardText } from '@pgmaps/geo-toolkit/ui/clipboard-text'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { useNotifications } from '@/components/ui/notification'
import { useTheme } from '@/lib/theme/ThemeProvider'
import type { StandaloneSite } from '@/lib/standalone'

export const HeaderTarget = createContext<HTMLElement | null>(null)

/** Put a tool's own controls in the compact bar, keeping their state in the tool. */
export function StandaloneActions({ children }: { children: ReactNode }) {
  const target = useContext(HeaderTarget)
  return target ? createPortal(children, target) : null
}

export function StandaloneHeader({
  site,
  actions,
}: {
  site: StandaloneSite
  actions: (node: HTMLDivElement | null) => void
}) {
  const { resolvedTheme, setTheme } = useTheme()
  const dark = resolvedTheme === 'dark'
  const notifications = useNotifications()
  useEffect(() => {
    const original = document.title
    document.title = site.title
    return () => {
      document.title = original
    }
  }, [site.title])
  const share = async () => {
    const url = window.location.href
    try {
      if (navigator.share) {
        await navigator.share({ title: site.title, url })
        return
      }
      await writeClipboardText(url)
      notifications.push({ id: 'standalone-share', tone: 'success', message: 'Link copied.' })
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return
      notifications.push({ id: 'standalone-share', tone: 'error', message: 'Copy the link from the address bar.' })
    }
  }
  const title = (
    <>
      <MapPinned className="size-4 shrink-0" />
      <span className="truncate">{site.title}</span>
    </>
  )
  const titleClass =
    'flex min-w-0 items-center gap-2 rounded-md px-1.5 py-2 text-sm font-semibold hover:bg-muted sm:text-base'
  return (
    <header className="shrink-0 border-b bg-background pt-[env(safe-area-inset-top)]">
      <div className="flex h-12 items-center gap-1 px-2 sm:px-3">
        {site.menu?.length ? (
          <ActionMenu
            label={site.title + ' tools'}
            align="start"
            width={248}
            triggerClassName={titleClass}
            trigger={
              <>
                {title}
                <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
              </>
            }
            items={site.menu.map(({ to, label }) => ({ id: to, to, label, onSelect: () => undefined }))}
          />
        ) : (
          <Link to={site.home} className={titleClass}>
            {title}
          </Link>
        )}
        <div className="flex-1" />
        <Button size="sm" variant="ghost" aria-label="Share link" title="Share link" onClick={() => void share()}>
          <Share2 />
          <span className="hidden sm:inline">Share</span>
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={() => setTheme(dark ? 'light' : 'dark')}
        >
          {dark ? <Sun /> : <Moon />}
        </Button>
        <div ref={actions} className="flex shrink-0 items-center gap-2" />
      </div>
    </header>
  )
}
