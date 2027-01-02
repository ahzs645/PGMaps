import { INDOOR_CLASSES_PATH, INDOOR_LIVE_PATH, INDOOR_PATH, INDOOR_STATS_PATH } from '@/pages/dev-indoor-maps/path'
import { mapLink } from '@/components/map/mini-apps/mapPresentation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ResponsiveToolbar } from '@/components/ui/responsive-toolbar'
import { createPortal } from 'react-dom'
import { Link, useLocation, useMatch } from 'react-router-dom'
import { appAtPath, mapApp } from '@/lib/mapApps/catalogue'
import { indoorPhoneLink, phoneLink, readCamera, readStoryLocation, storySelection } from '@/lib/mapApps/links'
import { projectCatalogDestination } from '@/lib/projectCollections'
import {
  PackageOpen,
  Smartphone,
  Map,
  FlaskConical,
  Sun,
  Moon,
  HardDrive,
  Palette,
  ShieldAlert,
  Database,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { Button } from '@/components/ui/button'
import { GlobalSearch } from '@/components/GlobalSearch'
import { cn } from '@/lib/utils'
import { MISC_TABS } from '@/maps/pgdata/miscDataTabs'
import { PG_DATA_TABS } from '@/maps/pgdata/pgDataTabs'
import { AppearanceDialog } from './AppearanceDialog'
import { StorageDialog } from '@/components/ui/storage-dialog'

// A route switch can update the address before React Router renders the next location.
// Read the address again when the menu opens on this page, then keep only the public link fields.
function indoorMenuLink(path: string, search: string) {
  if (path !== INDOOR_PATH && path !== INDOOR_LIVE_PATH) return
  const current = typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '').endsWith(path)
  const params = new URLSearchParams(current ? window.location.search : search)
  if (path === INDOOR_LIVE_PATH) params.set('simulation', '1')
  else params.delete('simulation')
  return indoorPhoneLink(params.toString())
}

// Story readers replace the live URL while scrolling without a router
// navigation. Sample it when the user opens the mobile menu, including
// the active chapter in readers that leave the address bar unchanged.
function projectSelection() {
  const { search, hash } = window.location
  const scene = document.querySelector<HTMLElement>('[data-field-scene]')?.dataset.fieldScene
  if (scene) return storySelection({ scene, lang: readStoryLocation(search).lang })
  const article = document.querySelector<HTMLElement>('[data-field-article]')
  if (!article) return search
  if (article.dataset.fieldSection == null) return storySelection(readStoryLocation(search, hash))
  // With URL updates off, the toolkit still marks the active tour stop or
  // slide in each group. Only the group at the sticky header is on screen.
  const line = article.getBoundingClientRect().top + (parseFloat(getComputedStyle(article).scrollPaddingTop) || 0)
  for (const group of article.querySelectorAll<HTMLElement>('[data-active-slide], [data-active-place]')) {
    const { top, bottom } = group.getBoundingClientRect()
    if (top > line || bottom <= line) continue
    const active = Number(group.dataset.activeSlide ?? group.dataset.activePlace)
    const target = group.querySelectorAll('[data-story-section]')[active]
    if (target?.id) return storySelection({ section: target.id })
  }
  return storySelection({ section: article.dataset.fieldSection })
}

const navLinks = [
  { path: '/', label: 'Home', icon: Map },
  mapLink('explorer'),
  mapLink('food'),
  mapLink('air'),
  mapLink('parks'),
  mapLink('projects'),
  { path: '/mini-maps', label: 'Mini maps', icon: PackageOpen },
  mapLink('monitoring'),
  { path: '/labs', label: 'Labs', icon: FlaskConical },
  mapLink('assessment'),
  { path: '/pgdata', label: 'PG Data', icon: ShieldAlert },
  { path: '/misc', label: 'MISC', icon: Database },
]

// Derived from each section's canonical tab list so the mobile submenu never drifts from the desktop tabs.
const pgDataTabLinks = PG_DATA_TABS.map(({ id, label, icon }) => ({
  path: mapApp(id).path,
  label,
  icon,
}))

// The Labs page and the three labs it opens share one nav entry.
const LAB_PATHS = new Set(['/labs', '/score-builder', '/density-lab', '/correlation-lab'])

