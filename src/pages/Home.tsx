import { mapApp } from '@/lib/mapApps/catalogue'
import { useSavedMaps } from '@/components/map/mini-apps/savedMaps'
import { DefaultMapButton } from '@/components/map/mini-apps/DefaultMapButton'
import { formatBytes } from '@/lib/format'
import { Link } from 'react-router-dom'
import {
  PackageOpen,
  Route,
  Map as MapIcon,
  Star,
  UtensilsCrossed,
  Wind,
  BarChart3,
  LayoutGrid,
  FlaskConical,
  Calendar,
  Layers,
  ShieldAlert,
  ArrowRight,
  Database,
  Trees,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface MapCardProps {
  title: string
  description: string
  icon: React.ElementType
  href: string
  color: string
  status: 'available' | 'coming-soon'
  savedKey?: number
}

function MapCard({
  title,
  description,
  icon: Icon,
  href,
  color,
  status,
  savedKey,
  selected = false,
}: MapCardProps & { selected?: boolean }) {
  const isAvailable = status === 'available'
  const firstSentenceEnd = description.indexOf('. ')
  const compactDescription = firstSentenceEnd > -1 ? description.slice(0, firstSentenceEnd + 1) : description
  const cardClasses = cn(
    'group relative flex h-full flex-col rounded-lg border bg-card p-4 transition-all duration-200 sm:rounded-xl sm:p-6',
    isAvailable ? 'hover:border-primary/50 hover:shadow-lg cursor-pointer' : 'opacity-60',
  )

  const cardContent = (
    <>
      {/* The tile colour is the map's own, so it keeps its palette under an Appearance theme. */}
      <div
        className={cn(
          'fixed-palette mb-3 flex h-10 w-10 items-center justify-center rounded-lg sm:mb-4 sm:h-12 sm:w-12',
          color,
        )}
      >
        <Icon className="h-4 w-4 text-white sm:h-6 sm:w-6" />
      </div>

      <h3 className="mb-2 break-words text-lg font-semibold text-foreground sm:text-xl">{title}</h3>
      <p className="flex-1 text-sm leading-6 text-muted-foreground sm:text-base sm:leading-relaxed">
        <span className="sm:hidden">{compactDescription}</span>
        <span className="hidden sm:inline">{description}</span>
      </p>

      {isAvailable ? (
        <div className="mt-3 flex items-center gap-1 text-sm font-medium text-primary transition-all group-hover:gap-2 sm:mt-5">
          Open map
          <ArrowRight className="h-4 w-4" />
        </div>
      ) : (
        <div className="mt-3 text-sm font-medium text-muted-foreground sm:mt-5">Coming soon</div>
      )}
    </>
  )

  if (!isAvailable) {
    return (
      <div className={cardClasses} aria-disabled>
        {cardContent}
      </div>
    )
  }

  return (
    <div className="relative">
      <Link to={href} state={savedKey ? { savedMiniMap: savedKey } : undefined} className={cardClasses}>
        {cardContent}
      </Link>
      {(savedKey || href !== '/mini-maps') && (
        <div className="absolute right-3 top-3 sm:right-4 sm:top-4">
          <DefaultMapButton choice={savedKey ?? href} title={title} selected={selected} compact />
        </div>
      )}
    </div>
  )
}

const mapProjects: MapCardProps[] = [
  {
    title: 'Food Safety',
    description:
      'Explore restaurant health inspection results across Prince George. View ratings, violations, and inspection history.',
    icon: UtensilsCrossed,
    href: mapApp('food').path,
    color: 'bg-orange-500',
    status: 'available',
  },
  {
    title: 'Air Quality',
    description:
      'Monitor real-time air quality data from stations throughout the city. Track AQI, PM2.5, and other pollutants.',
    icon: Wind,
    href: mapApp('air').path,
    color: 'bg-sky-500',
    status: 'available',
  },
  {
    title: 'Parks & Trails',
    description: 'Explore Prince George parks, trails, recreation amenities, and nearby outdoor spaces.',
    icon: Trees,
    href: mapApp('parks').path,
    color: 'bg-emerald-600',
    status: 'available',
  },
  {
    title: 'Census Data',
    description:
      'Explore dissemination-area census patterns in Prince George with a choropleth map and sortable neighborhood metrics.',
    icon: BarChart3,
    href: mapApp('census').path,
    color: 'bg-amber-600',
    status: 'available',
  },
  {
    title: 'Prince George Census Atlas',
    description: 'Compare up to 16 linked maps of Prince George using 40 indicators from the 2021 Census.',
    icon: LayoutGrid,
    href: '/projects/prince-george-census',
    color: 'bg-cyan-700',
    status: 'available',
  },
  {
    title: 'Mini maps',
    description: 'Open a shared map from a ZIP file or link. Browse its layers and keep a copy in this browser.',
    icon: PackageOpen,
    href: '/mini-maps',
    color: 'bg-teal-600',
    status: 'available',
  },
  {
    title: 'Trips',
    description: 'Plan days and stops on a map, tick off what you did, and share a link others can add to.',
    icon: Route,
    href: '/trips',
    color: 'bg-blue-600',
    status: 'available',
  },
  {
    title: 'Labs',
    description: 'Analyze regions three ways: build weighted indices, map a single metric, or correlate two metrics.',
    icon: FlaskConical,
    href: '/labs',
    color: 'bg-cyan-600',
    status: 'available',
  },
  {
    title: 'PG Data',
    description:
      'Explore City of Prince George open datasets, including property crime, parks, trails, and recreation amenities.',
    icon: ShieldAlert,
    href: '/pgdata',
    color: 'bg-red-500',
    status: 'available',
  },
  {
    title: 'MISC Data',
    description:
      'Explore datasets that do not come from the City PG data site, including canopy proxies, heat-shade layers, CANUE, WARS, drinking water, and remote sensing metadata.',
    icon: Database,
    href: '/misc',
    color: 'bg-violet-600',
    status: 'available',
  },
  {
    title: 'Community Events',
    description: 'Find upcoming events, festivals, and community gatherings happening around Prince George.',
    icon: Calendar,
    href: '/events',
    color: 'bg-pink-500',
    status: 'coming-soon',
  },
  {
    title: 'Explorer',
    description:
      'Browse all point, line, and polygon datasets together. Filter by geometry type, toggle sources, and rank features by relevance.',
    icon: Layers,
    href: mapApp('explorer').path,
    color: 'bg-indigo-500',
    status: 'available',
  },
]

export default function Home() {
  const { maps, preferred } = useSavedMaps()
  const imported = maps.map(
    ({ title, key, size }): MapCardProps => ({
      title,
      savedKey: key,
      href: '/mini-maps',
      icon: MapIcon,
      color: 'bg-teal-600',
      status: 'available',
      description: 'Mini map saved in this browser · ' + formatBytes(size),
    }),
  )
  const availableProjects = [...imported, ...mapProjects.filter((project) => project.status === 'available')]
  const primary = availableProjects.find((item) => (item.savedKey ?? item.href) === preferred)
  const upcomingProjects = mapProjects.filter((project) => project.status === 'coming-soon')

  return (
    <div className="min-h-full bg-gradient-to-b from-background to-muted/30">
      <div className="container mx-auto pgmaps-toolbar-inset pb-8 pt-[var(--pgmaps-toolbar-top)] sm:pb-12 md:py-12">
        {/* Hero Section */}
        <div className="mb-6 text-center sm:mb-12">
          <h1 className="mb-3 text-3xl font-bold tracking-tight sm:mb-4 sm:text-5xl md:text-6xl">
            Prince George Data Platform
          </h1>
          <p className="mx-auto max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-lg">
            Explore and analyze multiple datasets about Prince George through interactive maps. Combine layers, build
            custom scores, and discover insights about your community.
          </p>
        </div>

        {primary && (
          <Link
            to={primary.href}
            state={primary.savedKey ? { savedMiniMap: primary.savedKey } : undefined}
            className="mx-auto mb-5 flex max-w-xl items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4 hover:bg-primary/10"
          >
            <Star className="size-5 shrink-0 fill-current text-primary" aria-hidden />
            <div className="min-w-0 flex-1">
              <span className="block text-sm text-muted-foreground">Open default map</span>
              <span className="block truncate text-lg font-semibold">{primary.title}</span>
            </div>
            <ArrowRight aria-hidden className="size-5 shrink-0" />
          </Link>
        )}

        {/* Quick Actions */}
        <div className="mb-8 flex flex-row justify-center gap-3 sm:mb-12 sm:gap-4">
          <Button asChild size="lg" className="min-w-0 flex-1 sm:flex-none">
            <Link to="/explorer">
              <Layers className="h-5 w-5 mr-2" />
              Open Explorer
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg" className="min-w-0 flex-1 sm:flex-none">
            <Link to="/labs">
              <FlaskConical className="h-5 w-5 mr-2" />
              Open Labs
            </Link>
          </Button>
        </div>

        {/* Available Maps */}
        <section className="mb-8 sm:mb-10">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground sm:mb-4">
            Available Maps
          </h2>
          <div className="grid gap-4 sm:gap-5 md:grid-cols-2 lg:grid-cols-3">
            {availableProjects.map((project) => (
              <MapCard key={project.savedKey ?? project.href} {...project} selected={primary === project} />
            ))}
          </div>
        </section>

        {/* Coming Soon */}
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground sm:mb-4">
            Coming Soon
          </h2>
          <div className="grid gap-4 sm:gap-5 md:grid-cols-2 lg:grid-cols-3">
            {upcomingProjects.map((project) => (
              <MapCard key={project.href} {...project} />
            ))}
          </div>
        </section>

        {/* Footer Info */}
        <div className="mt-12 text-center sm:mt-16">
          <p className="text-sm text-muted-foreground">
            Data sources include Northern Health, City of Prince George, BC Data Catalogue, and more.
          </p>
        </div>
      </div>
    </div>
  )
}