// Pages outside the primary nav still get a compact mobile title.
const EXTRA_PAGE_LABELS: Record<string, string> = {
  '/score-builder': 'Index Lab',
  '/density-lab': 'Density Lab',
  '/correlation-lab': 'Correlation Lab',
  '/dev': 'Dev Library',
  [INDOOR_PATH]: 'UNBC campus map',
  [INDOOR_CLASSES_PATH]: 'UNBC classes',
  [INDOOR_STATS_PATH]: 'UNBC walking distances',
  [INDOOR_LIVE_PATH]: 'UNBC live building view',
  '/dev/lidar/change': 'LiDAR change',
  '/dev/lidar/change/': 'LiDAR change',
  '/dev/lidar/walk': 'LiDAR walk',
  '/dev/lidar/walk/': 'LiDAR walk',
  '/dev/cambio': 'Stream explorer',
  '/dev/nechako': 'Nechako Portal',
  '/dev/nechako/portal': 'Nechako Portal',
  '/dev/boundaries/bcer': 'BCER Compare',
  '/dev/bcer': 'BCER Wells',
  '/dev/drillholes': 'BC Drillholes',
  '/dev/goldflow': 'Creek Gold Model',
  '/dev/design': 'Design',
  '/dev/load': 'Map Loader',
  '/dev/view': 'Map viewer',
  '/dev/mmgis': 'Mission workbench',
  '/dev/urban': 'Urban studio',
  '/dev/access': 'City access',
  '/dev/bike-parking': 'Bike parking',
  '/dev/visits': 'Visits',
  '/dev/sidewalks': 'Sidewalks',
  '/dev/tree-change': 'Tree change',
  '/dev/isochrone': 'Walking distance',
  '/dev/trip-planner': 'Trip planner',
  '/dev/trip-options': 'Trip options',
  '/dev/ask-map': 'Ask the map',
  '/dev/interact': 'Interact',
  '/dev/interact/sewage': 'Sewage',
  '/dev/acknowledgement': 'Acknowledgment',
  '/dev/traffic': 'Traffic explorer',
  '/dev/transit': 'Travel Times',
  '/dev/ski-hills': 'Ski Hills',
  '/dev/michael-simulator': 'Michael Simulator',
  '/dev/weather': 'Weather',
  '/dev/sentinel': 'Land history',
  '/dev/sentinel-lab': 'Sentinel-2 Lab',
  '/dev/reports': 'Reports',
  '/dev/reports/tree-turnover': 'BC tree turnover',
  '/dev/cloudburst': 'Cloudburst',
  '/dev/relief-lens': 'Relief lens',
  '/dev/viewshed': 'Viewshed',
  '/dev/drone': 'Drone forecast',
  '/dev/voyage': 'Voyage replay',
  '/dev/illustrated-map': 'Illustrated map',
  '/dev/poster': 'City poster',
  '/dev/timelines': 'Timelines',
  '/dev/trace': 'Trace',
  '/dev/brazil-infrastructure': 'Brazil infrastructure',
  '/dev/forestry/cutblock-editor': 'Cutblock editor',
  '/dev/forestry/standards-unit-builder': 'Standards unit builder',
  '/dev/forestry/streams': 'Stream evidence',
  '/dev/forestry/road-design': 'Road design',
  '/dev/forestry/timber-sales': 'BC Timber Sales',
  '/dev/forestry/road-radio': 'Resource road radio',
  '/dev/forestry/bcts-sales': 'BCTS sales schedule',
  '/dev/forestry/roads': 'Road design',
  '/dev/aqmap': 'AQ Map',
  '/dev/aqmap/main': 'AQ Map',
  '/dev/aqmap/ring': 'AQ Map',
}

export function Navbar() {
  const location = useLocation()
  const currentMap = appAtPath(location.pathname, location.search)
  const pagePath = location.pathname.replace(/\/+$/, '')
  const isHomePage = location.pathname === '/'
  const isRoadDesignPage = ['/dev/forestry/road-design', '/dev/forestry/roads'].includes(location.pathname)
  const { resolvedTheme, setTheme } = useTheme()
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [storageOpen, setStorageOpen] = useState(false)
  const appearanceTriggerRef = useRef<HTMLButtonElement>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [mobileSubmenu, setMobileSubmenu] = useState<'pgdata' | 'misc' | null>(null)
  const [mobileToolbarHidden, setMobileToolbarHidden] = useState(false)
  // Once the toolbar has been hidden (under a dialog, say), it fades back in rather than popping.
  const [mobileToolbarReturns, setMobileToolbarReturns] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const locationParams = new URLSearchParams(location.search)
  const isProjectPage =
    location.pathname.startsWith('/projects/') || (location.pathname === '/projects' && locationParams.has('project'))
  const projectRoute = useMatch('/projects/:projectSlug')
  const projectSlug = projectRoute?.params.projectSlug ?? locationParams.get('project') ?? undefined
  const projectBack = projectCatalogDestination(projectSlug)
  // The UNBC map is in Field but not in the shared catalogue of maps.
  const fieldLink = currentMap
    ? phoneLink({
        id: currentMap.id,
        camera: readCamera(location.search),
        project: projectSlug,
        selection: projectSlug ? projectSelection() : location.search,
      })
    : indoorMenuLink(pagePath, location.search)
  const showProjectBackButton = isProjectPage
  const mobileGlassButtonClass =
    'border-white/70 bg-white/90 text-zinc-950 shadow-lg backdrop-blur hover:bg-white hover:text-zinc-950 dark:border-zinc-700/70 dark:bg-zinc-950/90 dark:text-zinc-50 dark:shadow-black/50 dark:hover:bg-zinc-900 dark:hover:text-zinc-50'

  const toggleTheme = () => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
  }

  const isNavActive = (path: string) => {
    if (path === '/') return location.pathname === '/'
    if (path === '/pgdata?tab=parks') {
      return location.pathname === '/pgdata' && locationParams.get('tab') === 'parks'
    }
    if (path === '/pgdata') {
      return location.pathname === '/pgdata' && locationParams.get('tab') !== 'parks'
    }
    if (path === '/misc') {
      return location.pathname === '/misc'
    }
    if (path === '/mini-maps') return location.pathname.replace(/\/+$/, '') === path
    if (path === '/labs') return LAB_PATHS.has(location.pathname)
    if (path === '/projects') return location.pathname === '/projects' || location.pathname.startsWith('/projects/')
    return location.pathname === path
  }

  const isMiscTabActive = (path: string) => {
    if (location.pathname !== '/misc') return false
    const params = new URLSearchParams(path.split('?')[1] ?? '')
    return (params.get('tab') ?? 'canue') === (locationParams.get('tab') ?? 'canue')
  }

  const isPgDataTabActive = (path: string) => {
    if (location.pathname !== '/pgdata') return false
    const params = new URLSearchParams(path.split('?')[1] ?? '')
    return (params.get('tab') ?? 'crime') === (locationParams.get('tab') ?? 'crime')
  }

  const closeMobileMenu = useCallback(() => {
    setMobileMenuOpen(false)
    setMobileSubmenu(null)
  }, [])

  const toggleMobileMenu = useCallback(() => {
    if (mobileMenuOpen) {
      closeMobileMenu()
    } else {
      setMobileMenuOpen(true)
    }
  }, [closeMobileMenu, mobileMenuOpen])

  // Close mobile menu on outside click
  useEffect(() => {
    if (!mobileMenuOpen) return
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node
      if (menuRef.current && !menuRef.current.contains(target) && !menuButtonRef.current?.contains(target)) {
        closeMobileMenu()
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [closeMobileMenu, mobileMenuOpen])

  useEffect(() => {
    if (!mobileMenuOpen) return

    const focusFirstItem = requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLElement>('a, button')?.focus()
    })
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      closeMobileMenu()
      menuButtonRef.current?.focus()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      cancelAnimationFrame(focusFirstItem)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [closeMobileMenu, mobileMenuOpen])

  useEffect(() => {
    const handleToolbarVisibility = (event: Event) => {
      const hidden = event instanceof CustomEvent && event.detail?.hidden === true
      setMobileToolbarHidden(hidden)
      if (hidden) {
        setMobileToolbarReturns(true)
        closeMobileMenu()
      }
    }

    window.addEventListener('pgmaps:mobile-toolbar-visibility', handleToolbarVisibility)
    return () => window.removeEventListener('pgmaps:mobile-toolbar-visibility', handleToolbarVisibility)
  }, [closeMobileMenu])

  const activeNavLabel =
    EXTRA_PAGE_LABELS[pagePath] ?? navLinks.find(({ path }) => path !== '/' && isNavActive(path))?.label ?? null
  const mobileMenuLabel = isProjectPage ? 'Project' : (activeNavLabel ?? 'PGMaps')

  const activeMobileSubmenu =
    mobileSubmenu === 'pgdata'
      ? { label: 'PG Data', links: pgDataTabLinks, isActive: isPgDataTabActive }
      : mobileSubmenu === 'misc'
        ? { label: 'MISC', links: MISC_TABS, isActive: isMiscTabActive }
        : null

  const mobileMenu =
    mobileMenuOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            id="mobile-navigation"
            data-testid="mobile-nav-menu"
            className={cn(
              'fixed left-3 top-[calc(env(safe-area-inset-top)+3.75rem)] z-[1000] max-h-[calc(100dvh-env(safe-area-inset-top)-4.75rem)] w-[min(20rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover/95 text-popover-foreground shadow-2xl backdrop-blur md:hidden',
            )}
          >
            {activeMobileSubmenu ? (
              <nav className="flex flex-col p-1.5" aria-label={`${activeMobileSubmenu.label} submenu`}>
                <button
                  type="button"
                  onClick={() => setMobileSubmenu(null)}
                  className="flex w-full items-center gap-3 rounded-md px-4 py-3 text-left text-sm font-semibold transition-colors hover:bg-accent hover:text-accent-foreground"
                  aria-label="Back to main menu"
                >
                  <ChevronLeft className="h-5 w-5" />
                  <span className="min-w-0 flex-1">{activeMobileSubmenu.label}</span>
                </button>
                {activeMobileSubmenu.links.map(({ path: tabPath, label: tabLabel, icon: TabIcon }) => (
                  <Link
                    key={tabPath}
                    to={tabPath}
                    onClick={closeMobileMenu}
                    aria-current={activeMobileSubmenu.isActive(tabPath) ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-3 rounded-md px-4 py-3 text-sm font-medium transition-colors',
                      activeMobileSubmenu.isActive(tabPath)
                        ? 'bg-accent text-accent-foreground'
                        : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                    )}
                  >
                    <TabIcon className="h-5 w-5 shrink-0" />
                    <span className="min-w-0 truncate">{tabLabel}</span>
                  </Link>
                ))}
              </nav>
            ) : (
              <nav className="flex flex-col p-1.5">
                {navLinks.map(({ path, label, icon: Icon }) =>
                  path === '/pgdata' || path === '/misc' ? (
                    <button
                      key={path}
                      type="button"
                      onClick={() => setMobileSubmenu(path === '/pgdata' ? 'pgdata' : 'misc')}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-md px-4 py-3 text-left text-sm font-medium transition-colors',
                        isNavActive(path)
                          ? 'bg-accent text-accent-foreground'
                          : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                      )}
                      aria-haspopup="menu"
                    >
                      <Icon className="h-5 w-5" />
                      <span className="min-w-0 flex-1">{label}</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <Link
                      key={path}
                      to={path}
                      onClick={closeMobileMenu}
                      aria-current={isNavActive(path) ? 'page' : undefined}
                      className={cn(
                        'flex items-center gap-3 rounded-md px-4 py-3 text-sm font-medium transition-colors',
                        isNavActive(path)
                          ? 'bg-accent text-accent-foreground'
                          : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                      )}
                    >
                      <Icon className="h-5 w-5" />
                      {label}
                    </Link>
                  ),
                )}
                {fieldLink && (
                  <a
                    href={fieldLink}
                    onClick={closeMobileMenu}
                    className="flex items-center gap-3 rounded-md px-4 py-3 text-sm font-medium hover:bg-accent"
                  >
                    <Smartphone className="h-5 w-5" /> Open in PGMaps Field
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    toggleTheme()
                    closeMobileMenu()
                  }}
                  className="mt-1 flex w-full items-center gap-3 rounded-md border-t border-border px-4 py-3 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                  aria-label="Toggle theme"
                >
                  {resolvedTheme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
                  {resolvedTheme === 'dark' ? 'Light mode' : 'Dark mode'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeMobileMenu()
                    setAppearanceOpen(true)
                  }}
                  className="flex w-full items-center gap-3 rounded-md px-4 py-3 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                  <Palette className="h-5 w-5" />
                  Appearance
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeMobileMenu()
                    setStorageOpen(true)
                  }}
                  className="flex w-full items-center gap-3 rounded-md px-4 py-3 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                  <HardDrive className="h-5 w-5" />
                  Offline and storage
                </button>
              </nav>
            )}
          </div>,
          document.body,
        )
      : null

  return (
    <header className="fixed inset-x-0 top-0 z-[1100] h-0 border-b border-transparent bg-transparent md:relative md:h-14 md:border-border md:bg-background/95 md:backdrop-blur md:supports-[backdrop-filter]:bg-background/60">
      <div
        className={cn(
          'pointer-events-none flex h-[calc(env(safe-area-inset-top)+3.5rem)] items-center justify-between gap-2 pgmaps-toolbar-inset pb-1 pt-[calc(env(safe-area-inset-top)+0.25rem)] md:pointer-events-auto md:h-full md:px-4 md:py-0',
          mobileToolbarHidden && !isHomePage && 'hidden md:flex',
          mobileToolbarReturns && 'pgmaps-mobile-toolbar-return',
        )}
        data-map-mobile-toolbar="true"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5 xl:gap-6">
          {showProjectBackButton && (
            <Link
              to={projectBack.href}
              aria-label={projectBack.ariaLabel}
              title={projectBack.ariaLabel}
              onClick={closeMobileMenu}
              className={cn(
                'pointer-events-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border transition-colors md:hidden',
                mobileGlassButtonClass,
              )}
            >
              <ChevronLeft className="h-5 w-5" />
            </Link>
          )}

          <Link to="/" className="hidden shrink-0 items-center gap-2 md:flex">
            <span className="text-base font-semibold md:text-lg">{isRoadDesignPage ? 'Road design' : 'PGMaps'}</span>
          </Link>

          <button
            ref={menuButtonRef}
            type="button"
            onClick={toggleMobileMenu}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              toggleMobileMenu()
            }}
            aria-label={pagePath.startsWith(INDOOR_PATH) ? mobileMenuLabel + ' · Main menu' : 'Main menu'}
            aria-haspopup="menu"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-navigation"
            className={cn(
              'pointer-events-auto flex h-11 min-w-0 items-center gap-1.5 rounded-md border px-3 transition-colors md:hidden',
              mobileGlassButtonClass,
              mobileMenuOpen && 'bg-white dark:bg-zinc-900',
            )}
          >
            <span className="truncate text-[22px] font-bold leading-none tracking-[-0.02em]">{mobileMenuLabel}</span>
            <ChevronDown className={cn('size-3.5 shrink-0 transition-transform', mobileMenuOpen && 'rotate-180')} />
          </button>

          <nav className="hidden min-w-0 flex-1 md:block" aria-label="Primary navigation">
            <ResponsiveToolbar
              label="Destinations"
              moreLabel="More destinations"
              tight
              size="default"
              actions={navLinks.map(({ path, label, icon }, index) => {
                const current = isNavActive(path)
                // Keep the main three captions while less common destinations fold into More.
                // The current destination always stays on the bar.
                const order = navLinks.length - index
                return {
                  id: path,
                  label,
                  icon,
                  to: path,
                  current,
                  title: label,
                  variant: current ? 'secondary' : 'ghost',
                  iconOrder: current ? 3 * navLinks.length : index < 3 ? 2 * navLinks.length + order : order,
                  menuOrder: current ? undefined : navLinks.length + order,
                }
              })}
            />
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2 md:gap-1">
          <GlobalSearch
            className={cn(
              'pointer-events-auto h-11 w-11 rounded-md md:h-10 md:w-10 md:border-input md:bg-background/80 md:text-muted-foreground md:shadow-none md:backdrop-blur-none md:hover:bg-accent md:hover:text-foreground',
              mobileGlassButtonClass,
            )}
          />
          <div id="dataset-info-toolbar-slot" className="contents" />
          <Button
            ref={appearanceTriggerRef}
            variant="ghost"
            size="icon"
            onClick={() => setAppearanceOpen(true)}
            aria-label="Appearance"
            title="Appearance"
            aria-haspopup="dialog"
            className="hidden text-muted-foreground md:inline-flex"
          >
            <Palette className="h-5 w-5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setStorageOpen(true)}
            aria-label="Offline and storage"
            title="Offline and storage"
            aria-haspopup="dialog"
            className="hidden text-muted-foreground md:inline-flex"
          >
            <HardDrive className="h-5 w-5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            // On phones the theme switch lives in the menu so the floating row stays to search + info.
            className="pointer-events-auto hidden rounded-md text-muted-foreground hover:bg-accent md:inline-flex"
          >
            {resolvedTheme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </Button>
        </div>
      </div>

      {mobileMenu}
      {/* Mounted only while open: it measures every store when it opens. */}
      {storageOpen && <StorageDialog open onOpenChange={setStorageOpen} />}
      {appearanceOpen && (
        <AppearanceDialog
          onClose={() => setAppearanceOpen(false)}
          onRestoreFocus={() => {
            const desktopTrigger = appearanceTriggerRef.current
            const trigger = desktopTrigger?.getClientRects().length ? desktopTrigger : menuButtonRef.current
            trigger?.focus({ preventScroll: true })
          }}
        />
      )}
    </header>
  )
}
